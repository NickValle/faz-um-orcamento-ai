import { formatCents, formatDateBR } from '/shared/calc.js';
import { esc, formatQty, formatDateTimeBR } from './ui.js';

/**
 * Pré-visualização em HTML do orçamento (espelha o layout do PDF).
 */
export function renderQuotePreview(container, quote, settings = {}) {
  const accent = /^#[0-9a-fA-F]{6}$/.test(settings.accentColor || '') ? settings.accentColor : '#1d4ed8';
  container.style.setProperty('--accent', accent);

  const company = (settings.companyName || 'Sua empresa').trim();
  const leftInfo = [settings.cnpj, settings.address].filter(Boolean).map(esc).join('\n');
  const rightLines = [settings.phone, settings.email, settings.site].filter(Boolean).map(esc).join('\n');
  const logo =
    settings.logoDataUrl && /^data:image\/(png|jpeg|webp);base64,/.test(settings.logoDataUrl)
      ? `<img class="pv-logo" src="${esc(settings.logoDataUrl)}" alt="Logo de ${esc(company)}">`
      : '';

  const items = Array.isArray(quote.items) ? quote.items : [];
  const rows = items.length
    ? items
        .map(
          (it, i) => `
            <tr>
              <td class="center">${i + 1}</td>
              <td>${esc(it.description)}</td>
              <td class="center hide-sm">${esc(it.unit || 'un')}</td>
              <td class="right">${formatQty(it.quantity)}</td>
              <td class="right hide-sm">${formatCents(it.unitPrice)}</td>
              <td class="right strong">${formatCents(it.total)}</td>
            </tr>`
        )
        .join('')
    : `<tr><td colspan="6" class="center" style="color:#94a3b8">Nenhum item adicionado.</td></tr>`;

  const totals = [
    `<div class="pv-total-line"><span>Subtotal</span><span>${formatCents(quote.subtotal)}</span></div>`
  ];
  if (quote.addition > 0) {
    totals.push(
      `<div class="pv-total-line"><span>Acréscimo</span><span>${formatCents(quote.addition)}</span></div>`
    );
  }
  if (quote.discount > 0) {
    totals.push(
      `<div class="pv-total-line"><span>Desconto</span><span>- ${formatCents(quote.discount)}</span></div>`
    );
  }
  totals.push(
    `<div class="pv-total-line grand"><span>Total</span><span>${formatCents(quote.total)}</span></div>`
  );

  const notesParts = [];
  notesParts.push(
    `<div><b>Forma de pagamento:</b> ${esc(quote.paymentMethod || '-')}</div>`
  );
  if (quote.notes && String(quote.notes).trim()) {
    notesParts.push(`<div style="margin-top:6px"><b>Observações:</b>\n${esc(String(quote.notes).trim())}</div>`);
  }

  const sigImg =
    quote.signatureDataUrl && /^data:image\/png;base64,/.test(quote.signatureDataUrl)
      ? `<img src="${esc(quote.signatureDataUrl)}" alt="Assinatura digital">`
      : '';
  const sigNote =
    quote.signatureDataUrl && quote.signerName
      ? `<small>Assinado digitalmente por ${esc(quote.signerName)}${
          quote.approvedAt ? ` em ${formatDateTimeBR(quote.approvedAt)}` : ''
        }</small>`
      : '';

  container.innerHTML = `
    <div class="pv-header">
      <div class="pv-company">
        ${logo}
        <div>
          <div class="pv-company-name">${esc(company)}</div>
          ${leftInfo ? `<div class="pv-company-info">${leftInfo}</div>` : ''}
        </div>
      </div>
      ${rightLines ? `<div class="pv-right">${rightLines}</div>` : ''}
    </div>

    <div class="pv-strip">
      <div><b>Orçamento:</b> ${esc(quote.number || '-')}</div>
      <div><b>Data:</b> ${formatDateBR(quote.date)}</div>
      <div><b>Validade:</b> ${formatDateBR(quote.validUntil)}</div>
    </div>

    <div class="pv-section-title">Dados do cliente</div>
    <div class="pv-client">
      <div class="pv-row full"><span class="pv-label">Nome</span>${esc(quote.clientName || '-')}</div>
      <div class="pv-row"><span class="pv-label">Telefone</span>${esc(quote.clientPhone || '-')}</div>
      <div class="pv-row"><span class="pv-label">E-mail</span>${esc(quote.clientEmail || '-')}</div>
      <div class="pv-row"><span class="pv-label">CPF / CNPJ</span>${esc(quote.clientDoc || '-')}</div>
      <div class="pv-row full"><span class="pv-label">Endereço</span>${esc(quote.clientAddress || '-')}</div>
    </div>

    <div class="pv-section-title">Itens</div>
    <table class="pv-table">
      <thead>
        <tr>
          <th style="width:22px">#</th>
          <th>Descrição do serviço</th>
          <th class="center hide-sm" style="width:34px">Un.</th>
          <th class="right" style="width:44px">Qtd.</th>
          <th class="right hide-sm" style="width:64px">Valor unit.</th>
          <th class="right" style="width:70px">Total</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="pv-totals">${totals.join('')}</div>

    <div class="pv-notes">${notesParts.join('')}</div>

    <div class="pv-sign">
      <div>${esc(company)}</div>
      <div>${sigImg}${esc(quote.clientName || 'Cliente')}${sigNote}</div>
    </div>`;
}
