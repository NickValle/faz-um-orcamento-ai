import { api } from '../api.js';
import { formatCents, formatDateBR, STATUS } from '/shared/calc.js';
import { icon, esc, statusBadge, toast, confirmDialog, debounce } from '../ui.js';

const filters = { status: '', q: '' };

const STATUS_CHIPS = [
  { key: '', label: 'Todos' },
  { key: STATUS.RASCUNHO, label: 'Rascunhos' },
  { key: STATUS.ENVIADO, label: 'Enviados' },
  { key: STATUS.APROVADO, label: 'Aprovados' },
  { key: STATUS.RECUSADO, label: 'Recusados' }
];

function rowHtml(q) {
  return `<tr class="clickable-row" data-id="${q.id}" tabindex="0">
    <td data-label="Número"><span class="cell-strong">${esc(q.number)}</span>${q.version > 1 ? ` <span class="badge badge--version">v${q.version}</span>` : ''}</td>
    <td data-label="Cliente">${esc(q.clientName || '-')}</td>
    <td data-label="Data">${formatDateBR(q.date)}</td>
    <td data-label="Validade">${formatDateBR(q.validUntil)}</td>
    <td data-label="Total" class="num cell-strong">${formatCents(q.total)}</td>
    <td data-label="Status">${statusBadge(q.status, { expired: q.expired })}</td>
    <td data-label="" class="num">
      <div class="row-actions">
        <a class="icon-btn" href="#/orcamento/${q.id}" data-link title="Abrir" aria-label="Abrir orçamento ${esc(q.number)}">${icon('edit', 16)}</a>
        <button type="button" class="icon-btn" data-action="duplicate" data-id="${q.id}" title="Duplicar" aria-label="Duplicar orçamento ${esc(q.number)}">${icon('copy', 16)}</button>
        <button type="button" class="icon-btn icon-btn--danger" data-action="delete" data-id="${q.id}" title="Excluir" aria-label="Excluir orçamento ${esc(q.number)}">${icon('trash', 16)}</button>
      </div>
    </td>
  </tr>`;
}

export async function render(container, ctx) {
  const root = document.createElement('div');
  container.replaceChildren(root);
  let quotes = [];
  let disposed = false;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Orçamentos</h1>
        <p class="page-sub">Acompanhe, edite, duplique e compartilhe seus orçamentos.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn--primary" href="#/orcamento/novo" data-link>${icon('plus', 16)}Novo orçamento</a>
      </div>
    </div>
    <div class="card card-pad">
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-bottom:14px">
        <div style="display:flex;gap:6px;flex-wrap:wrap" role="group" aria-label="Filtrar por status" id="status-chips"></div>
        <div style="position:relative;min-width:200px;flex:0 1 290px">
          <input id="q" class="input" type="search" placeholder="Buscar por número ou cliente..." aria-label="Buscar orçamentos" value="${esc(filters.q)}" style="padding-left:34px">
          <span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--ink-3);pointer-events:none">${icon('search', 16)}</span>
        </div>
      </div>
      <div id="quotes-list" class="table-wrap"></div>
    </div>`;

  const chipsEl = root.querySelector('#status-chips');
  const listEl = root.querySelector('#quotes-list');
  const searchEl = root.querySelector('#q');

  function renderChips() {
    chipsEl.innerHTML = STATUS_CHIPS.map(
      (c) =>
        `<button type="button" class="chip ${filters.status === c.key ? 'is-active' : ''}" data-status="${c.key}" aria-pressed="${filters.status === c.key}">${c.label}</button>`
    ).join('');
  }

  function renderList() {
    if (!quotes.length) {
      const isFiltered = Boolean(filters.status || filters.q.trim());
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${icon(isFiltered ? 'search' : 'file', 26)}</div>
          <div class="empty-title">${isFiltered ? 'Nenhum orçamento encontrado' : 'Você ainda não tem orçamentos'}</div>
          <p class="empty-text">${
            isFiltered
              ? 'Tente ajustar a busca ou escolher outro status.'
              : 'Crie seu primeiro orçamento, adicione os itens e gere um PDF profissional em segundos.'
          }</p>
          ${isFiltered ? '' : `<a class="btn btn--primary" href="#/orcamento/novo" data-link>${icon('plus', 16)}Criar primeiro orçamento</a>`}
        </div>`;
      return;
    }
    listEl.innerHTML = `<table class="table table--cards">
      <thead>
        <tr>
          <th>Número</th>
          <th>Cliente</th>
          <th>Data</th>
          <th>Validade</th>
          <th class="num">Total</th>
          <th>Status</th>
          <th class="num"><span class="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>${quotes.map(rowHtml).join('')}</tbody>
    </table>`;
  }

  async function load() {
    listEl.classList.add('is-loading');
    try {
      const params = new URLSearchParams();
      if (filters.status) params.set('status', filters.status);
      if (filters.q.trim()) params.set('q', filters.q.trim());
      const qs = params.toString();
      const res = await api.get(`/api/quotes${qs ? `?${qs}` : ''}`);
      if (disposed) return;
      quotes = res.quotes;
      renderList();
    } catch (err) {
      if (disposed || err.status === 401) return;
      toast(err.message || 'Não foi possível carregar os orçamentos.', 'error');
    } finally {
      listEl.classList.remove('is-loading');
    }
  }

  const onSearch = debounce(() => {
    filters.q = searchEl.value;
    load();
  }, 250);
  searchEl.addEventListener('input', onSearch);

  chipsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-status]');
    if (!chip) return;
    filters.status = chip.dataset.status;
    renderChips();
    load();
  });

  listEl.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      e.stopPropagation();
      const id = actionBtn.dataset.id;
      const target = quotes.find((q) => String(q.id) === String(id));
      if (!target) return;
      if (actionBtn.dataset.action === 'duplicate') {
        actionBtn.disabled = true;
        try {
          const res = await api.post(`/api/quotes/${id}/duplicate`);
          toast(`Orçamento duplicado: ${res.quote.number}`, 'success');
          ctx.navigate(`#/orcamento/${res.quote.id}`);
        } catch (err) {
          actionBtn.disabled = false;
          toast(err.message || 'Não foi possível duplicar.', 'error');
        }
      } else if (actionBtn.dataset.action === 'delete') {
        const ok = await confirmDialog({
          title: 'Excluir orçamento',
          message: `Excluir o orçamento ${target.number}${target.clientName ? ` de ${target.clientName}` : ''}? Essa ação não pode ser desfeita.`,
          confirmLabel: 'Excluir',
          danger: true
        });
        if (!ok) return;
        try {
          await api.delete(`/api/quotes/${id}`);
          toast('Orçamento excluído.', 'success');
          await load();
        } catch (err) {
          toast(err.message || 'Não foi possível excluir.', 'error');
        }
      }
      return;
    }
    if (e.target.closest('a')) return;
    const row = e.target.closest('tr.clickable-row');
    if (row && row.dataset.id) ctx.navigate(`#/orcamento/${row.dataset.id}`);
  });

  listEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('tr.clickable-row');
    if (row && e.target === row && row.dataset.id) {
      e.preventDefault();
      ctx.navigate(`#/orcamento/${row.dataset.id}`);
    }
  });

  renderChips();
  await load();

  return () => {
    disposed = true;
    onSearch.cancel();
  };
}
