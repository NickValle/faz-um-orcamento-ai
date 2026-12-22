import { describe, it, expect } from 'vitest';
import {
  STATUS,
  lineTotalCents,
  computeQuoteTotals,
  formatCents,
  formatCentsCompact,
  parseMoneyToCents,
  maskMoneyInput,
  isValidISODate,
  formatDateBR,
  addDaysISO,
  todayISO,
  isQuoteExpired,
  generateQuoteNumber,
  sanitizePrefix,
  validateQuoteInput,
  contentFingerprint
} from '../shared/calc.js';

const plain = (s) => s.replace(/\u00a0/g, ' ');

describe('dinheiro', () => {
  it('calcula o total da linha com arredondamento em centavos', () => {
    expect(lineTotalCents(10, 19990)).toBe(199900);
    expect(lineTotalCents(2.5, 9000)).toBe(22500);
    expect(lineTotalCents(0.1, 333)).toBe(33);
    expect(lineTotalCents(3, 100)).toBe(300);
    expect(lineTotalCents(-1, 100)).toBe(0);
    expect(lineTotalCents(NaN, 100)).toBe(0);
  });

  it('soma subtotal, acréscimo e desconto', () => {
    const t = computeQuoteTotals(
      [
        { quantity: 10, unitPrice: 19990 },
        { quantity: 2.5, unitPrice: 9000 }
      ],
      1000,
      500
    );
    expect(t.subtotal).toBe(222400);
    expect(t.total).toBe(222900);
    expect(t.items[0].total).toBe(199900);
    expect(t.items[1].total).toBe(22500);
  });

  it('formata valores em pt-BR', () => {
    expect(plain(formatCents(123456))).toBe('R$ 1.234,56');
    expect(plain(formatCents(0))).toBe('R$ 0,00');
    expect(plain(formatCents(-5000))).toBe('-R$ 50,00');
    expect(formatCentsCompact(0)).toBe('R$ 0');
    expect(formatCentsCompact(250000)).toContain('mil');
    expect(formatCentsCompact(123456789)).toContain('mi');
  });

  it('converte texto em centavos', () => {
    expect(parseMoneyToCents('R$ 1.234,56')).toBe(123456);
    expect(parseMoneyToCents('1234.56')).toBe(123456);
    expect(parseMoneyToCents(12.5)).toBe(1250);
    expect(parseMoneyToCents('')).toBe(0);
    expect(parseMoneyToCents('abc')).toBe(0);
  });

  it('máscara de digitação de moeda', () => {
    expect(plain(maskMoneyInput('1234'))).toBe('R$ 12,34');
    expect(maskMoneyInput('')).toBe('');
  });
});

describe('datas', () => {
  it('valida datas ISO de calendário', () => {
    expect(isValidISODate('2026-12-21')).toBe(true);
    expect(isValidISODate('2026-02-30')).toBe(false);
    expect(isValidISODate('21/12/2026')).toBe(false);
    expect(isValidISODate('')).toBe(false);
  });

  it('formata data para dd/mm/aaaa', () => {
    expect(formatDateBR('2026-07-05')).toBe('05/07/2026');
    expect(formatDateBR('')).toBe('---');
  });

  it('soma dias atravessando mês e ano', () => {
    expect(addDaysISO('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysISO('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('detecta orçamento vencido apenas em aberto', () => {
    expect(isQuoteExpired('2026-01-01', STATUS.ENVIADO, '2026-01-10')).toBe(true);
    expect(isQuoteExpired('2026-01-01', STATUS.RASCUNHO, '2026-01-10')).toBe(true);
    expect(isQuoteExpired('2026-01-01', STATUS.APROVADO, '2026-01-10')).toBe(false);
    expect(isQuoteExpired('2026-01-01', STATUS.RECUSADO, '2026-01-10')).toBe(false);
    expect(isQuoteExpired('2026-02-01', STATUS.ENVIADO, '2026-01-10')).toBe(false);
  });
});

describe('numeração', () => {
  it('gera número com zero à esquerda e prefixo', () => {
    expect(generateQuoteNumber('ORC-', 7)).toBe('ORC-0007');
    expect(generateQuoteNumber('', 12345)).toBe('12345');
    expect(generateQuoteNumber('A/B ', 1)).toBe('A/B0001');
  });

  it('sanitiza o prefixo', () => {
    expect(sanitizePrefix('  ORC #1 <script> ')).toBe('ORC1script');
    expect(sanitizePrefix(null)).toBe('');
  });
});

describe('validateQuoteInput', () => {
  const baseItem = { description: 'Cobertura em policarbonato', unit: 'm²', quantity: 10, unitPrice: 18990 };

  it('aceita rascunho vazio', () => {
    const r = validateQuoteInput({}, { today: '2026-12-21' });
    expect(r.ok).toBe(true);
    expect(r.value.date).toBe('2026-12-21');
    expect(r.value.items).toEqual([]);
    expect(r.value.total).toBe(0);
  });

  it('normaliza itens e recalcula totais ignorando valores do cliente', () => {
    const r = validateQuoteInput(
      {
        date: '2026-12-01',
        validUntil: '2026-12-10',
        items: [{ ...baseItem, total: 999999 }, { description: 'Instalação', unit: 'h', quantity: 2, unitPrice: 9000 }],
        addition: 1000,
        discount: 500,
        subtotal: 1,
        total: 1
      },
      { today: '2026-12-21' }
    );
    expect(r.ok).toBe(true);
    expect(r.value.subtotal).toBe(189900 + 18000);
    expect(r.value.total).toBe(189900 + 18000 + 1000 - 500);
    expect(r.value.items[0].unit).toBe('m²');
    expect(r.value.items[0].total).toBe(189900);
  });

  it('usa unidade padrão quando inválida', () => {
    const r = validateQuoteInput({ items: [{ ...baseItem, unit: 'xyz' }] });
    expect(r.ok).toBe(true);
    expect(r.value.items[0].unit).toBe('un');
  });

  it('exige cliente e itens ao enviar', () => {
    const r = validateQuoteInput({}, { forSend: true });
    expect(r.ok).toBe(false);
    expect(r.errors.clientName).toBeTruthy();
    expect(r.errors.items).toBeTruthy();
  });

  it('rejeita validade anterior à data', () => {
    const r = validateQuoteInput({ date: '2026-12-10', validUntil: '2026-12-01' });
    expect(r.ok).toBe(false);
    expect(r.errors.validUntil).toBeTruthy();
  });

  it('rejeita e-mail inválido', () => {
    const r = validateQuoteInput({ clientEmail: 'nao-e-email' });
    expect(r.ok).toBe(false);
    expect(r.errors.clientEmail).toBeTruthy();
  });

  it('rejeita desconto maior que subtotal + acréscimo', () => {
    const r = validateQuoteInput({ items: [baseItem], discount: 999999999 });
    expect(r.ok).toBe(false);
    expect(r.errors.discount).toBeTruthy();
  });

  it('rejeita item com descrição vazia ou quantidade inválida', () => {
    const r = validateQuoteInput({
      items: [
        { description: '', unit: 'un', quantity: 1, unitPrice: 100 },
        { description: 'Ok', unit: 'un', quantity: 0, unitPrice: 100 },
        { description: 'Ok 2', unit: 'un', quantity: 'abc', unitPrice: 100 }
      ]
    });
    expect(r.ok).toBe(false);
    expect(r.errors['items.0.description']).toBeTruthy();
    expect(r.errors['items.1.quantity']).toBeTruthy();
    expect(r.errors['items.2.quantity']).toBeTruthy();
  });

  it('limita o número de itens', () => {
    const items = Array.from({ length: 101 }, (_, i) => ({ ...baseItem, description: `Item ${i}` }));
    const r = validateQuoteInput({ items });
    expect(r.ok).toBe(false);
    expect(r.errors.items).toBeTruthy();
  });

  it('detecta mudança de conteúdo pelo fingerprint', () => {
    const a = validateQuoteInput({ items: [baseItem] }).value;
    const b = validateQuoteInput({ items: [{ ...baseItem, quantity: 11 }] }).value;
    expect(contentFingerprint(a)).toBe(contentFingerprint({ ...a, items: a.items.map((i) => ({ ...i })) }));
    expect(contentFingerprint(a)).not.toBe(contentFingerprint(b));
  });
});

describe('todayISO', () => {
  it('retorna data local no formato ISO', () => {
    expect(isValidISODate(todayISO())).toBe(true);
    expect(todayISO(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
