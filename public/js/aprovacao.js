import { api } from './api.js';
import { formatCents, formatDateBR } from '/shared/calc.js';
import { icon, esc, toast, openModal, formatDateTimeBR } from './ui.js';
import { renderQuotePreview } from './preview.js';
import { downloadQuotePdf } from './pdf.js';

const token = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
const root = document.getElementById('pub-root');
const view = { quote: null, company: null, error: null };

function isPending(q) {
  return q.status !== 'aprovado' && q.status !== 'recusado' && !q.expired;
}

function bannerHtml() {
  const q = view.quote;
  const companyName = view.company.companyName || 'a empresa';
  if (q.status === 'aprovado') {
    return `<div class="pub-banner pub-banner--success">${icon('checkCircle', 20)}<div><b>Orçamento aprovado!</b>Aprovado por ${esc(q.signerName || q.clientName)}${q.approvedAt ? ` em ${formatDateTimeBR(q.approvedAt)}` : ''}. A empresa verá a confirmação no painel. Baixe o PDF com a assinatura abaixo.</div></div>`;
  }
  if (q.status === 'recusado') {
    return `<div class="pub-banner pub-banner--danger">${icon('xCircle', 20)}<div><b>Orçamento recusado</b>${q.rejectedAt ? `Registrado em ${formatDateTimeBR(q.rejectedAt)}.` : ''}${q.rejectionReason ? ` Motivo informado: ${esc(q.rejectionReason)}` : ''}</div></div>`;
  }
  if (q.expired) {
    return `<div class="pub-banner pub-banner--warning">${icon('alert', 20)}<div><b>Orçamento vencido em ${formatDateBR(q.validUntil)}</b>Este orçamento não pode mais ser aprovado por este link. Fale com ${esc(companyName)} para receber uma versão atualizada.</div></div>`;
  }
  return `<div class="pub-banner pub-banner--info">${icon('clock', 20)}<div><b>Aguardando a sua aprovação</b>Revise os detalhes abaixo${q.validUntil ? `, válido até ${formatDateBR(q.validUntil)}` : ''}.</div></div>`;
}

function contactButtonsHtml() {
  const c = view.company;
  const q = view.quote;
  const btns = [];
  const digits = String(c.phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const phone = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
    const msg = encodeURIComponent(`Olá! Estou vendo o orçamento ${q.number}${c.companyName ? ` da ${c.companyName}` : ''} e gostaria de falar sobre ele.`);
    btns.push(`<a class="btn btn--whatsapp btn--lg" href="https://wa.me/${phone}?text=${msg}" target="_blank" rel="noopener">${icon('whatsapp', 17)}Falar no WhatsApp</a>`);
  }
  if (c.email) {
    const subject = encodeURIComponent(`Orçamento ${q.number}`);
    btns.push(`<a class="btn btn--secondary btn--lg" href="mailto:${esc(c.email)}?subject=${subject}">${icon('mail', 17)}Enviar e-mail</a>`);
  }
  return btns.join('');
}

function actionsHtml() {
  const q = view.quote;
  if (isPending(q)) {
    return `
      <button type="button" class="btn btn--accent btn--lg" data-action="approve">${icon('checkCircle', 17)}Aprovar orçamento</button>
      <button type="button" class="btn btn--secondary btn--lg" data-action="reject">${icon('x', 17)}Recusar</button>
      <button type="button" class="btn btn--ghost btn--lg" data-action="pdf">${icon('download', 17)}Baixar PDF</button>`;
  }
  if (q.status === 'aprovado') {
    return `<button type="button" class="btn btn--accent btn--lg" data-action="pdf">${icon('download', 17)}Baixar PDF assinado</button>`;
  }
  if (q.status === 'recusado') {
    return `<button type="button" class="btn btn--secondary btn--lg" data-action="pdf">${icon('download', 17)}Baixar PDF</button>${contactButtonsHtml()}`;
  }
  // vencido
  return `${contactButtonsHtml()}<button type="button" class="btn btn--ghost btn--lg" data-action="pdf">${icon('download', 17)}Baixar PDF</button>`;
}

function render() {
  if (view.error) {
    const notFound = view.error === 'notfound';
    root.innerHTML = `
      <div class="card card-pad" style="text-align:center;max-width:520px;margin:40px auto">
        <div class="empty-icon">${icon(notFound ? 'link' : 'alert', 26)}</div>
        <div class="empty-title">${notFound ? 'Orçamento não encontrado' : 'Não foi possível carregar o orçamento'}</div>
        <p class="empty-text">${notFound ? 'O link pode estar incompleto ou ter sido removido. Peça um novo link para a empresa que enviou o orçamento.' : esc(view.error)}</p>
        <a class="btn btn--secondary" href="/">Conhecer o Faz um Orçamento Aí</a>
      </div>`;
    return;
  }
  const q = view.quote;
  const c = view.company;
  const accent = /^#[0-9a-fA-F]{6}$/.test(c.accentColor || '') ? c.accentColor : '#1d4ed8';
  document.documentElement.style.setProperty('--accent', accent);
  document.title = `Orçamento ${q.number} · ${c.companyName || 'Faz um Orçamento Aí'}`;

  const logo =
    c.logoDataUrl && /^data:image\/(png|jpeg|webp);base64,/.test(c.logoDataUrl)
      ? `<img src="${esc(c.logoDataUrl)}" alt="Logo de ${esc(c.companyName || '')}" style="max-height:40px;max-width:140px;object-fit:contain">`
      : `<span class="brand-mark" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></span>`;

  const statusChip =
    q.status === 'aprovado'
      ? `<span class="badge badge--aprovado">${icon('checkCircle', 13, 2.2)}Aprovado</span>`
      : q.status === 'recusado'
        ? `<span class="badge badge--recusado">${icon('xCircle', 13, 2.2)}Recusado</span>`
        : q.expired
          ? `<span class="badge badge--vencido">${icon('clock', 13, 2.2)}Vencido</span>`
          : `<span class="badge badge--enviado">${icon('clock', 13, 2.2)}Aguardando aprovação</span>`;

  root.innerHTML = `
    <div class="pub-top">
      <div style="display:flex;align-items:center;gap:10px;min-width:0">
        ${logo}
        <div style="font-weight:800;font-size:15px;overflow-wrap:anywhere">${esc(c.companyName || 'Orçamento')}</div>
      </div>
      ${statusChip}
    </div>
    ${bannerHtml()}
    <div class="paper pub-paper" id="pub-paper"></div>
    <div class="pub-actions">${actionsHtml()}</div>
    <p class="pub-foot">Gerado com <a href="/">Faz um Orçamento Aí</a></p>`;

  renderQuotePreview(root.querySelector('#pub-paper'), q, c);
}

async function load() {
  try {
    const res = await api.get(`/api/public/quotes/${encodeURIComponent(token)}`);
    view.quote = res.quote;
    view.company = res.company;
    view.error = null;
  } catch (err) {
    view.error = err.status === 404 ? 'notfound' : err.message || 'Erro inesperado.';
  }
  render();
}

/* ---------------------------- Assinatura (canvas) --------------------------- */

function setupSignaturePad(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111827';
  let drawing = false;
  let hasInk = false;
  let last = null;

  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.width,
      y: ((e.clientY - r.top) / r.height) * canvas.height
    };
  };
  const end = () => {
    drawing = false;
    last = null;
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    drawing = true;
    last = pos(e);
    ctx.beginPath();
    ctx.fillStyle = '#111827';
    ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    hasInk = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing || !last) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = p;
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', end);

  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      hasInk = false;
    },
    hasInk: () => hasInk,
    toDataURL: () => (hasInk ? canvas.toDataURL('image/png') : '')
  };
}

/* -------------------------------- Aprovação -------------------------------- */

function openApproveModal() {
  const q = view.quote;
  const modal = openModal({
    title: 'Aprovar orçamento',
    size: 'lg',
    body: `
      <p class="modal-text">Ao confirmar, você aprova o orçamento <strong>${esc(q.number)}</strong> no valor de <strong>${formatCents(q.total)}</strong>${q.validUntil ? ` (válido até ${formatDateBR(q.validUntil)})` : ''}.</p>
      <div class="field" style="margin-top:14px">
        <label class="label" for="ap-name">Nome de quem está aprovando</label>
        <input id="ap-name" class="input" maxlength="120" value="${esc(q.clientName || '')}" placeholder="Seu nome completo" autocomplete="name">
        <p class="field-error" id="ap-name-err"></p>
      </div>
      <div class="field" style="margin-top:14px">
        <span class="label">Assinatura <span class="opt">(opcional: assine com o dedo ou o mouse)</span></span>
        <div class="sign-pad-wrap">
          <canvas id="ap-sign" width="600" height="170" aria-label="Área de assinatura"></canvas>
          <div class="sign-pad-foot">
            <span>Assine dentro da área acima</span>
            <button type="button" class="link-btn" id="ap-clear">Limpar assinatura</button>
          </div>
        </div>
      </div>
      <p class="field-error" id="ap-err" style="margin-top:10px"></p>
      <div class="modal-foot">
        <button type="button" class="btn btn--secondary" data-cancel>Cancelar</button>
        <button type="button" class="btn btn--accent" data-confirm>${icon('checkCircle', 16)}Confirmar aprovação</button>
      </div>`
  });
  const pad = setupSignaturePad(modal.body.querySelector('#ap-sign'));
  modal.body.querySelector('#ap-clear').addEventListener('click', () => pad.clear());
  modal.body.querySelector('[data-cancel]').addEventListener('click', () => modal.close());

  const confirmBtn = modal.body.querySelector('[data-confirm]');
  confirmBtn.addEventListener('click', async () => {
    const nameEl = modal.body.querySelector('#ap-name');
    const nameErr = modal.body.querySelector('#ap-name-err');
    const generalErr = modal.body.querySelector('#ap-err');
    const signerName = nameEl.value.trim();
    nameErr.textContent = '';
    generalErr.textContent = '';
    if (!signerName) {
      nameErr.textContent = 'Informe o nome de quem está aprovando.';
      nameEl.classList.add('is-invalid');
      nameEl.focus();
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.classList.add('is-busy');
    try {
      const res = await api.post(`/api/public/quotes/${encodeURIComponent(token)}/approve`, {
        signerName,
        signatureDataUrl: pad.toDataURL()
      });
      view.quote = res.quote;
      modal.close();
      render();
      toast('Orçamento aprovado com sucesso!', 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.code === 'QUOTE_EXPIRED' || err.code === 'ALREADY_APPROVED' || err.code === 'ALREADY_REJECTED') {
        modal.close();
        toast(err.message, 'error');
        await load();
      } else {
        generalErr.textContent =
          err.errors?.['signerName'] ||
          err.errors?.['signatureDataUrl'] ||
          Object.values(err.errors || {})[0] ||
          err.message ||
          'Não foi possível aprovar. Tente novamente.';
        confirmBtn.disabled = false;
        confirmBtn.classList.remove('is-busy');
      }
    }
  });
}

function openRejectModal() {
  const q = view.quote;
  const modal = openModal({
    title: 'Recusar orçamento',
    body: `
      <p class="modal-text">Tem certeza que deseja recusar o orçamento <strong>${esc(q.number)}</strong>? Se quiser, conte o motivo para a empresa.</p>
      <div class="field" style="margin-top:14px">
        <label class="label" for="rj-reason">Motivo <span class="opt">(opcional)</span></label>
        <textarea id="rj-reason" class="input textarea" rows="3" maxlength="500" placeholder="Ex: Valor acima do orçamento disponível."></textarea>
        <p class="field-error" id="rj-err"></p>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn--secondary" data-cancel>Voltar</button>
        <button type="button" class="btn btn--danger" data-confirm>Recusar orçamento</button>
      </div>`
  });
  modal.body.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  const confirmBtn = modal.body.querySelector('[data-confirm]');
  confirmBtn.addEventListener('click', async () => {
    const reason = modal.body.querySelector('#rj-reason').value.trim();
    const errEl = modal.body.querySelector('#rj-err');
    errEl.textContent = '';
    confirmBtn.disabled = true;
    confirmBtn.classList.add('is-busy');
    try {
      const res = await api.post(`/api/public/quotes/${encodeURIComponent(token)}/reject`, { reason });
      view.quote = res.quote;
      modal.close();
      render();
      toast('Recusa registrada.', 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.code === 'ALREADY_APPROVED' || err.code === 'ALREADY_REJECTED') {
        modal.close();
        toast(err.message, 'error');
        await load();
      } else {
        errEl.textContent = err.message || 'Não foi possível registrar a recusa. Tente novamente.';
        confirmBtn.disabled = false;
        confirmBtn.classList.remove('is-busy');
      }
    }
  });
}

async function handlePdf() {
  if (!view.quote) return;
  try {
    await downloadQuotePdf(view.quote, view.company);
  } catch (err) {
    console.error(err);
    toast(`Não foi possível gerar o PDF: ${err.message || 'erro inesperado'}`, 'error');
  }
}

root.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'approve') openApproveModal();
  else if (action === 'reject') openRejectModal();
  else if (action === 'pdf') handlePdf();
});

load();
