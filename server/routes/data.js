import { Router } from 'express';
import {
  STATUS,
  STATUS_LIST,
  STATUS_LABELS,
  UNITS,
  LIMITS,
  validateQuoteInput,
  formatCentsPlain,
  formatDateBR,
  todayISO
} from '../../shared/calc.js';
import { getSettings, listCatalog, listQuotes, getQuote, createQuote, nowISO } from '../repo.js';
import { sendValidation } from './util.js';

function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function validIso(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : undefined;
}

export function dataRoutes(db) {
  const router = Router();

  router.get('/export/json', (req, res) => {
    const settings = getSettings(db, req.user.id);
    const catalog = listCatalog(db, req.user.id).map(({ name, unit, price }) => ({ name, unit, price }));
    const quotes = listQuotes(db, req.user.id).map((summary) => {
      const q = getQuote(db, req.user.id, summary.id);
      return {
        number: q.number,
        version: q.version,
        date: q.date,
        validUntil: q.validUntil,
        clientName: q.clientName,
        clientPhone: q.clientPhone,
        clientEmail: q.clientEmail,
        clientDoc: q.clientDoc,
        clientAddress: q.clientAddress,
        paymentMethod: q.paymentMethod,
        notes: q.notes,
        subtotal: q.subtotal,
        addition: q.addition,
        discount: q.discount,
        total: q.total,
        status: q.status,
        approvedAt: q.approvedAt,
        rejectedAt: q.rejectedAt,
        rejectionReason: q.rejectionReason,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
        items: q.items.map(({ description, unit, quantity, unitPrice, total }) => ({
          description,
          unit,
          quantity,
          unitPrice,
          total
        }))
      };
    });
    const payload = {
      app: 'faz-um-orcamento-ai',
      formatVersion: 1,
      exportedAt: nowISO(),
      settings,
      catalog,
      quotes
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="faz-um-orcamento-backup-${todayISO()}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  router.get('/export/csv', (req, res) => {
    const header = [
      'Numero',
      'Status',
      'Data',
      'Validade',
      'Cliente',
      'Email',
      'Telefone',
      'Documento',
      'Itens',
      'Subtotal',
      'Acrescimo',
      'Desconto',
      'Total',
      'Forma de pagamento'
    ];
    const lines = [header.join(';')];
    for (const summary of listQuotes(db, req.user.id)) {
      const q = getQuote(db, req.user.id, summary.id);
      lines.push(
        [
          q.number,
          STATUS_LABELS[q.status] || q.status,
          formatDateBR(q.date),
          q.validUntil ? formatDateBR(q.validUntil) : '',
          q.clientName,
          q.clientEmail,
          q.clientPhone,
          q.clientDoc,
          q.items.length,
          formatCentsPlain(q.subtotal),
          formatCentsPlain(q.addition),
          formatCentsPlain(q.discount),
          formatCentsPlain(q.total),
          q.paymentMethod
        ]
          .map(csvCell)
          .join(';')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orcamentos-${todayISO()}.csv"`
    );
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  router.post('/import/json', (req, res) => {
    const payload = req.body;
    const quotesIn = Array.isArray(payload?.quotes) ? payload.quotes : null;
    if (!quotesIn) {
      return sendValidation(res, {
        file: 'Arquivo inválido. Selecione um backup JSON exportado pelo Faz um Orçamento Aí.'
      });
    }
    if (quotesIn.length > 500) {
      return sendValidation(res, { file: 'Máximo de 500 orçamentos por importação.' });
    }
    const catalogIn = Array.isArray(payload?.catalog) ? payload.catalog.slice(0, 500) : [];

    let imported = 0;
    let skipped = 0;
    let catalogAdded = 0;
    const errors = [];

    for (const raw of quotesIn) {
      const status = STATUS_LIST.includes(raw?.status) ? raw.status : STATUS.RASCUNHO;
      const v = validateQuoteInput(raw, { forSend: status !== STATUS.RASCUNHO });
      if (!v.ok) {
        skipped += 1;
        if (errors.length < 5) {
          errors.push(`${raw?.number || 'Orçamento'}: ${Object.values(v.errors)[0]}`);
        }
        continue;
      }
      let number = v.value.number;
      if (number && db.prepare('SELECT 1 AS x FROM quotes WHERE user_id = ? AND number = ?').get(req.user.id, number)) {
        number = '';
      }
      const approvedAt = validIso(raw?.approvedAt);
      const rejectedAt = validIso(raw?.rejectedAt);
      const createdAt = validIso(raw?.createdAt) || (approvedAt || rejectedAt ? nowISO() : undefined);
      createQuote(
        db,
        req.user.id,
        { ...v.value, number },
        { status, createdAt, approvedAt, rejectedAt, note: 'Importado de backup' }
      );
      imported += 1;
    }

    const names = new Set(listCatalog(db, req.user.id).map((i) => i.name.trim().toLowerCase()));
    for (const raw of catalogIn) {
      const name = String(raw?.name ?? '').trim();
      if (!name || name.length > 120 || names.has(name.toLowerCase())) continue;
      const unit = UNITS.includes(raw?.unit) ? raw.unit : 'un';
      const price = Number(raw?.price);
      if (!Number.isInteger(price) || price < 0 || price > LIMITS.UNIT_PRICE_MAX) continue;
      db.prepare('INSERT INTO catalog_items (user_id, name, unit, price, created_at) VALUES (?, ?, ?, ?, ?)').run(
        req.user.id,
        name,
        unit,
        price,
        nowISO()
      );
      names.add(name.toLowerCase());
      catalogAdded += 1;
    }

    res.json({ imported, skipped, catalogAdded, errors });
  });

  return router;
}
