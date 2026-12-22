import { randomBytes } from 'node:crypto';
import { tx } from './db.js';
import {
  STATUS,
  STATUS_LIST,
  UNITS,
  LIMITS,
  generateQuoteNumber,
  sanitizePrefix,
  validateQuoteInput,
  contentFingerprint,
  isQuoteExpired,
  todayISO,
  addDaysISO
} from '../shared/calc.js';

export const nowISO = () => new Date().toISOString();
export const newToken = () => randomBytes(16).toString('hex');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_CHARS = 700_000;

/* ------------------------------------------------------------------ */
/* Mapeadores                                                          */
/* ------------------------------------------------------------------ */

export function mapSettings(row) {
  if (!row) return null;
  return {
    companyName: row.company_name,
    cnpj: row.cnpj,
    address: row.address,
    phone: row.phone,
    email: row.email,
    site: row.site,
    accentColor: row.accent_color,
    logoDataUrl: row.logo_data_url,
    defaultValidityDays: row.default_validity_days,
    quotePrefix: row.quote_prefix,
    nextNumber: row.next_number,
    updatedAt: row.updated_at
  };
}

export function mapItem(row) {
  return {
    id: row.id,
    position: row.position,
    description: row.description,
    unit: row.unit,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    total: row.total
  };
}

export function mapQuoteSummary(row) {
  return {
    id: row.id,
    number: row.number,
    version: row.version,
    date: row.date,
    validUntil: row.valid_until,
    clientName: row.client_name,
    status: row.status,
    total: row.total,
    publicToken: row.public_token,
    expired: isQuoteExpired(row.valid_until, row.status),
    approvedAt: row.approved_at || null,
    rejectedAt: row.rejected_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function mapQuote(row, itemRows) {
  return {
    ...mapQuoteSummary(row),
    clientPhone: row.client_phone,
    clientEmail: row.client_email,
    clientDoc: row.client_doc,
    clientAddress: row.client_address,
    paymentMethod: row.payment_method,
    notes: row.notes,
    subtotal: row.subtotal,
    addition: row.addition,
    discount: row.discount,
    signatureDataUrl: row.signature_data_url || '',
    signerName: row.signer_name || '',
    rejectionReason: row.rejection_reason || '',
    items: (itemRows || []).map(mapItem)
  };
}

function fetchItems(db, quoteId) {
  return db.prepare('SELECT * FROM quote_items WHERE quote_id = ? ORDER BY position, id').all(quoteId);
}

function fetchQuote(db, quoteId) {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(quoteId);
  if (!row) return null;
  return mapQuote(row, fetchItems(db, quoteId));
}

/* ------------------------------------------------------------------ */
/* Configurações da empresa                                            */
/* ------------------------------------------------------------------ */

export function ensureSettingsRow(db, userId, defaults = {}) {
  const existing = db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
  if (existing) return existing;
  db.prepare(
    `INSERT INTO settings (user_id, company_name, cnpj, address, phone, email, site, accent_color, logo_data_url, default_validity_days, quote_prefix, next_number, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    defaults.companyName || '',
    defaults.cnpj || '',
    defaults.address || '',
    defaults.phone || '',
    defaults.email || '',
    defaults.site || '',
    defaults.accentColor || '#1d4ed8',
    defaults.logoDataUrl || '',
    defaults.defaultValidityDays ?? 7,
    defaults.quotePrefix ?? 'ORC-',
    defaults.nextNumber ?? 1,
    nowISO()
  );
  return db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
}

export function getSettings(db, userId) {
  return mapSettings(ensureSettingsRow(db, userId));
}

export function saveSettings(db, userId, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const errors = {};
  const current = getSettings(db, userId);

  const str = (key, max, label) => {
    if (!(key in src)) return current[key];
    const v = src[key] == null ? '' : String(src[key]).trim();
    if (v.length > max) {
      errors[key] = `${label} deve ter no máximo ${max} caracteres.`;
      return v.slice(0, max);
    }
    return v;
  };

  const companyName = str('companyName', 200, 'Nome da empresa');
  const cnpj = str('cnpj', 40, 'CNPJ');
  const address = str('address', 500, 'Endereço');
  const phone = str('phone', 60, 'Telefone');
  const email = str('email', 200, 'E-mail');
  if (email && !EMAIL_RE.test(email)) errors.email = 'E-mail inválido.';
  const site = str('site', 200, 'Site');

  let accentColor = current.accentColor;
  if ('accentColor' in src) {
    const c = String(src.accentColor || '').trim();
    if (COLOR_RE.test(c)) accentColor = c.toLowerCase();
    else errors.accentColor = 'Cor inválida (use #RRGGBB).';
  }

  let logoDataUrl = current.logoDataUrl;
  if ('logoDataUrl' in src) {
    const l = src.logoDataUrl == null ? '' : String(src.logoDataUrl);
    if (!l) logoDataUrl = '';
    else if (l.length > MAX_LOGO_CHARS) errors.logoDataUrl = 'Logo muito grande (máx. ~500 KB).';
    else if (!LOGO_RE.test(l)) errors.logoDataUrl = 'Formato de logo inválido (use PNG, JPG ou WebP).';
    else logoDataUrl = l;
  }

  let defaultValidityDays = current.defaultValidityDays;
  if ('defaultValidityDays' in src) {
    const n = Number(src.defaultValidityDays);
    if (!Number.isInteger(n) || n < 1 || n > 365) errors.defaultValidityDays = 'Validade padrão deve ser entre 1 e 365 dias.';
    else defaultValidityDays = n;
  }

  let quotePrefix = current.quotePrefix;
  if ('quotePrefix' in src) quotePrefix = sanitizePrefix(src.quotePrefix);

  let nextNumber = current.nextNumber;
  if ('nextNumber' in src) {
    const n = Number(src.nextNumber);
    if (!Number.isInteger(n) || n < 1 || n > 999_999) errors.nextNumber = 'Próximo número inválido.';
    else nextNumber = n;
  }

  if (Object.keys(errors).length) return { ok: false, errors, settings: current };

  db.prepare(
    `UPDATE settings SET company_name=?, cnpj=?, address=?, phone=?, email=?, site=?, accent_color=?, logo_data_url=?, default_validity_days=?, quote_prefix=?, next_number=?, updated_at=? WHERE user_id=?`
  ).run(
    companyName,
    cnpj,
    address,
    phone,
    email,
    site,
    accentColor,
    logoDataUrl,
    defaultValidityDays,
    quotePrefix,
    nextNumber,
    nowISO(),
    userId
  );
  return { ok: true, errors: {}, settings: getSettings(db, userId) };
}

/* ------------------------------------------------------------------ */
/* Catálogo                                                            */
/* ------------------------------------------------------------------ */

export function listCatalog(db, userId) {
  return db
    .prepare('SELECT * FROM catalog_items WHERE user_id = ? ORDER BY name COLLATE NOCASE, id')
    .all(userId)
    .map((r) => ({ id: r.id, name: r.name, unit: r.unit, price: r.price, createdAt: r.created_at }));
}

function validateCatalogInput(raw) {
  const errors = {};
  const name = raw?.name == null ? '' : String(raw.name).trim();
  if (!name) errors.name = 'Informe o nome do item.';
  else if (name.length > 120) errors.name = 'Nome deve ter no máximo 120 caracteres.';
  const unit = UNITS.includes(raw?.unit) ? raw.unit : 'un';
  const price = Number(raw?.price);
  if (!Number.isInteger(price) || price < 0 || price > LIMITS.UNIT_PRICE_MAX) {
    errors.price = 'Preço inválido.';
  }
  return { ok: Object.keys(errors).length === 0, errors, value: { name, unit, price: Number.isInteger(price) ? price : 0 } };
}

export function createCatalogItem(db, userId, raw) {
  const v = validateCatalogInput(raw);
  if (!v.ok) return { error: 'VALIDATION', errors: v.errors };
  const count = db.prepare('SELECT COUNT(*) AS n FROM catalog_items WHERE user_id = ?').get(userId).n;
  if (count >= 500) return { error: 'VALIDATION', errors: { name: 'Limite de 500 itens no catálogo atingido.' } };
  const info = db
    .prepare('INSERT INTO catalog_items (user_id, name, unit, price, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, v.value.name, v.value.unit, v.value.price, nowISO());
  return { item: { id: Number(info.lastInsertRowid), ...v.value } };
}

export function updateCatalogItem(db, userId, id, raw) {
  const existing = db.prepare('SELECT * FROM catalog_items WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) return { error: 'NOT_FOUND' };
  const v = validateCatalogInput(raw);
  if (!v.ok) return { error: 'VALIDATION', errors: v.errors };
  db.prepare('UPDATE catalog_items SET name=?, unit=?, price=? WHERE id=? AND user_id=?').run(
    v.value.name,
    v.value.unit,
    v.value.price,
    id,
    userId
  );
  return { item: { id, ...v.value } };
}

export function deleteCatalogItem(db, userId, id) {
  const info = db.prepare('DELETE FROM catalog_items WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

/* ------------------------------------------------------------------ */
/* Itens, snapshots e numeração                                        */
/* ------------------------------------------------------------------ */

function replaceItems(db, quoteId, items) {
  db.prepare('DELETE FROM quote_items WHERE quote_id = ?').run(quoteId);
  const stmt = db.prepare(
    'INSERT INTO quote_items (quote_id, position, description, unit, quantity, unit_price, total) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  items.forEach((item, i) => {
    stmt.run(quoteId, i + 1, item.description, item.unit || 'un', item.quantity, item.unitPrice, item.total);
  });
}

export function buildSnapshot(quote) {
  return JSON.stringify({
    number: quote.number,
    date: quote.date,
    validUntil: quote.validUntil,
    clientName: quote.clientName,
    clientPhone: quote.clientPhone,
    clientEmail: quote.clientEmail,
    clientDoc: quote.clientDoc,
    clientAddress: quote.clientAddress,
    paymentMethod: quote.paymentMethod,
    notes: quote.notes,
    subtotal: quote.subtotal,
    addition: quote.addition,
    discount: quote.discount,
    total: quote.total,
    status: quote.status,
    items: (quote.items || []).map((it) => ({
      description: it.description,
      unit: it.unit,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      total: it.total
    }))
  });
}

function insertVersionSnapshot(db, quoteId, version, quote, note) {
  db.prepare('INSERT INTO quote_versions (quote_id, version, snapshot, note, created_at) VALUES (?, ?, ?, ?, ?)').run(
    quoteId,
    version,
    buildSnapshot(quote),
    note || '',
    nowISO()
  );
}

/**
 * Gera o próximo número livre (incrementa o contador, pulando números já usados).
 * Chamar dentro de transação.
 */
export function allocateNumber(db, userId) {
  ensureSettingsRow(db, userId);
  const row = db.prepare('SELECT quote_prefix, next_number FROM settings WHERE user_id = ?').get(userId);
  let seq = row.next_number;
  let number;
  let guard = 0;
  do {
    number = generateQuoteNumber(row.quote_prefix, seq);
    seq += 1;
    guard += 1;
  } while (
    guard < 100000 &&
    db.prepare('SELECT 1 AS x FROM quotes WHERE user_id = ? AND number = ?').get(userId, number)
  );
  db.prepare('UPDATE settings SET next_number = ?, updated_at = ? WHERE user_id = ?').run(seq, nowISO(), userId);
  return number;
}

/* ------------------------------------------------------------------ */
/* Orçamentos: leitura                                                 */
/* ------------------------------------------------------------------ */

export function getQuote(db, userId, id) {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ? AND user_id = ?').get(id, userId);
  if (!row) return null;
  return mapQuote(row, fetchItems(db, row.id));
}

export function getQuoteByToken(db, token) {
  if (!token || typeof token !== 'string') return null;
  const row = db.prepare('SELECT * FROM quotes WHERE public_token = ?').get(token);
  if (!row) return null;
  return { quote: mapQuote(row, fetchItems(db, row.id)), userId: row.user_id };
}

function escapeLike(s) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function listQuotes(db, userId, { status, q, from, to, limit } = {}) {
  const where = ['user_id = ?'];
  const params = [userId];
  if (status && STATUS_LIST.includes(status)) {
    where.push('status = ?');
    params.push(status);
  }
  if (q && String(q).trim()) {
    where.push("(number LIKE ? ESCAPE '\\' OR client_name LIKE ? ESCAPE '\\')");
    const like = `%${escapeLike(String(q).trim())}%`;
    params.push(like, like);
  }
  if (from) {
    where.push('date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('date <= ?');
    params.push(to);
  }
  let sql = `SELECT * FROM quotes WHERE ${where.join(' AND ')} ORDER BY date DESC, id DESC`;
  const lim = Number(limit);
  if (Number.isInteger(lim) && lim > 0) {
    sql += ' LIMIT ?';
    params.push(Math.min(lim, 1000));
  }
  return db.prepare(sql).all(...params).map(mapQuoteSummary);
}

export function listClients(db, userId, q = '') {
  const rows = db
    .prepare(
      `SELECT client_name, client_phone, client_email, client_doc, client_address
       FROM quotes WHERE user_id = ? AND client_name <> '' ORDER BY id DESC`
    )
    .all(userId);
  const seen = new Map();
  for (const r of rows) {
    const key = r.client_name.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.set(key, {
        name: r.client_name,
        phone: r.client_phone,
        email: r.client_email,
        doc: r.client_doc,
        address: r.client_address
      });
    }
  }
  let list = [...seen.values()];
  const term = String(q || '').trim().toLowerCase();
  if (term) list = list.filter((c) => c.name.toLowerCase().includes(term));
  return list.slice(0, 10);
}

export function listVersions(db, userId, quoteId) {
  const owned = db.prepare('SELECT id FROM quotes WHERE id = ? AND user_id = ?').get(quoteId, userId);
  if (!owned) return null;
  return db
    .prepare('SELECT version, snapshot, note, created_at FROM quote_versions WHERE quote_id = ? ORDER BY version DESC')
    .all(quoteId)
    .map((r) => {
      let snap = {};
      try {
        snap = JSON.parse(r.snapshot);
      } catch {
        /* ignore */
      }
      return {
        version: r.version,
        note: r.note,
        createdAt: r.created_at,
        total: snap.total ?? 0,
        status: snap.status || STATUS.RASCUNHO
      };
    });
}

/* ------------------------------------------------------------------ */
/* Orçamentos: escrita                                                 */
/* ------------------------------------------------------------------ */

function insertQuoteRow(db, userId, data, { status = STATUS.RASCUNHO, version = 1 } = {}) {
  const now = nowISO();
  const info = db
    .prepare(
      `INSERT INTO quotes (user_id, number, version, date, valid_until, client_name, client_phone, client_email, client_doc, client_address, payment_method, notes, subtotal, addition, discount, total, status, public_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      data.number,
      version,
      data.date,
      data.validUntil || '',
      data.clientName || '',
      data.clientPhone || '',
      data.clientEmail || '',
      data.clientDoc || '',
      data.clientAddress || '',
      data.paymentMethod || '',
      data.notes || '',
      data.subtotal || 0,
      data.addition || 0,
      data.discount || 0,
      data.total || 0,
      status,
      newToken(),
      now,
      now
    );
  const id = Number(info.lastInsertRowid);
  replaceItems(db, id, data.items || []);
  return id;
}

/**
 * Cria um orçamento a partir de um `value` já validado.
 * @param {object} opts { status, note, createdAt, approvedAt, rejectedAt }
 */
export function createQuote(db, userId, value, opts = {}) {
  return tx(db, () => {
    const number = value.number || allocateNumber(db, userId);
    const status = STATUS_LIST.includes(opts.status) ? opts.status : STATUS.RASCUNHO;
    const id = insertQuoteRow(db, userId, { ...value, number }, { status });
    if (opts.createdAt) {
      db.prepare('UPDATE quotes SET created_at = ?, updated_at = ?, approved_at = ?, rejected_at = ? WHERE id = ?').run(
        opts.createdAt,
        opts.updatedAt || opts.createdAt,
        opts.approvedAt || null,
        opts.rejectedAt || null,
        id
      );
    }
    const quote = fetchQuote(db, id);
    insertVersionSnapshot(db, id, 1, quote, opts.note || 'Criação');
    return quote;
  });
}

function applyContentUpdate(db, userId, existing, next, note) {
  const now = nowISO();
  let version = existing.version;
  let versionNote = note;
  if (existing.status !== STATUS.RASCUNHO) {
    version = existing.version + 1;
    versionNote = note || 'Alteração após envio';
  }
  db.prepare(
    `UPDATE quotes SET number=?, version=?, date=?, valid_until=?, client_name=?, client_phone=?, client_email=?, client_doc=?, client_address=?, payment_method=?, notes=?, subtotal=?, addition=?, discount=?, total=?, updated_at=? WHERE id=? AND user_id=?`
  ).run(
    next.number || existing.number,
    version,
    next.date,
    next.validUntil || '',
    next.clientName || '',
    next.clientPhone || '',
    next.clientEmail || '',
    next.clientDoc || '',
    next.clientAddress || '',
    next.paymentMethod || '',
    next.notes || '',
    next.subtotal || 0,
    next.addition || 0,
    next.discount || 0,
    next.total || 0,
    now,
    existing.id,
    userId
  );
  replaceItems(db, existing.id, next.items || []);
  if (existing.status === STATUS.RASCUNHO) {
    db.prepare('DELETE FROM quote_versions WHERE quote_id = ? AND version = ?').run(existing.id, version);
    versionNote = versionNote || 'Rascunho atualizado';
  }
  const updated = fetchQuote(db, existing.id);
  insertVersionSnapshot(db, existing.id, version, updated, versionNote);
  return updated;
}

export function updateQuote(db, userId, id, value, opts = {}) {
  return tx(db, () => {
    const existing = getQuote(db, userId, id);
    if (!existing) return null;
    const next = { ...value, number: value.number || existing.number };
    const changed =
      existing.number !== next.number || contentFingerprint(existing) !== contentFingerprint(next);
    if (!changed) return existing;
    return applyContentUpdate(db, userId, existing, next, opts.note);
  });
}

export function restoreVersion(db, userId, id, versionNumber) {
  return tx(db, () => {
    const existing = getQuote(db, userId, id);
    if (!existing) return { error: 'NOT_FOUND' };
    const row = db
      .prepare('SELECT snapshot FROM quote_versions WHERE quote_id = ? AND version = ?')
      .get(id, versionNumber);
    if (!row) return { error: 'VERSION_NOT_FOUND' };
    let snap;
    try {
      snap = JSON.parse(row.snapshot);
    } catch {
      return { error: 'VERSION_NOT_FOUND' };
    }
    const v = validateQuoteInput({ ...snap, number: existing.number }, { forSend: false });
    if (!v.ok) return { error: 'VALIDATION', errors: v.errors };
    const quote = applyContentUpdate(db, userId, existing, v.value, `Restaurado da v${versionNumber}`);
    return { quote };
  });
}

export function duplicateQuote(db, userId, id) {
  return tx(db, () => {
    const existing = getQuote(db, userId, id);
    if (!existing) return null;
    const settings = getSettings(db, userId);
    const today = todayISO();
    const v = validateQuoteInput(
      {
        date: today,
        validUntil: addDaysISO(today, settings.defaultValidityDays || 7),
        clientName: existing.clientName,
        clientPhone: existing.clientPhone,
        clientEmail: existing.clientEmail,
        clientDoc: existing.clientDoc,
        clientAddress: existing.clientAddress,
        paymentMethod: existing.paymentMethod,
        notes: existing.notes,
        items: existing.items,
        addition: existing.addition,
        discount: existing.discount
      },
      { forSend: false }
    );
    if (!v.ok) return { error: 'VALIDATION', errors: v.errors };
    const quote = createQuote(db, userId, v.value, { note: `Duplicado de ${existing.number}` });
    return { quote };
  });
}

export function deleteQuote(db, userId, id) {
  const info = db.prepare('DELETE FROM quotes WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

export function setQuoteStatus(db, userId, id, status) {
  return tx(db, () => {
    const existing = getQuote(db, userId, id);
    if (!existing) return { error: 'NOT_FOUND' };
    if (!STATUS_LIST.includes(status)) {
      return { error: 'VALIDATION', errors: { status: 'Status inválido.' } };
    }
    if (status !== STATUS.RASCUNHO) {
      const v = validateQuoteInput(existing, { forSend: true });
      if (!v.ok) return { error: 'VALIDATION', errors: v.errors };
    }
    const now = nowISO();
    let { approvedAt, rejectedAt, rejectionReason, signatureDataUrl, signerName } = existing;
    if (status === STATUS.APROVADO) {
      approvedAt = approvedAt || now;
      rejectedAt = null;
      rejectionReason = '';
    } else if (status === STATUS.RECUSADO) {
      rejectedAt = rejectedAt || now;
      approvedAt = null;
    } else {
      approvedAt = null;
      rejectedAt = null;
      rejectionReason = '';
      signatureDataUrl = '';
      signerName = '';
    }
    db.prepare(
      'UPDATE quotes SET status=?, approved_at=?, rejected_at=?, rejection_reason=?, signature_data_url=?, signer_name=?, updated_at=? WHERE id=? AND user_id=?'
    ).run(status, approvedAt, rejectedAt, rejectionReason, signatureDataUrl, signerName, now, id, userId);
    return { quote: getQuote(db, userId, id) };
  });
}

/* ------------------------------------------------------------------ */
/* Decisão pública (link de aprovação)                                 */
/* ------------------------------------------------------------------ */

export function approveQuoteByToken(db, token, { signerName, signatureDataUrl } = {}) {
  return tx(db, () => {
    const found = getQuoteByToken(db, token);
    if (!found) return { error: 'NOT_FOUND' };
    const { quote } = found;
    if (quote.status === STATUS.APROVADO) return { error: 'ALREADY_APPROVED' };
    if (quote.status === STATUS.RECUSADO) return { error: 'ALREADY_REJECTED' };
    if (isQuoteExpired(quote.validUntil, quote.status)) return { error: 'EXPIRED', quote };

    const errors = {};
    const signer = signerName == null ? '' : String(signerName).trim();
    const effectiveSigner = signer || quote.clientName;
    if (!effectiveSigner) errors.signerName = 'Informe o nome de quem está aprovando.';
    else if (effectiveSigner.length > 120) errors.signerName = 'Nome muito longo.';
    let sig = signatureDataUrl == null ? '' : String(signatureDataUrl);
    if (sig) {
      if (sig.length > 400_000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig)) {
        errors.signatureDataUrl = 'Assinatura inválida.';
      }
    }
    if (Object.keys(errors).length) return { error: 'VALIDATION', errors };

    const now = nowISO();
    db.prepare(
      'UPDATE quotes SET status=?, approved_at=?, rejected_at=NULL, rejection_reason=?, signer_name=?, signature_data_url=?, updated_at=? WHERE id=?'
    ).run(STATUS.APROVADO, now, '', effectiveSigner, sig, now, quote.id);
    return { quote: fetchQuote(db, quote.id) };
  });
}

export function rejectQuoteByToken(db, token, { reason } = {}) {
  return tx(db, () => {
    const found = getQuoteByToken(db, token);
    if (!found) return { error: 'NOT_FOUND' };
    const { quote } = found;
    if (quote.status === STATUS.APROVADO) return { error: 'ALREADY_APPROVED' };
    if (quote.status === STATUS.RECUSADO) return { error: 'ALREADY_REJECTED' };
    const r = reason == null ? '' : String(reason).trim();
    if (r.length > 500) return { error: 'VALIDATION', errors: { reason: 'Motivo deve ter no máximo 500 caracteres.' } };
    const now = nowISO();
    db.prepare(
      'UPDATE quotes SET status=?, rejected_at=?, rejection_reason=?, approved_at=NULL, updated_at=? WHERE id=?'
    ).run(STATUS.RECUSADO, now, r, now, quote.id);
    return { quote: fetchQuote(db, quote.id) };
  });
}
