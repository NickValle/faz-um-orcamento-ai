import { Router } from 'express';
import { STATUS, validateQuoteInput } from '../../shared/calc.js';
import {
  listQuotes,
  listClients,
  getQuote,
  createQuote,
  updateQuote,
  deleteQuote,
  duplicateQuote,
  setQuoteStatus,
  restoreVersion,
  listVersions,
  getSettings
} from '../repo.js';
import { parseId, sendError, sendNotFound, sendValidation } from './util.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function quotesRoutes(db, { mailer, baseUrl } = {}) {
  const router = Router();

  router.get('/clients', (req, res) => {
    res.json({ clients: listClients(db, req.user.id, req.query.q || '') });
  });

  router.get('/quotes', (req, res) => {
    const { status, q, from, to, limit } = req.query;
    const quotes = listQuotes(db, req.user.id, {
      status,
      q,
      from: typeof from === 'string' ? from : undefined,
      to: typeof to === 'string' ? to : undefined,
      limit
    });
    res.json({ quotes });
  });

  router.post('/quotes', (req, res) => {
    const status = req.body?.status === STATUS.ENVIADO ? STATUS.ENVIADO : STATUS.RASCUNHO;
    const v = validateQuoteInput(req.body, { forSend: status === STATUS.ENVIADO });
    if (!v.ok) return sendValidation(res, v.errors);
    const quote = createQuote(db, req.user.id, v.value, { status });
    res.status(201).json({ quote });
  });

  router.get('/quotes/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const quote = getQuote(db, req.user.id, id);
    if (!quote) return sendNotFound(res, 'Orçamento não encontrado.');
    res.json({ quote });
  });

  router.put('/quotes/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const existing = getQuote(db, req.user.id, id);
    if (!existing) return sendNotFound(res, 'Orçamento não encontrado.');
    const v = validateQuoteInput(req.body, { forSend: existing.status !== STATUS.RASCUNHO });
    if (!v.ok) return sendValidation(res, v.errors);
    const quote = updateQuote(db, req.user.id, id, v.value);
    res.json({ quote });
  });

  router.delete('/quotes/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const ok = deleteQuote(db, req.user.id, id);
    if (!ok) return sendNotFound(res, 'Orçamento não encontrado.');
    res.status(204).end();
  });

  router.post('/quotes/:id/duplicate', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const result = duplicateQuote(db, req.user.id, id);
    if (!result) return sendNotFound(res, 'Orçamento não encontrado.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    res.status(201).json({ quote: result.quote });
  });

  router.patch('/quotes/:id/status', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const result = setQuoteStatus(db, req.user.id, id, req.body?.status);
    if (result.error === 'NOT_FOUND') return sendNotFound(res, 'Orçamento não encontrado.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    res.json({ quote: result.quote });
  });

  router.post('/quotes/:id/send', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const quote = getQuote(db, req.user.id, id);
    if (!quote) return sendNotFound(res, 'Orçamento não encontrado.');

    const to = String(req.body?.to ?? quote.clientEmail ?? '').trim();
    if (!EMAIL_RE.test(to) || to.length > 200) {
      return sendValidation(res, { to: 'Informe um e-mail de destino válido.' });
    }

    const v = validateQuoteInput(quote, { forSend: true });
    if (!v.ok) {
      return sendError(res, 422, 'VALIDATION', 'Complete os dados do orçamento antes de enviar.', { errors: v.errors });
    }

    const origin = (baseUrl || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const link = `${origin}/aprovacao/${quote.publicToken}`;
    const company = getSettings(db, req.user.id);

    if (!mailer || !mailer.isConfigured()) {
      return sendError(
        res,
        503,
        'EMAIL_NOT_CONFIGURED',
        'Envio de e-mail não configurado neste servidor. Configure SMTP_HOST, SMTP_PORT, SMTP_USER e SMTP_PASS no .env ou compartilhe o link de aprovação.',
        { link }
      );
    }

    try {
      await mailer.sendQuote({ to, quote, company, link });
    } catch (err) {
      if (err?.code === 'EMAIL_NOT_CONFIGURED') {
        return sendError(res, 503, 'EMAIL_NOT_CONFIGURED', err.message, { link });
      }
      console.error('[mail] falha ao enviar orçamento:', err?.message || err);
      return sendError(res, 502, 'EMAIL_FAILED', 'Não foi possível enviar o e-mail. Verifique as configurações SMTP.', { link });
    }

    let updated = quote;
    if (quote.status === STATUS.RASCUNHO) {
      const r = setQuoteStatus(db, req.user.id, id, STATUS.ENVIADO);
      if (r.quote) updated = r.quote;
    }
    res.json({ sent: true, to, link, quote: updated });
  });

  router.get('/quotes/:id/versions', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    const versions = listVersions(db, req.user.id, id);
    if (!versions) return sendNotFound(res, 'Orçamento não encontrado.');
    res.json({ versions });
  });

  router.post('/quotes/:id/versions/:version/restore', (req, res) => {
    const id = parseId(req.params.id);
    const version = parseId(req.params.version);
    if (!id) return sendNotFound(res, 'Orçamento não encontrado.');
    if (!version) return sendNotFound(res, 'Versão não encontrada.');
    const result = restoreVersion(db, req.user.id, id, version);
    if (result.error === 'NOT_FOUND') return sendNotFound(res, 'Orçamento não encontrado.');
    if (result.error === 'VERSION_NOT_FOUND') return sendNotFound(res, 'Versão não encontrada.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    res.json({ quote: result.quote });
  });

  return router;
}
