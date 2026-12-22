import { describe, it, expect } from 'vitest';
import { buildQuoteEmail, createMailer } from '../server/mailer.js';

const quote = {
  number: 'ORC-0007',
  clientName: 'Maria <script>alert(1)</script>',
  validUntil: '2026-12-31',
  subtotal: 100000,
  addition: 5000,
  discount: 2000,
  total: 103000,
  items: [{ description: 'Cobertura <b>premium</b>', unit: 'm²', quantity: 10, unitPrice: 10000, total: 100000 }]
};

describe('buildQuoteEmail', () => {
  it('inclui resumo, link e escapa HTML de campos do usuário', () => {
    const { subject, html, text } = buildQuoteEmail({
      quote,
      company: { companyName: 'Empresa Teste', accentColor: '#1d4ed8' },
      link: 'https://app.example.com/aprovacao/abc123'
    });
    expect(subject).toContain('ORC-0007');
    expect(subject).toContain('Empresa Teste');
    expect(html).toContain('https://app.example.com/aprovacao/abc123');
    expect(html).toContain('Empresa Teste');
    expect(html).toContain('1.030,00');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<b>premium</b>');
    expect(text).toContain('Ver e aprovar online: https://app.example.com/aprovacao/abc123');
  });

  it('usa cor padrão quando a cor da empresa é inválida', () => {
    const { html } = buildQuoteEmail({
      quote,
      company: { companyName: 'X', accentColor: 'red; background:url(x)' },
      link: 'https://x.test/aprovacao/1'
    });
    expect(html).toContain('background:#1d4ed8');
    expect(html).not.toContain('url(x)');
  });
});

describe('createMailer', () => {
  it('não está configurado sem SMTP_HOST/SMTP_PORT', async () => {
    const mailer = createMailer({});
    expect(mailer.isConfigured()).toBe(false);
    await expect(
      mailer.sendQuote({ to: 'a@b.com', quote, company: {}, link: 'https://x.test/aprovacao/1' })
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED' });
  });

  it('considera configurado quando host e porta existem', () => {
    const mailer = createMailer({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587' });
    expect(mailer.isConfigured()).toBe(true);
  });
});
