import { formatCents, formatDateBR } from '/shared/calc.js';
import { formatQty } from './ui.js';

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [29, 78, 216];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixWithWhite(rgb, amount) {
  return rgb.map((c) => Math.round(c + (255 - c) * amount));
}

function loadImageSize(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function fitBox(w, h, maxW, maxH) {
  const ratio = Math.min(maxW / w, maxH / h);
  return { w: w * ratio, h: h * ratio };
}

/** Data local (dd/mm/aaaa) a partir de um timestamp ISO, evitando erro de fuso (UTC). */
function localDateBR(iso) {
  if (!iso) return '---';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '---';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/**
 * Monta o PDF (A4) do orçamento com jsPDF + autoTable.
 * @param {object} quote  orçamento (valores em centavos)
 * @param {object} settings dados da empresa (nome, cnpj, endereço, logo, cor de destaque...)
 * @returns {Promise<object>} instância do jsPDF
 */
export async function buildQuotePdf(quote, settings = {}) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw new Error('Biblioteca de PDF não carregada.');

  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 14;

  const accent = hexToRgb(settings.accentColor || '#1d4ed8');
  const accentSoft = mixWithWhite(accent, 0.88);
  const ink = [17, 24, 39];
  const ink2 = [71, 85, 105];
  const ink3 = [100, 116, 139];
  const line = [226, 232, 240];
  const company = (settings.companyName || 'Sua empresa').trim();

  /* ------------------------------ Cabeçalho ------------------------------ */
  let y = 12;
  let textX = M;
  if (settings.logoDataUrl) {
    const dims = await loadImageSize(settings.logoDataUrl);
    if (dims) {
      const fit = fitBox(dims.w, dims.h, 34, 17);
      const mimeMatch = /^data:image\/(png|jpeg|webp)/i.exec(settings.logoDataUrl);
      const fmt = mimeMatch ? mimeMatch[1].toUpperCase().replace('JPG', 'JPEG') : 'PNG';
      try {
        doc.addImage(settings.logoDataUrl, fmt, M, y, fit.w, fit.h);
        textX = M + 34 + 4;
      } catch {
        /* imagem inválida para o jsPDF: segue sem logo */
      }
    }
  }

  doc.setTextColor(...ink);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(company, textX, y + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...ink2);
  let leftY = y + 8.5;
  for (const block of [settings.cnpj, settings.address].filter(Boolean)) {
    for (const rawLine of String(block).split('\n')) {
      const ln = rawLine.trim();
      if (!ln) continue;
      const wrapped = doc.splitTextToSize(ln, pageW - M - textX - 58);
      doc.text(wrapped, textX, leftY);
      leftY += 3.8 * wrapped.length;
    }
  }

  let rightY = y + 4;
  doc.setFontSize(8.5);
  for (const ln of [settings.phone, settings.email, settings.site].filter(Boolean)) {
    doc.text(String(ln), pageW - M, rightY, { align: 'right' });
    rightY += 4.2;
  }

  const topY = Math.max(leftY, rightY, y + 20) - 2.5;
  doc.setDrawColor(...accent);
  doc.setLineWidth(0.7);
  doc.line(M, topY, pageW - M, topY);

  let currentY = topY + 5;

  /* ------------------------------- Tabelas ------------------------------- */
  const base = {
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.4,
      textColor: ink,
      lineColor: line,
      lineWidth: 0.25,
      overflow: 'linebreak',
      valign: 'middle'
    },
    headStyles: {
      fontStyle: 'bold',
      fontSize: 8,
      textColor: ink2,
      fillColor: [248, 250, 252],
      lineColor: line,
      lineWidth: 0.25
    },
    margin: { top: M, left: M, right: M, bottom: 18 }
  };
  const sectionHead = { fontStyle: 'bold', fontSize: 8, textColor: accent, fillColor: accentSoft, halign: 'center' };
  const lbl = { fontStyle: 'bold', textColor: ink2 };

  // Faixa de informações do orçamento
  doc.autoTable({
    ...base,
    startY: currentY,
    head: [
      [
        `Orçamento: ${quote.number || '-'}`,
        `Data: ${formatDateBR(quote.date)}`,
        `Validade: ${formatDateBR(quote.validUntil)}`
      ]
    ],
    headStyles: { ...base.headStyles, fillColor: accentSoft, textColor: accent, fontSize: 8.5 },
    columnStyles: { 0: { halign: 'left' }, 1: { halign: 'center' }, 2: { halign: 'right' } }
  });
  currentY = doc.lastAutoTable.finalY + 3.5;

  // Dados do cliente
  doc.autoTable({
    ...base,
    startY: currentY,
    head: [[{ content: 'Dados do cliente', colSpan: 4, styles: sectionHead }]],
    body: [
      [{ content: 'Nome', styles: lbl }, { content: quote.clientName || '-', colSpan: 3 }],
      [
        { content: 'Telefone', styles: lbl },
        quote.clientPhone || '-',
        { content: 'E-mail', styles: lbl },
        quote.clientEmail || '-'
      ],
      [{ content: 'CPF / CNPJ', styles: lbl }, { content: quote.clientDoc || '-', colSpan: 3 }],
      [{ content: 'Endereço', styles: lbl }, { content: quote.clientAddress || '-', colSpan: 3 }]
    ],
    columnStyles: { 0: { cellWidth: 27 }, 2: { cellWidth: 18 } }
  });
  currentY = doc.lastAutoTable.finalY + 3.5;

  // Itens
  const items = Array.isArray(quote.items) ? quote.items : [];
  const itemsBody = items.length
    ? items.map((it, i) => [
        String(i + 1),
        it.description,
        it.unit || 'un',
        formatQty(it.quantity),
        formatCents(it.unitPrice),
        formatCents(it.total)
      ])
    : [[{ content: 'Nenhum item informado.', colSpan: 6, styles: { halign: 'center', textColor: ink3 } }]];

  doc.autoTable({
    ...base,
    startY: currentY,
    head: [
      [
        { content: '#', styles: { halign: 'center' } },
        'Descrição do serviço',
        { content: 'Un.', styles: { halign: 'center' } },
        { content: 'Qtd.', styles: { halign: 'right' } },
        { content: 'Valor unit.', styles: { halign: 'right' } },
        { content: 'Total', styles: { halign: 'right' } }
      ]
    ],
    body: itemsBody,
    columnStyles: {
      0: { cellWidth: 8, halign: 'center', textColor: ink3 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 13, halign: 'center' },
      3: { cellWidth: 15, halign: 'right' },
      4: { cellWidth: 27, halign: 'right' },
      5: { cellWidth: 28, halign: 'right', fontStyle: 'bold' }
    }
  });
  currentY = doc.lastAutoTable.finalY + 3;

  // Totais (bloco à direita)
  const totalRows = [['Subtotal', formatCents(quote.subtotal)]];
  if (quote.addition > 0) totalRows.push(['Acréscimo', formatCents(quote.addition)]);
  // A fonte padrão do jsPDF não suporta o sinal de menos Unicode; usamos hífen ASCII.
  if (quote.discount > 0) totalRows.push(['Desconto', `- ${formatCents(quote.discount)}`]);
  totalRows.push([
    { content: 'Total', styles: { fontStyle: 'bold', fontSize: 10, textColor: accent } },
    {
      content: formatCents(quote.total),
      styles: { fontStyle: 'bold', fontSize: 10, textColor: accent, halign: 'right' }
    }
  ]);

  const totalsWidth = 82;
  doc.autoTable({
    ...base,
    startY: currentY,
    tableWidth: totalsWidth,
    margin: { top: M, left: pageW - M - totalsWidth, right: M, bottom: 18 },
    body: totalRows,
    columnStyles: { 0: { cellWidth: 42, textColor: ink2 }, 1: { cellWidth: totalsWidth - 42, halign: 'right' } },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === totalRows.length - 1) {
        data.cell.styles.fillColor = accentSoft;
      }
    }
  });
  currentY = doc.lastAutoTable.finalY + 3.5;

  // Pagamento e observações
  const notesText =
    `Forma de pagamento: ${quote.paymentMethod || '-'}` +
    (quote.notes && String(quote.notes).trim() ? `\n\nObservações:\n${String(quote.notes).trim()}` : '');
  doc.autoTable({
    ...base,
    startY: currentY,
    head: [[{ content: 'Pagamento e observações', colSpan: 1, styles: sectionHead }]],
    body: [[{ content: notesText, styles: { cellPadding: 3.2 } }]]
  });
  currentY = doc.lastAutoTable.finalY + 24;

  /* ------------------------------ Assinaturas ----------------------------- */
  if (currentY + 30 > pageH - 18) {
    doc.addPage();
    currentY = 34;
  }
  const sigHalf = 70;
  const rightX = pageW - M - sigHalf;

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...ink2);

  doc.line(M, currentY, M + sigHalf, currentY);
  doc.text(company, M + sigHalf / 2, currentY + 4.5, { align: 'center', maxWidth: sigHalf });

  if (quote.signatureDataUrl) {
    const sd = await loadImageSize(quote.signatureDataUrl);
    if (sd) {
      const fit = fitBox(sd.w, sd.h, 44, 15);
      try {
        doc.addImage(quote.signatureDataUrl, 'PNG', rightX + sigHalf / 2 - fit.w / 2, currentY - fit.h - 1, fit.w, fit.h);
      } catch {
        /* assinatura inválida: segue sem imagem */
      }
    }
  }
  doc.line(rightX, currentY, pageW - M, currentY);
  doc.text(quote.clientName || 'Cliente', rightX + sigHalf / 2, currentY + 4.5, {
    align: 'center',
    maxWidth: sigHalf
  });

  if (quote.signatureDataUrl && quote.signerName) {
    doc.setFontSize(7.5);
    doc.setTextColor(...ink3);
    const when = quote.approvedAt ? ` em ${localDateBR(quote.approvedAt)}` : '';
    doc.text(`Assinado digitalmente por ${quote.signerName}${when}`, rightX + sigHalf / 2, currentY + 8.5, {
      align: 'center',
      maxWidth: sigHalf
    });
  }

  /* -------------------------------- Rodapé -------------------------------- */
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...ink3);
    doc.text(`${company} · Orçamento ${quote.number || ''}`.trim(), M, pageH - 8);
    doc.text(`Página ${p} de ${pages}`, pageW - M, pageH - 8, { align: 'right' });
  }

  return doc;
}

export async function downloadQuotePdf(quote, settings) {
  const doc = await buildQuotePdf(quote, settings);
  const num = String(quote.number || '').replace(/[^A-Za-z0-9_-]/g, '_') || 'sem-numero';
  doc.save(`Orcamento_${num}.pdf`);
}
