import { api } from '../api.js';
import {
  UNITS,
  validateQuoteInput,
  computeQuoteTotals,
  lineTotalCents,
  formatCents,
  formatDateBR,
  todayISO,
  addDaysISO,
  generateQuoteNumber,
  isQuoteExpired
} from '/shared/calc.js';
import {
  icon,
  esc,
  statusBadge,
  statusLabel,
  toast,
  confirmDialog,
  openModal,
  moneyInput,
  debounce,
  copyText,
  formatDateTimeBR
} from '../ui.js';
import { renderQuotePreview } from '../preview.js';
import { downloadQuotePdf } from '../pdf.js';

const DRAFT_KEY = 'faz-um-orcamento:draft:new';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATUS_OPTIONS = [
  ['rascunho', 'Rascunho'],
  ['enviado', 'Enviado'],
  ['aprovado', 'Aprovado'],
  ['recusado', 'Recusado']
];

function parseQty(value) {
  const s = String(value ?? '').trim().replace(',', '.');
  if (!s) return 1;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function newQuoteTemplate(settings) {
  const today = todayISO();
  return {
    id: null,
    number: '',
    version: 1,
    date: today,
    validUntil: addDaysISO(today, settings.defaultValidityDays || 7),
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    clientDoc: '',
    clientAddress: '',
    items: [{ description: '', unit: 'un', quantity: 1, unitPrice: 0 }],
    addition: 0,
    discount: 0,
    paymentMethod: '',
    notes: '',
    status: 'rascunho',
    publicToken: '',
    signatureDataUrl: '',
    signerName: '',
    approvedAt: null
  };
}

function quoteToRaw(q) {
  return {
    number: q.number || '',
    date: q.date,
    validUntil: q.validUntil || '',
    clientName: q.clientName || '',
    clientPhone: q.clientPhone || '',
    clientEmail: q.clientEmail || '',
    clientDoc: q.clientDoc || '',
    clientAddress: q.clientAddress || '',
    items: (q.items || []).map((it) => ({
      description: it.description,
      unit: it.unit || 'un',
      quantity: it.quantity,
      unitPrice: it.unitPrice
    })),
    addition: q.addition || 0,
    discount: q.discount || 0,
    paymentMethod: q.paymentMethod || '',
    notes: q.notes || '',
    status: q.status || 'rascunho'
  };
}

function buildPreviewQuote(raw, { fallbackNumber = '', version = 1, signatureDataUrl = '', signerName = '', approvedAt = null } = {}) {
  const safeItems = (raw.items || []).map((it) => ({
    description: it.description,
    unit: it.unit || 'un',
    quantity: Number.isFinite(it.quantity) ? Math.max(0, it.quantity) : 0,
    unitPrice: Math.max(0, Math.round(it.unitPrice || 0))
  }));
  const totals = computeQuoteTotals(safeItems, raw.addition, raw.discount);
  return {
    number: raw.number || fallbackNumber || '',
    date: raw.date,
    validUntil: raw.validUntil,
    clientName: raw.clientName,
    clientPhone: raw.clientPhone,
    clientEmail: raw.clientEmail,
    clientDoc: raw.clientDoc,
    clientAddress: raw.clientAddress,
    items: totals.items,
    subtotal: totals.subtotal,
    addition: totals.addition,
    discount: totals.discount,
    total: totals.total,
    paymentMethod: raw.paymentMethod,
    notes: raw.notes,
    version,
    signatureDataUrl,
    signerName,
    approvedAt
  };
}

function itemRowHtml(item, key) {
  const unitOptions = UNITS.map(
    (u) => `<option value="${esc(u)}" ${item.unit === u ? 'selected' : ''}>${esc(u)}</option>`
  ).join('');
  const qty = item.quantity != null ? String(item.quantity).replace('.', ',') : '1';
  return `<div class="item-row" data-key="${key}">
    <input class="input item-desc" list="catalog-list" placeholder="Descrição do serviço ou produto" aria-label="Descrição do item" maxlength="600" value="${esc(item.description || '')}" autocomplete="off">
    <select class="input item-unit" aria-label="Unidade">${unitOptions}</select>
    <input class="input item-qty" type="text" inputmode="decimal" placeholder="Qtd." aria-label="Quantidade" value="${esc(qty)}" autocomplete="off">
    <input class="input item-price" placeholder="R$ 0,00" aria-label="Valor unitário" value="">
    <div class="item-total">R$ 0,00</div>
    <button type="button" class="icon-btn icon-btn--danger item-remove" aria-label="Remover item" title="Remover item">${icon('trash', 16)}</button>
  </div>`;
}

function buildWhatsAppMessage(q, settings, link) {
  const first = String(q.clientName || '').trim().split(/\s+/)[0];
  const lines = [];
  lines.push(`Olá${first ? `, ${first}` : ''}!`);
  lines.push(`Segue o orçamento ${q.number}${settings.companyName ? ` da ${settings.companyName}` : ''}.`);
  lines.push(`*Total: ${formatCents(q.total)}*`);
  if (q.validUntil) lines.push(`Validade: ${formatDateBR(q.validUntil)}`);
  if (q.items && q.items.length) lines.push(`Itens: ${q.items.length}`);
  if (link) {
    lines.push('');
    lines.push(`Veja os detalhes e aprove online: ${link}`);
  }
  return lines.join('\n');
}

export async function render(container, ctx) {
  const root = document.createElement('div');
  container.replaceChildren(root);
  const settings = ctx.state.settings || {};
  const settingsFallbackNumber = () =>
    generateQuoteNumber(settings.quotePrefix || '', settings.nextNumber || 1);

  const rawId = ctx.route && ctx.route.id;
  const isNewRoute = !rawId;
  const quoteId = rawId ? Number(rawId) : null;
  if (rawId && !(Number.isInteger(quoteId) && quoteId > 0)) {
    ctx.navigate('#/orcamentos');
    return undefined;
  }

  root.innerHTML = `<div class="card card-pad"><div class="chart-empty">Carregando orçamento…</div></div>`;

  let quote;
  let isNew = isNewRoute;
  let restoredDraft = false;

  try {
    if (isNew) {
      quote = newQuoteTemplate(settings);
      try {
        const saved = localStorage.getItem(DRAFT_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
            quote = { ...newQuoteTemplate(settings), ...parsed };
            quote.items = parsed.items.map((it) => ({
              description: String(it.description || ''),
              unit: UNITS.includes(it.unit) ? it.unit : 'un',
              quantity: Number.isFinite(Number(it.quantity)) ? Number(it.quantity) : 1,
              unitPrice: Math.max(0, Math.round(Number(it.unitPrice) || 0))
            }));
            restoredDraft = true;
          }
        }
      } catch {
        /* rascunho local inválido: ignora */
      }
    } else {
      const res = await api.get(`/api/quotes/${quoteId}`);
      quote = res.quote;
    }
  } catch (err) {
    if (err.status === 404) {
      toast('Orçamento não encontrado.', 'error');
      ctx.navigate('#/orcamentos');
      return undefined;
    }
    root.innerHTML = `<div class="card card-pad"><div class="alert alert--danger">${icon('alert', 18)}<div>Não foi possível carregar o orçamento: ${esc(err.message)}</div></div></div>`;
    return undefined;
  }

  /* ----------------------------- Estrutura HTML ----------------------------- */

  const autoNumberPlaceholder = `Automático (${settingsFallbackNumber()})`;
  const titleText = isNew ? 'Novo orçamento' : `Orçamento ${quote.number}`;

  root.innerHTML = `
    <div class="editor-head">
      <a href="#/orcamentos" class="back-link" data-link>${icon('chevronLeft', 15)}Orçamentos</a>
      <div class="editor-title-row">
        <div class="editor-title-left">
          <h1 class="page-title" id="ed-title">${esc(titleText)}</h1>
          <div class="editor-meta" id="ed-meta"></div>
        </div>
        <div class="editor-actions">
          <button type="button" class="btn btn--ghost preview-toggle" id="btn-toggle-preview" title="Pré-visualizar">${icon('eye', 16)}Prévia</button>
          <button type="button" class="btn btn--ghost ${isNew ? 'hidden' : ''}" id="btn-versions" title="Histórico de versões">${icon('history', 16)}<span class="btn-label-hide-sm">Versões</span></button>
          <button type="button" class="btn btn--ghost ${isNew ? 'hidden' : ''}" id="btn-link" title="Copiar link de aprovação">${icon('link', 16)}<span class="btn-label-hide-sm">Link</span></button>
          <button type="button" class="btn btn--whatsapp" id="btn-whatsapp" title="Compartilhar por WhatsApp">${icon('whatsapp', 16)}<span class="btn-label-hide-sm">WhatsApp</span></button>
          <button type="button" class="btn btn--secondary" id="btn-email" title="Enviar por e-mail">${icon('mail', 16)}<span class="btn-label-hide-sm">E-mail</span></button>
          <button type="button" class="btn btn--secondary" id="btn-pdf" title="Baixar PDF">${icon('download', 16)}PDF</button>
          <button type="button" class="btn btn--primary" id="btn-save" title="Salvar (Ctrl+S)">${icon('check', 16)}Salvar</button>
        </div>
      </div>
    </div>

    <div class="editor-grid" id="editor-grid">
      <form class="editor-form" id="quote-form" novalidate autocomplete="off">
        ${
          restoredDraft
            ? `<div class="alert alert--info" id="draft-alert">${icon('info', 17)}<div style="flex:1">Rascunho não salvo restaurado deste navegador.</div><button type="button" class="link-btn" id="discard-draft">Descartar</button></div>`
            : ''
        }

        <section class="card card-pad">
          <h2 class="form-section-title">${icon('file', 17)}Dados do orçamento</h2>
          <div class="grid-3">
            <div class="field">
              <label class="label" for="f-number">Número <span class="opt">(opcional)</span></label>
              <input id="f-number" class="input" type="text" maxlength="40" placeholder="${esc(autoNumberPlaceholder)}" value="${esc(quote.number || '')}">
              <p class="field-error" data-error-for="number"></p>
            </div>
            <div class="field">
              <label class="label" for="f-date">Data</label>
              <input id="f-date" class="input" type="date" value="${esc(quote.date || todayISO())}">
              <p class="field-error" data-error-for="date"></p>
            </div>
            <div class="field">
              <label class="label" for="f-valid">Validade</label>
              <input id="f-valid" class="input" type="date" value="${esc(quote.validUntil || '')}">
              <p class="field-error" data-error-for="validUntil"></p>
            </div>
          </div>
          <div class="field" style="margin-top:14px;max-width:240px">
            <label class="label" for="f-status">Status</label>
            <select id="f-status" class="input">
              ${STATUS_OPTIONS.map(
                ([val, label]) => `<option value="${val}" ${quote.status === val ? 'selected' : ''}>${label}</option>`
              ).join('')}
            </select>
            <p class="hint">${isNew ? 'O status é salvo junto com o orçamento.' : 'Alterar o status de um orçamento salvo atualiza na hora.'}</p>
          </div>
        </section>

        <section class="card card-pad">
          <h2 class="form-section-title">${icon('user', 17)}Dados do cliente</h2>
          <div class="form-grid">
            <div class="grid-2">
              <div class="field">
                <label class="label" for="f-clientName">Nome / Razão social</label>
                <input id="f-clientName" class="input" list="clients-list" maxlength="200" placeholder="Ex: Maria de Fátima Sousa" value="${esc(quote.clientName || '')}">
                <p class="field-error" data-error-for="clientName"></p>
              </div>
              <div class="field">
                <label class="label" for="f-clientPhone">Telefone / WhatsApp</label>
                <input id="f-clientPhone" class="input" type="tel" maxlength="40" placeholder="(11) 99999-9999" value="${esc(quote.clientPhone || '')}">
                <p class="field-error" data-error-for="clientPhone"></p>
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label class="label" for="f-clientEmail">E-mail</label>
                <input id="f-clientEmail" class="input" type="email" maxlength="200" placeholder="cliente@email.com" value="${esc(quote.clientEmail || '')}">
                <p class="field-error" data-error-for="clientEmail"></p>
              </div>
              <div class="field">
                <label class="label" for="f-clientDoc">CPF / CNPJ</label>
                <input id="f-clientDoc" class="input" maxlength="40" placeholder="000.000.000-00" value="${esc(quote.clientDoc || '')}">
                <p class="field-error" data-error-for="clientDoc"></p>
              </div>
            </div>
            <div class="field">
              <label class="label" for="f-clientAddress">Endereço</label>
              <input id="f-clientAddress" class="input" maxlength="300" placeholder="Rua, número, bairro, cidade" value="${esc(quote.clientAddress || '')}">
              <p class="field-error" data-error-for="clientAddress"></p>
            </div>
          </div>
          <datalist id="clients-list"></datalist>
        </section>

        <section class="card card-pad">
          <h2 class="form-section-title">${icon('list', 17)}Itens do orçamento</h2>
          <div class="items-head">
            <span>Descrição do serviço</span><span>Un.</span><span>Qtd.</span><span class="num">Valor unit.</span><span class="num">Total</span><span></span>
          </div>
          <div class="items-list" id="items-list"></div>
          <p class="field-error" data-error-for="items" style="margin-top:8px"></p>
          <div class="items-foot">
            <button type="button" class="btn-dashed" id="btn-add-item">${icon('plus', 15)}Adicionar item</button>
            <span class="hint">Digite a descrição para ver sugestões do seu catálogo.</span>
          </div>
          <datalist id="catalog-list"></datalist>
        </section>

        <section class="card card-pad">
          <h2 class="form-section-title">${icon('wallet', 17)}Valores</h2>
          <div class="totals-grid">
            <div class="total-box">
              <span class="label">Subtotal</span>
              <div class="total-sub-value" id="sum-subtotal">R$ 0,00</div>
            </div>
            <div class="field">
              <label class="label" for="f-addition">Acréscimo</label>
              <input id="f-addition" class="input" placeholder="R$ 0,00">
              <p class="field-error" data-error-for="addition"></p>
            </div>
            <div class="field">
              <label class="label" for="f-discount">Desconto</label>
              <input id="f-discount" class="input" placeholder="R$ 0,00">
              <p class="field-error" data-error-for="discount"></p>
            </div>
            <div class="total-box total-box--grand">
              <span class="label">Total geral</span>
              <div class="total-grand-value" id="sum-total">R$ 0,00</div>
            </div>
          </div>
        </section>

        <section class="card card-pad">
          <h2 class="form-section-title">${icon('mail', 17)}Pagamento e observações</h2>
          <div class="form-grid">
            <div class="field">
              <label class="label" for="f-payment">Forma de pagamento</label>
              <input id="f-payment" class="input" list="payment-list" maxlength="120" placeholder="Ex: Pix, Boleto, Cartão em até 3x" value="${esc(quote.paymentMethod || '')}">
              <datalist id="payment-list">
                <option value="Pix à vista"></option>
                <option value="Pix ou dinheiro"></option>
                <option value="Boleto 30/60 dias"></option>
                <option value="Cartão de crédito em até 3x"></option>
                <option value="Cartão de crédito em até 6x"></option>
                <option value="50% na aprovação + 50% na entrega"></option>
                <option value="Transferência bancária"></option>
              </datalist>
              <p class="field-error" data-error-for="paymentMethod"></p>
            </div>
            <div class="field">
              <label class="label" for="f-notes">Observações</label>
              <textarea id="f-notes" class="input textarea" rows="3" maxlength="2000" placeholder="Prazo de entrega, condições, garantia...">${esc(quote.notes || '')}</textarea>
              <p class="field-error" data-error-for="notes"></p>
            </div>
          </div>
        </section>
      </form>

      <aside class="editor-preview">
        <div class="preview-head"><span class="preview-head-title">Pré-visualização</span></div>
        <div class="paper" id="paper"></div>
      </aside>
    </div>`;

  /* ------------------------------- Referências ------------------------------ */

  const $ = (id) => root.querySelector(`#${id}`);
  const form = $('quote-form');
  const itemsListEl = $('items-list');
  const catalogListEl = $('catalog-list');
  const clientsListEl = $('clients-list');
  const paperEl = $('paper');
  const metaEl = $('ed-meta');
  const editorGrid = $('editor-grid');
  const previewEl = root.querySelector('.editor-preview');
  const titleEl = $('ed-title');
  const saveBtn = $('btn-save');
  const pdfBtn = $('btn-pdf');

  const fields = {
    number: $('f-number'),
    date: $('f-date'),
    validUntil: $('f-valid'),
    status: $('f-status'),
    clientName: $('f-clientName'),
    clientPhone: $('f-clientPhone'),
    clientEmail: $('f-clientEmail'),
    clientDoc: $('f-clientDoc'),
    clientAddress: $('f-clientAddress'),
    paymentMethod: $('f-payment'),
    notes: $('f-notes')
  };
  const additionEl = $('f-addition');
  const discountEl = $('f-discount');
  const additionMoney = moneyInput(additionEl, quote.addition || 0);
  const discountMoney = moneyInput(discountEl, quote.discount || 0);
  const submitBtn = root.querySelector('.editor-actions .btn--primary');

  let dirty = false;
  let saving = false;
  let disposed = false;
  let catalogItems = [];
  let clientsCache = [];
  let keySeq = 0;
  const rows = new Map();

  /* --------------------------------- Itens -------------------------------- */

  function addRow(item = {}, opts = {}) {
    const key = `r${++keySeq}`;
    const holder = document.createElement('div');
    holder.innerHTML = itemRowHtml(item, key);
    const rowEl = holder.firstElementChild;
    itemsListEl.appendChild(rowEl);
    const price = moneyInput(rowEl.querySelector('.item-price'), item.unitPrice || 0);
    rows.set(key, { key, el: rowEl, price });
    if (opts.focus) rowEl.querySelector('.item-desc').focus();
    return key;
  }

  const initialItems = Array.isArray(quote.items) && quote.items.length ? quote.items : [{}];
  initialItems.forEach((item) => addRow(item));

  function collectItems({ skipEmpty = true } = {}) {
    const out = [];
    for (const row of rows.values()) {
      const description = row.el.querySelector('.item-desc').value.trim();
      const unitPrice = row.price.get();
      const quantity = parseQty(row.el.querySelector('.item-qty').value);
      if (skipEmpty && !description && unitPrice === 0) continue;
      out.push({ row, description, unit: row.el.querySelector('.item-unit').value, quantity, unitPrice });
    }
    return out;
  }

  /* --------------------------------- Form --------------------------------- */

  function collectRaw() {
    const items = collectItems().map(({ description, unit, quantity, unitPrice }) => ({
      description,
      unit,
      quantity,
      unitPrice
    }));
    return {
      number: fields.number.value.trim(),
      date: fields.date.value,
      validUntil: fields.validUntil.value,
      clientName: fields.clientName.value.trim(),
      clientPhone: fields.clientPhone.value.trim(),
      clientEmail: fields.clientEmail.value.trim(),
      clientDoc: fields.clientDoc.value.trim(),
      clientAddress: fields.clientAddress.value.trim(),
      items,
      addition: additionMoney.get(),
      discount: discountMoney.get(),
      paymentMethod: fields.paymentMethod.value.trim(),
      notes: fields.notes.value.trim(),
      status: fields.status.value
    };
  }

  function previewMeta() {
    return {
      fallbackNumber: settingsFallbackNumber(),
      version: quote.version || 1,
      signatureDataUrl: quote.signatureDataUrl || '',
      signerName: quote.signerName || '',
      approvedAt: quote.approvedAt || null
    };
  }

  function updateMeta() {
    const st = fields.status.value;
    const expired = isQuoteExpired(fields.validUntil.value, st);
    let html = statusBadge(st, { expired });
    if (!isNew && quote.version > 1) {
      html += ` <span class="badge badge--version" title="Versão atual">v${quote.version}</span>`;
    }
    html += ` <span class="badge ${dirty ? '' : 'hidden'}" id="dirty-flag">${icon('edit', 12, 2)}Alterações não salvas</span>`;
    metaEl.innerHTML = html;
  }

  function recalc() {
    for (const row of rows.values()) {
      const qty = parseQty(row.el.querySelector('.item-qty').value);
      const price = row.price.get();
      const total = Number.isFinite(qty) && qty >= 0 ? lineTotalCents(qty, price) : 0;
      row.el.querySelector('.item-total').textContent = formatCents(total);
    }
    const items = collectItems({ skipEmpty: false }).map((it) => ({
      quantity: Number.isFinite(it.quantity) ? Math.max(0, it.quantity) : 0,
      unitPrice: it.unitPrice
    }));
    const totals = computeQuoteTotals(items, additionMoney.get(), discountMoney.get());
    $('sum-subtotal').textContent = formatCents(totals.subtotal);
    const grand = $('sum-total');
    grand.textContent = formatCents(totals.total);
    grand.style.color = totals.total < 0 ? '#fca5a5' : '';
    updateMeta();
  }

  function updatePreview() {
    const raw = collectRaw();
    const s = ctx.state.settings || {};
    const meta = previewMeta();
    const pq = buildPreviewQuote(raw, { ...meta, fallbackNumber: raw.number || meta.fallbackNumber });
    renderQuotePreview(paperEl, pq, s);
  }

  const schedulePreview = debounce(() => {
    if (!disposed) updatePreview();
  }, 120);

  const scheduleDraft = debounce(() => {
    if (disposed) return;
    if (isNew && dirty) {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(collectRaw()));
      } catch {
        /* armazenamento indisponível ou cheio */
      }
    }
  }, 400);

  function markDirty() {
    if (!dirty) {
      dirty = true;
      updateMeta();
    }
    scheduleDraft();
  }

  /* ------------------------------ Erros de form ---------------------------- */

  function clearErrors() {
    root.querySelectorAll('.field-error').forEach((el) => {
      el.textContent = '';
    });
    root.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
  }

  function showErrors(errors) {
    clearErrors();
    let firstEl = null;
    const nonEmptyRows = collectItems().map((it) => it.row);
    for (const [key, msg] of Object.entries(errors || {})) {
      const errEl = root.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
      if (errEl) errEl.textContent = msg;
      const itemMatch = /^items\.(\d+)\.(\w+)$/.exec(key);
      if (itemMatch) {
        const row = nonEmptyRows[Number(itemMatch[1])];
        if (row) {
          const cls = { description: '.item-desc', quantity: '.item-qty', unitPrice: '.item-price' }[itemMatch[2]];
          const input = cls && row.el.querySelector(cls);
          if (input) {
            input.classList.add('is-invalid');
            if (!firstEl) firstEl = input;
          }
        }
        continue;
      }
      const map = {
        number: fields.number,
        date: fields.date,
        validUntil: fields.validUntil,
        clientName: fields.clientName,
        clientPhone: fields.clientPhone,
        clientEmail: fields.clientEmail,
        clientDoc: fields.clientDoc,
        clientAddress: fields.clientAddress,
        paymentMethod: fields.paymentMethod,
        notes: fields.notes,
        addition: additionEl,
        discount: discountEl
      };
      const input = map[key];
      if (input) {
        input.classList.add('is-invalid');
        if (!firstEl) firstEl = input;
      }
    }
    if (firstEl) firstEl.focus();
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
  }

  /* --------------------------------- Salvar -------------------------------- */

  async function save({ silentValidation = false } = {}) {
    if (saving) return null;
    const raw = collectRaw();
    const targetStatus = raw.status;
    const v = validateQuoteInput(raw, { forSend: targetStatus !== 'rascunho' });
    if (!v.ok) {
      showErrors(v.errors);
      if (!silentValidation) toast(Object.values(v.errors)[0] || 'Verifique os campos destacados.', 'error');
      return null;
    }
    clearErrors();
    saving = true;
    setBusy(saveBtn, true);

    const { status: _status, ...content } = raw;
    try {
      let saved;
      if (isNew) {
        const res = await api.post('/api/quotes', {
          ...content,
          status: targetStatus === 'enviado' ? 'enviado' : 'rascunho'
        });
        saved = res.quote;
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* ignore */
        }
        if (targetStatus !== saved.status) {
          try {
            const patched = await api.patch(`/api/quotes/${saved.id}/status`, { status: targetStatus });
            saved = patched.quote;
          } catch (err) {
            toast(err.message || 'Não foi possível alterar o status.', 'error');
          }
        }
        quote = saved;
        isNew = false;
        dirty = false;
        toast('Orçamento salvo.', 'success');
        history.replaceState(null, '', `#/orcamento/${saved.id}`);
        ctx.render();
        return saved;
      }

      const res = await api.put(`/api/quotes/${quote.id}`, content);
      saved = res.quote;
      if (targetStatus !== saved.status) {
        try {
          const patched = await api.patch(`/api/quotes/${saved.id}/status`, { status: targetStatus });
          saved = patched.quote;
        } catch (err) {
          toast(err.message || 'Não foi possível alterar o status.', 'error');
        }
      }
      quote = saved;
      dirty = false;
      fields.number.value = saved.number;
      if (fields.status.value !== saved.status) fields.status.value = saved.status;
      titleEl.textContent = `Orçamento ${saved.number}`;
      updateMeta();
      updatePreview();
      toast('Orçamento salvo.', 'success');
      return saved;
    } catch (err) {
      if (err.status === 422 && err.errors) {
        showErrors(err.errors);
        toast(err.message || 'Verifique os campos destacados.', 'error');
      } else if (err.status !== 401) {
        toast(err.message || 'Não foi possível salvar o orçamento.', 'error');
      }
      return null;
    } finally {
      saving = false;
      setBusy(saveBtn, false);
      if (submitBtn) setBusy(submitBtn, false);
    }
  }

  /* ------------------------------ Ações: status ---------------------------- */

  fields.status.addEventListener('change', async () => {
    if (disposed) return;
    if (isNew) {
      markDirty();
      recalc();
      schedulePreview();
      return;
    }
    const newStatus = fields.status.value;
    try {
      const res = await api.patch(`/api/quotes/${quote.id}/status`, { status: newStatus });
      quote = res.quote;
      fields.status.value = quote.status;
      updateMeta();
      updatePreview();
      toast(`Status atualizado: ${statusLabel(quote.status)}.`, 'success');
    } catch (err) {
      fields.status.value = quote.status;
      if (err.errors) {
        showErrors(err.errors);
        toast(Object.values(err.errors)[0] || err.message, 'error');
      } else if (err.status !== 401) {
        toast(err.message || 'Não foi possível alterar o status.', 'error');
      }
      updateMeta();
    }
  });

  /* ------------------------------ Eventos do form -------------------------- */

  function onFormEdit(e) {
    if (e.target === fields.status) return;
    markDirty();
    recalc();
    schedulePreview();
  }
  form.addEventListener('input', onFormEdit);
  form.addEventListener('change', onFormEdit);

  itemsListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.item-remove');
    if (!btn) return;
    const rowEl = btn.closest('.item-row');
    const key = rowEl.dataset.key;
    rows.delete(key);
    rowEl.remove();
    markDirty();
    recalc();
    schedulePreview();
  });

  itemsListEl.addEventListener('change', (e) => {
    const descEl = e.target.closest('.item-desc');
    if (!descEl) return;
    const name = descEl.value.trim().toLowerCase();
    if (!name) return;
    const match = catalogItems.find((it) => it.name.trim().toLowerCase() === name);
    if (!match) return;
    const rowEl = descEl.closest('.item-row');
    const row = rows.get(rowEl.dataset.key);
    if (!row) return;
    rowEl.querySelector('.item-unit').value = match.unit;
    row.price.set(match.price);
    recalc();
    schedulePreview();
    markDirty();
  });

  $('btn-add-item').addEventListener('click', () => {
    addRow({ description: '', unit: 'un', quantity: 1, unitPrice: 0 }, { focus: true });
    markDirty();
    recalc();
    schedulePreview();
  });

  const discardBtn = root.querySelector('#discard-draft');
  if (discardBtn) {
    discardBtn.addEventListener('click', () => {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      dirty = false;
      ctx.render();
    });
  }

  /* ------------------------------ Datalists -------------------------------- */

  function fillCatalog(items) {
    catalogItems = items || [];
    catalogListEl.innerHTML = catalogItems
      .map(
        (it) =>
          `<option value="${esc(it.name)}">${esc(it.unit)} · ${esc(formatCents(it.price))}</option>`
      )
      .join('');
  }

  ctx
    .loadCatalog()
    .then((items) => {
      if (!disposed) fillCatalog(items);
    })
    .catch(() => {});

  api
    .get('/api/clients')
    .then((res) => {
      if (disposed) return;
      clientsCache = res.clients || [];
      clientsListEl.innerHTML = clientsCache
        .map((c) => `<option value="${esc(c.name)}"></option>`)
        .join('');
    })
    .catch(() => {});

  fields.clientName.addEventListener('change', () => {
    const name = fields.clientName.value.trim().toLowerCase();
    const found = clientsCache.find((c) => c.name.trim().toLowerCase() === name);
    if (!found) return;
    fields.clientPhone.value = found.phone || '';
    fields.clientEmail.value = found.email || '';
    fields.clientDoc.value = found.doc || '';
    fields.clientAddress.value = found.address || '';
    markDirty();
    recalc();
    schedulePreview();
  });

  /* ------------------------------ Pré-visualização ------------------------- */

  $('btn-toggle-preview').addEventListener('click', () => {
    const open = editorGrid.classList.toggle('preview-open');
    if (open) {
      updatePreview();
      previewEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  /* --------------------------------- PDF ----------------------------------- */

  async function handlePdf() {
    setBusy(pdfBtn, true);
    try {
      const raw = collectRaw();
      const s = ctx.state.settings || {};
      const meta = previewMeta();
      const pdfQuote = buildPreviewQuote(raw, { ...meta, fallbackNumber: raw.number || meta.fallbackNumber });
      await downloadQuotePdf(pdfQuote, s);
      toast('PDF gerado com sucesso.', 'success');
    } catch (err) {
      console.error(err);
      toast(`Não foi possível gerar o PDF: ${err.message || 'erro inesperado'}`, 'error');
    } finally {
      setBusy(pdfBtn, false);
    }
  }
  pdfBtn.addEventListener('click', handlePdf);

  /* ------------------------------- WhatsApp -------------------------------- */

  async function handleWhatsApp() {
    const pre = window.open('', '_blank');
    try {
      let q = quote;
      const needSave = isNew || dirty;
      if (needSave) {
        q = await save({ silentValidation: false });
        if (!q) {
          if (pre) pre.close();
          return;
        }
      }
      const rawForMsg = needSave ? quoteToRaw(q) : collectRaw();
      const s = ctx.state.settings || {};
      const msgQuote = buildPreviewQuote(rawForMsg, {
        fallbackNumber: q.number,
        version: q.version,
        signatureDataUrl: q.signatureDataUrl,
        signerName: q.signerName,
        approvedAt: q.approvedAt
      });
      const link = q.publicToken ? `${location.origin}/aprovacao/${q.publicToken}` : '';
      const msg = buildWhatsAppMessage(msgQuote, s, link);
      const digits = String(rawForMsg.clientPhone || '').replace(/\D/g, '');
      let phone = '';
      if (digits.length >= 10) {
        phone = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
      }
      const url = phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      if (pre) pre.location.href = url;
      else window.open(url, '_blank', 'noopener');
    } catch (err) {
      if (pre) pre.close();
      toast(err.message || 'Não foi possível abrir o WhatsApp.', 'error');
    }
  }

  /* --------------------------------- Link ---------------------------------- */

  async function copyPublicLink() {
    let q = quote;
    if (isNew || dirty) {
      q = await save({ silentValidation: false });
      if (!q) return;
    }
    const url = `${location.origin}/aprovacao/${q.publicToken}`;
    const ok = await copyText(url);
    if (ok) toast('Link de aprovação copiado!', 'success');
    else toast(`Copie o link: ${url}`, 'info', 8000);
  }

  /* --------------------------------- E-mail -------------------------------- */

  function openNotConfiguredModal(link) {
    const modal = openModal({
      title: 'Envio de e-mail não configurado',
      body: `
        <div class="alert alert--info">${icon('info', 18)}<div>Este servidor ainda não tem SMTP configurado. Defina <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code> e <code>SMTP_PASS</code> no arquivo <code>.env</code> para enviar por e-mail.</div></div>
        <p class="modal-text" style="margin-top:12px">Enquanto isso, compartilhe o link de aprovação:</p>
        <input class="input" readonly value="${esc(link)}" style="margin-top:8px" aria-label="Link de aprovação">
        <div class="modal-foot">
          <button type="button" class="btn btn--primary" data-ok>Entendi</button>
          <button type="button" class="btn btn--secondary" data-copy>${icon('copy', 15)}Copiar link</button>
        </div>`
    });
    modal.body.querySelector('[data-ok]').addEventListener('click', () => modal.close());
    modal.body.querySelector('[data-copy]').addEventListener('click', async () => {
      const ok = await copyText(link);
      toast(ok ? 'Link copiado!' : 'Não foi possível copiar o link.', ok ? 'success' : 'error');
    });
  }

  function openEmailModal(q) {
    const modal = openModal({
      title: 'Enviar orçamento por e-mail',
      body: `
        <p class="modal-text">O cliente receberá um resumo do orçamento <strong>${esc(q.number)}</strong> com o link para visualizar, baixar o PDF e aprovar online.</p>
        <div class="field" style="margin-top:14px">
          <label class="label" for="m-email">E-mail de destino</label>
          <input id="m-email" class="input" type="email" value="${esc(q.clientEmail || '')}" placeholder="cliente@email.com" maxlength="200">
          <p class="field-error" id="m-email-err"></p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn--secondary" data-cancel>Cancelar</button>
          <button type="button" class="btn btn--primary" data-send>${icon('send', 15)}Enviar e-mail</button>
        </div>`
    });
    const input = modal.body.querySelector('#m-email');
    const errEl = modal.body.querySelector('#m-email-err');
    const sendBtn = modal.body.querySelector('[data-send]');
    modal.body.querySelector('[data-cancel]').addEventListener('click', () => modal.close());

    async function doSend() {
      const to = input.value.trim();
      if (!EMAIL_RE.test(to)) {
        errEl.textContent = 'Informe um e-mail válido.';
        input.classList.add('is-invalid');
        input.focus();
        return;
      }
      errEl.textContent = '';
      input.classList.remove('is-invalid');
      setBusy(sendBtn, true);
      try {
        const res = await api.post(`/api/quotes/${q.id}/send`, { to });
        modal.close();
        toast(`Orçamento enviado para ${res.to}.`, 'success');
        if (res.quote) {
          quote = res.quote;
          if (root.isConnected) {
            fields.status.value = quote.status;
            updateMeta();
            updatePreview();
          }
        }
      } catch (err) {
        if (err.code === 'EMAIL_NOT_CONFIGURED') {
          modal.close();
          openNotConfiguredModal(err.data?.link || `${location.origin}/aprovacao/${q.publicToken}`);
        } else if (err.errors && err.errors.to) {
          errEl.textContent = err.errors.to;
          input.classList.add('is-invalid');
        } else if (err.status !== 401) {
          toast(err.message || 'Não foi possível enviar o e-mail.', 'error');
          setBusy(sendBtn, false);
        }
      }
    }
    sendBtn.addEventListener('click', doSend);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSend();
      }
    });
  }

  async function handleEmail() {
    let q = quote;
    if (isNew || dirty) {
      q = await save({ silentValidation: false });
      if (!q) return;
    }
    openEmailModal(q);
  }

  /* -------------------------------- Versões -------------------------------- */

  async function openVersionsModal() {
    if (isNew) {
      toast('Salve o orçamento primeiro.', 'info');
      return;
    }
    let versions;
    try {
      versions = (await api.get(`/api/quotes/${quote.id}/versions`)).versions;
    } catch (err) {
      toast(err.message || 'Não foi possível carregar as versões.', 'error');
      return;
    }
    const listHtml =
      versions
        .map(
          (v) => `<div class="version-item ${v.version === quote.version ? 'is-current' : ''}">
            <div class="version-main">
              <div class="version-note">v${v.version}${v.version === quote.version ? ' · atual' : ''} · ${esc(v.note || '-')}</div>
              <div class="version-meta">${formatDateTimeBR(v.createdAt)} · ${formatCents(v.total)} · ${esc(statusLabel(v.status))}</div>
            </div>
            ${
              v.version === quote.version
                ? ''
                : `<button type="button" class="btn btn--secondary btn--sm" data-restore="${v.version}">${icon('history', 14)}Restaurar</button>`
            }
          </div>`
        )
        .join('') || '<p class="modal-text">Nenhuma versão registrada.</p>';

    const modal = openModal({
      title: `Histórico de versões · ${quote.number}`,
      size: 'lg',
      body: `
        <p class="modal-text" style="margin-bottom:12px">O orçamento ganha uma nova versão sempre que o conteúdo muda depois de enviado. Restaurar uma versão cria uma nova versão com o conteúdo escolhido.</p>
        <div class="version-list">${listHtml}</div>`
    });
    modal.body.querySelectorAll('[data-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ver = Number(btn.dataset.restore);
        modal.close();
        const ok = await confirmDialog({
          title: `Restaurar versão v${ver}`,
          message: `Restaurar o conteúdo da v${ver}? O conteúdo atual continua guardado no histórico.`,
          confirmLabel: 'Restaurar'
        });
        if (!ok) return;
        try {
          const res = await api.post(`/api/quotes/${quote.id}/versions/${ver}/restore`, {});
          toast(`Versão restaurada (agora v${res.quote.version}).`, 'success');
          ctx.render();
        } catch (err) {
          toast(err.message || 'Não foi possível restaurar a versão.', 'error');
        }
      });
    });
  }

  /* ------------------------------ Botões do topo --------------------------- */

  saveBtn.addEventListener('click', () => save());
  $('btn-whatsapp').addEventListener('click', handleWhatsApp);
  $('btn-email').addEventListener('click', handleEmail);
  $('btn-link').addEventListener('click', copyPublicLink);
  $('btn-versions').addEventListener('click', openVersionsModal);

  const onKeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  };
  document.addEventListener('keydown', onKeydown);

  const onBeforeUnload = (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  ctx.setLeaveGuard(() => {
    if (!dirty) return true;
    return window.confirm('Há alterações não salvas neste orçamento. Deseja sair mesmo assim?');
  });

  /* ------------------------------- Inicialização --------------------------- */

  renderQuotePreview(
    paperEl,
    buildPreviewQuote(collectRaw(), previewMeta()),
    ctx.state.settings || {}
  );
  recalc();
  updatePreview();

  return () => {
    disposed = true;
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('beforeunload', onBeforeUnload);
    ctx.setLeaveGuard(null);
  };
}
