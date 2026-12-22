/**
 * Faz um Orçamento Aí: regras de negócio puras (sem DOM, sem banco).
 * Compartilhado entre servidor (Node), navegador e testes.
 * Todos os valores monetários são inteiros em centavos (BRL).
 */

export const STATUS = Object.freeze({
  RASCUNHO: 'rascunho',
  ENVIADO: 'enviado',
  APROVADO: 'aprovado',
  RECUSADO: 'recusado'
});

export const STATUS_LIST = Object.freeze([
  STATUS.RASCUNHO,
  STATUS.ENVIADO,
  STATUS.APROVADO,
  STATUS.RECUSADO
]);

export const STATUS_LABELS = Object.freeze({
  rascunho: 'Rascunho',
  enviado: 'Enviado',
  aprovado: 'Aprovado',
  recusado: 'Recusado'
});

export const UNITS = Object.freeze(['un', 'm²', 'm', 'h', 'serviço']);

export const LIMITS = Object.freeze({
  ITEMS: 100,
  DESC: 600,
  QTY_MAX: 1_000_000,
  UNIT_PRICE_MAX: 100_000_000_000, // R$ 1 bilhão
  MONEY_MAX: 100_000_000_000,
  CLIENT_NAME: 200,
  CLIENT_PHONE: 40,
  CLIENT_EMAIL: 200,
  CLIENT_DOC: 40,
  CLIENT_ADDRESS: 300,
  PAYMENT: 120,
  NOTES: 2000,
  NUMBER: 40
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ */
/* Dinheiro                                                            */
/* ------------------------------------------------------------------ */

export function roundCents(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

/** Total da linha em centavos: quantidade × valor unitário (arredondado). */
export function lineTotalCents(quantity, unitPriceCents) {
  const q = Number(quantity);
  const p = Number(unitPriceCents);
  if (!Number.isFinite(q) || !Number.isFinite(p) || q < 0 || p < 0) return 0;
  return Math.round(q * p);
}

/** Calcula totais de um orçamento. Retorna tudo em centavos. */
export function computeQuoteTotals(items = [], addition = 0, discount = 0) {
  const enriched = items.map((item) => ({
    ...item,
    total: lineTotalCents(item.quantity, item.unitPrice)
  }));
  const subtotal = enriched.reduce((sum, item) => sum + item.total, 0);
  const add = Math.max(0, roundCents(addition));
  const disc = Math.max(0, roundCents(discount));
  const total = subtotal + add - disc;
  return {
    items: enriched,
    subtotal,
    addition: add,
    discount: disc,
    total
  };
}

/* ------------------------------------------------------------------ */
/* Formatação (pt-BR)                                                  */
/* ------------------------------------------------------------------ */

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** 123456 -> "R$ 1.234,56" */
export function formatCents(cents) {
  return brl.format((Number(cents) || 0) / 100);
}

/** 123456 -> "1.234,56" (sem símbolo) */
export function formatCentsPlain(cents) {
  return ((Number(cents) || 0) / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/** Formatação compacta para eixos de gráfico: "R$ 850", "R$ 12,4 mil", "R$ 1,2 mi" */
export function formatCentsCompact(cents) {
  const value = (Number(cents) || 0) / 100;
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  }
  if (abs >= 10_000) {
    return `R$ ${(value / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  }
  if (abs >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  }
  return `R$ ${value.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

/** Aceita "1.234,56", "1234.56" ou número e devolve centavos. */
export function parseMoneyToCents(input) {
  if (typeof input === 'number' && Number.isFinite(input)) return Math.round(input * 100);
  if (typeof input !== 'string') return 0;
  let s = input.trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Máscara de digitação: "1234" -> 1234 centavos -> "R$ 12,34" */
export function maskMoneyInput(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, 13);
  if (!digits) return '';
  return formatCents(parseInt(digits, 10));
}

/* ------------------------------------------------------------------ */
/* Datas                                                               */
/* ------------------------------------------------------------------ */

export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidISODate(str) {
  if (typeof str !== 'string' || !DATE_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** '2026-12-21' -> '21/12/2026' (ou '---' se vazio/inválido) */
export function formatDateBR(iso) {
  if (!isValidISODate(iso)) return '---';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function addDaysISO(iso, days) {
  const base = isValidISODate(iso) ? iso : todayISO();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function isQuoteExpired(validUntil, status, today = todayISO()) {
  if (!isValidISODate(validUntil)) return false;
  if (status === STATUS.APROVADO || status === STATUS.RECUSADO) return false;
  return validUntil < today;
}

/* ------------------------------------------------------------------ */
/* Numeração                                                           */
/* ------------------------------------------------------------------ */

export function sanitizePrefix(prefix) {
  return String(prefix ?? '').trim().replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 12);
}

export function generateQuoteNumber(prefix, sequence) {
  const n = Math.max(1, Math.floor(Number(sequence) || 1));
  return `${sanitizePrefix(prefix)}${String(n).padStart(4, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Validação / normalização                                            */
/* ------------------------------------------------------------------ */

function text(value, max) {
  const s = value == null ? '' : String(value).trim();
  return { value: s, tooLong: s.length > max };
}

function normalizeItem(raw, index) {
  const description = raw?.description == null ? '' : String(raw.description).trim();
  const unit = UNITS.includes(raw?.unit) ? raw.unit : 'un';
  const quantity = Number(raw?.quantity);
  const unitPrice = roundCents(raw?.unitPrice);
  return {
    position: index + 1,
    description,
    unit,
    quantity: Number.isFinite(quantity) ? quantity : NaN,
    unitPrice
  };
}

/**
 * Valida e normaliza a entrada de um orçamento.
 * @param {object} raw
 * @param {{ forSend?: boolean, today?: string }} [opts]
 * @returns {{ ok: boolean, errors: Record<string,string>, value: object }}
 */
export function validateQuoteInput(raw, opts = {}) {
  const { forSend = false, today = todayISO() } = opts;
  const errors = {};
  const src = raw && typeof raw === 'object' ? raw : {};

  // Datas
  let date = typeof src.date === 'string' && src.date ? src.date.trim() : today;
  if (!isValidISODate(date)) {
    errors.date = 'Data inválida.';
    date = today;
  }
  let validUntil = typeof src.validUntil === 'string' ? src.validUntil.trim() : '';
  if (validUntil && !isValidISODate(validUntil)) {
    errors.validUntil = 'Validade inválida.';
    validUntil = '';
  } else if (validUntil && validUntil < date) {
    errors.validUntil = 'A validade não pode ser anterior à data do orçamento.';
  }

  // Número (vazio = automático, gerado pelo servidor)
  const number = text(src.number, LIMITS.NUMBER);
  if (number.tooLong) errors.number = `O número deve ter no máximo ${LIMITS.NUMBER} caracteres.`;

  // Cliente
  const clientName = text(src.clientName, LIMITS.CLIENT_NAME);
  if (clientName.tooLong) errors.clientName = 'Nome do cliente muito longo.';
  if (forSend && !clientName.value) errors.clientName = 'Informe o nome do cliente.';

  const clientPhone = text(src.clientPhone, LIMITS.CLIENT_PHONE);
  if (clientPhone.tooLong) errors.clientPhone = 'Telefone muito longo.';

  const clientEmail = text(src.clientEmail, LIMITS.CLIENT_EMAIL);
  if (clientEmail.tooLong) {
    errors.clientEmail = 'E-mail muito longo.';
  } else if (clientEmail.value && !EMAIL_RE.test(clientEmail.value)) {
    errors.clientEmail = 'E-mail inválido.';
  }

  const clientDoc = text(src.clientDoc, LIMITS.CLIENT_DOC);
  if (clientDoc.tooLong) errors.clientDoc = 'Documento muito longo.';

  const clientAddress = text(src.clientAddress, LIMITS.CLIENT_ADDRESS);
  if (clientAddress.tooLong) errors.clientAddress = 'Endereço muito longo.';

  const paymentMethod = text(src.paymentMethod, LIMITS.PAYMENT);
  if (paymentMethod.tooLong) errors.paymentMethod = 'Texto muito longo.';

  const notes = text(src.notes, LIMITS.NOTES);
  if (notes.tooLong) errors.notes = `Observações devem ter no máximo ${LIMITS.NOTES} caracteres.`;

  // Itens
  const rawItems = Array.isArray(src.items) ? src.items : [];
  if (rawItems.length > LIMITS.ITEMS) {
    errors.items = `Máximo de ${LIMITS.ITEMS} itens por orçamento.`;
  }
  const items = rawItems.slice(0, LIMITS.ITEMS).map(normalizeItem);
  items.forEach((item, i) => {
    if (!item.description) {
      errors[`items.${i}.description`] = `Item ${i + 1}: informe a descrição.`;
    } else if (item.description.length > LIMITS.DESC) {
      errors[`items.${i}.description`] = `Item ${i + 1}: descrição muito longa.`;
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > LIMITS.QTY_MAX) {
      errors[`items.${i}.quantity`] = `Item ${i + 1}: quantidade inválida.`;
    }
    if (!Number.isInteger(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > LIMITS.UNIT_PRICE_MAX) {
      errors[`items.${i}.unitPrice`] = `Item ${i + 1}: valor unitário inválido.`;
    }
  });
  if (forSend && items.length === 0) {
    errors.items = 'Adicione pelo menos um item ao orçamento.';
  }

  // Valores
  const additionRaw = Number(src.addition ?? 0);
  const discountRaw = Number(src.discount ?? 0);
  const addition = roundCents(additionRaw);
  const discount = roundCents(discountRaw);
  if (!Number.isFinite(additionRaw) || addition < 0 || addition > LIMITS.MONEY_MAX) {
    errors.addition = 'Acréscimo inválido.';
  }
  if (!Number.isFinite(discountRaw) || discount < 0 || discount > LIMITS.MONEY_MAX) {
    errors.discount = 'Desconto inválido.';
  }

  const safeItems = items.map((it) => ({
    ...it,
    quantity: Number.isFinite(it.quantity) ? Math.max(0, it.quantity) : 0,
    unitPrice: Number.isFinite(it.unitPrice) ? Math.max(0, it.unitPrice) : 0
  }));
  const totals = computeQuoteTotals(safeItems, addition, discount);
  if (totals.total < 0 && !errors.discount) {
    errors.discount = 'O desconto não pode ser maior que o subtotal + acréscimo.';
  }

  // Status (manual)
  const status = STATUS_LIST.includes(src.status) ? src.status : undefined;

  const value = {
    number: number.value,
    date,
    validUntil,
    clientName: clientName.value,
    clientPhone: clientPhone.value,
    clientEmail: clientEmail.value,
    clientDoc: clientDoc.value,
    clientAddress: clientAddress.value,
    paymentMethod: paymentMethod.value,
    notes: notes.value,
    items: totals.items.map(({ position, description, unit, quantity, unitPrice, total }) => ({
      position,
      description,
      unit,
      quantity,
      unitPrice,
      total
    })),
    subtotal: totals.subtotal,
    addition: totals.addition,
    discount: totals.discount,
    total: totals.total,
    ...(status ? { status } : {})
  };

  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** Hash estável (para detectar mudança de conteúdo e versionar). */
export function contentFingerprint(quote) {
  const items = (quote.items || []).map((it) => [
    it.description,
    it.unit,
    Number(it.quantity),
    Number(it.unitPrice)
  ]);
  return JSON.stringify([
    quote.number,
    quote.date,
    quote.validUntil,
    quote.clientName,
    quote.clientPhone,
    quote.clientEmail,
    quote.clientDoc,
    quote.clientAddress,
    quote.paymentMethod,
    quote.notes,
    Number(quote.addition),
    Number(quote.discount),
    items
  ]);
}
