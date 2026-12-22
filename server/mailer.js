import nodemailer from 'nodemailer';
import { formatCents, formatDateBR } from '../shared/calc.js';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Monta assunto, HTML e texto do e-mail de envio de orçamento (função pura, testável).
 */
export function buildQuoteEmail({ quote, company, link }) {
  const companyName = company?.companyName || 'Sua empresa';
  const accent = /^#[0-9a-fA-F]{6}$/.test(company?.accentColor || '') ? company.accentColor : '#1d4ed8';
  const itemsRows = (quote.items || [])
    .map(
      (it) => `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#111827">${esc(it.description)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#4b5563;text-align:center;white-space:nowrap">${esc(it.quantity)} ${esc(it.unit)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#111827;text-align:right;white-space:nowrap">${formatCents(it.total)}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="pt-BR"><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
    <div style="background:${accent};color:#ffffff;padding:24px 28px">
      <div style="font-size:20px;font-weight:bold">${esc(companyName)}</div>
      <div style="font-size:14px;opacity:.9;margin-top:4px">Orçamento ${esc(quote.number)}</div>
    </div>
    <div style="padding:28px">
      <p style="margin:0 0 12px;font-size:15px;color:#111827">Olá, <strong>${esc(quote.clientName || 'cliente')}</strong>!</p>
      <p style="margin:0 0 20px;font-size:15px;color:#374151;line-height:1.5">
        Segue o resumo do seu orçamento${quote.validUntil ? `, válido até <strong>${formatDateBR(quote.validUntil)}</strong>` : ''}.
      </p>
      <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:16px">
        <thead><tr>
          <th style="text-align:left;padding:8px 10px;border-bottom:2px solid #e5e7eb;font-size:12px;color:#6b7280;text-transform:uppercase">Descrição</th>
          <th style="text-align:center;padding:8px 10px;border-bottom:2px solid #e5e7eb;font-size:12px;color:#6b7280;text-transform:uppercase">Qtd.</th>
          <th style="text-align:right;padding:8px 10px;border-bottom:2px solid #e5e7eb;font-size:12px;color:#6b7280;text-transform:uppercase">Total</th>
        </tr></thead>
        <tbody>${itemsRows || '<tr><td colspan="3" style="padding:12px;color:#6b7280;font-size:14px">Sem itens.</td></tr>'}</tbody>
      </table>
      <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:24px">
        <tr><td style="padding:4px 0;font-size:14px;color:#4b5563">Subtotal</td><td style="padding:4px 0;font-size:14px;color:#111827;text-align:right">${formatCents(quote.subtotal)}</td></tr>
        ${quote.addition ? `<tr><td style="padding:4px 0;font-size:14px;color:#4b5563">Acréscimo</td><td style="padding:4px 0;font-size:14px;color:#111827;text-align:right">${formatCents(quote.addition)}</td></tr>` : ''}
        ${quote.discount ? `<tr><td style="padding:4px 0;font-size:14px;color:#4b5563">Desconto</td><td style="padding:4px 0;font-size:14px;color:#111827;text-align:right">- ${formatCents(quote.discount)}</td></tr>` : ''}
        <tr><td style="padding:10px 0 0;font-size:16px;font-weight:bold;color:#111827;border-top:1px solid #e5e7eb">Total</td><td style="padding:10px 0 0;font-size:18px;font-weight:bold;color:${accent};text-align:right;border-top:1px solid #e5e7eb">${formatCents(quote.total)}</td></tr>
      </table>
      <a href="${esc(link)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 22px;border-radius:8px">Ver orçamento e aprovar online</a>
      <p style="margin:20px 0 0;font-size:12px;color:#6b7280;line-height:1.5">Se o botão não funcionar, copie e cole este link no navegador:<br><span style="word-break:break-all;color:#374151">${esc(link)}</span></p>
    </div>
  </div>
</body></html>`;

  const text = [
    `${companyName} | Orçamento ${quote.number}`,
    '',
    `Olá, ${quote.clientName || 'cliente'}!`,
    `Total: ${formatCents(quote.total)}${quote.validUntil ? `, válido até ${formatDateBR(quote.validUntil)}` : ''}`,
    '',
    ...(quote.items || []).map((it) => `- ${it.description} (${it.quantity} ${it.unit}): ${formatCents(it.total)}`),
    '',
    `Ver e aprovar online: ${link}`
  ].join('\n');

  return { subject: `Orçamento ${quote.number} | ${companyName}`, html, text };
}

/**
 * Cria o serviço de e-mail. Se SMTP_HOST/SMTP_PORT não estiverem definidos,
 * isConfigured() retorna false e o envio responde 503 com instrução amigável.
 */
export function createMailer(env = process.env) {
  const configured = Boolean(env.SMTP_HOST && env.SMTP_PORT);
  let transporter = null;

  function getTransporter() {
    if (!transporter) {
      const port = Number(env.SMTP_PORT);
      transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure: env.SMTP_SECURE === 'true' || port === 465,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000
      });
    }
    return transporter;
  }

  return {
    isConfigured: () => configured,

    async sendQuote({ to, quote, company, link }) {
      if (!configured) {
        const err = new Error(
          'Envio de e-mail não configurado. Defina SMTP_HOST, SMTP_PORT, SMTP_USER e SMTP_PASS no arquivo .env.'
        );
        err.code = 'EMAIL_NOT_CONFIGURED';
        throw err;
      }
      const from = env.MAIL_FROM || env.SMTP_USER || 'Faz um Orçamento Aí <no-reply@example.com>';
      const { subject, html, text } = buildQuoteEmail({ quote, company, link });
      await getTransporter().sendMail({ from, to, subject, text, html });
      return { to };
    }
  };
}
