import { Router } from 'express';
import { isQuoteExpired, formatDateBR } from '../../shared/calc.js';
import { getQuoteByToken, getSettings, approveQuoteByToken, rejectQuoteByToken } from '../repo.js';
import { createRateLimiter } from '../auth.js';
import { sendError, sendNotFound, sendValidation } from './util.js';

export function mapPublicQuote(quote) {
  return {
    number: quote.number,
    version: quote.version,
    date: quote.date,
    validUntil: quote.validUntil,
    clientName: quote.clientName,
    paymentMethod: quote.paymentMethod,
    notes: quote.notes,
    items: (quote.items || []).map((it) => ({
      position: it.position,
      description: it.description,
      unit: it.unit,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      total: it.total
    })),
    subtotal: quote.subtotal,
    addition: quote.addition,
    discount: quote.discount,
    total: quote.total,
    status: quote.status,
    signatureDataUrl: quote.signatureDataUrl,
    signerName: quote.signerName,
    approvedAt: quote.approvedAt,
    rejectedAt: quote.rejectedAt,
    rejectionReason: quote.rejectionReason,
    expired: isQuoteExpired(quote.validUntil, quote.status)
  };
}

export function mapPublicCompany(settings) {
  return {
    companyName: settings.companyName,
    cnpj: settings.cnpj,
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    site: settings.site,
    accentColor: settings.accentColor,
    logoDataUrl: settings.logoDataUrl
  };
}

export function publicRoutes(db) {
  const router = Router();
  const limiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 120 });

  router.get('/public/quotes/:token', (req, res) => {
    const found = getQuoteByToken(db, req.params.token);
    if (!found) return sendNotFound(res, 'Orçamento não encontrado ou link inválido.');
    const company = getSettings(db, found.userId);
    res.json({ quote: mapPublicQuote(found.quote), company: mapPublicCompany(company) });
  });

  router.post('/public/quotes/:token/approve', limiter, (req, res) => {
    const result = approveQuoteByToken(db, req.params.token, {
      signerName: req.body?.signerName,
      signatureDataUrl: req.body?.signatureDataUrl
    });
    if (result.error === 'NOT_FOUND') return sendNotFound(res, 'Orçamento não encontrado ou link inválido.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    if (result.error === 'ALREADY_APPROVED') {
      return sendError(res, 409, 'ALREADY_APPROVED', 'Este orçamento já foi aprovado.');
    }
    if (result.error === 'ALREADY_REJECTED') {
      return sendError(res, 409, 'ALREADY_REJECTED', 'Este orçamento já foi recusado.');
    }
    if (result.error === 'EXPIRED') {
      return sendError(
        res,
        409,
        'QUOTE_EXPIRED',
        `Este orçamento venceu em ${formatDateBR(result.quote?.validUntil || '')}. Peça uma atualização para aprová-lo.`
      );
    }
    res.json({ quote: mapPublicQuote(result.quote) });
  });

  router.post('/public/quotes/:token/reject', limiter, (req, res) => {
    const result = rejectQuoteByToken(db, req.params.token, { reason: req.body?.reason });
    if (result.error === 'NOT_FOUND') return sendNotFound(res, 'Orçamento não encontrado ou link inválido.');
    if (result.error === 'VALIDATION') return sendValidation(res, result.errors);
    if (result.error === 'ALREADY_APPROVED') {
      return sendError(res, 409, 'ALREADY_APPROVED', 'Este orçamento já foi aprovado.');
    }
    if (result.error === 'ALREADY_REJECTED') {
      return sendError(res, 409, 'ALREADY_REJECTED', 'Este orçamento já foi recusado.');
    }
    res.json({ quote: mapPublicQuote(result.quote) });
  });

  return router;
}
