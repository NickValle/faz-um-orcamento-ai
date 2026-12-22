import { api } from '../api.js';
import { UNITS, formatCents } from '/shared/calc.js';
import { icon, esc, toast, confirmDialog, openModal, moneyInput } from '../ui.js';

export async function render(container, ctx) {
  const root = document.createElement('div');
  container.replaceChildren(root);
  let items = [];
  let disposed = false;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Catálogo de serviços</h1>
        <p class="page-sub">Cadastre seus serviços e preços padrão para preencher orçamentos com um clique.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn--primary" id="btn-new-item">${icon('plus', 16)}Novo item</button>
      </div>
    </div>
    <div class="card card-pad">
      <div id="catalog-list" class="table-wrap"></div>
    </div>`;

  const listEl = root.querySelector('#catalog-list');

  function renderList() {
    if (!items.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${icon('box', 26)}</div>
          <div class="empty-title">Seu catálogo está vazio</div>
          <p class="empty-text">Cadastre seu item mais vendido (ex.: "Cobertura em policarbonato" por m²). Depois é só digitá-lo no orçamento para preencher preço e unidade.</p>
          <button type="button" class="btn btn--primary" data-open-new>${icon('plus', 16)}Adicionar primeiro item</button>
        </div>`;
      return;
    }
    listEl.innerHTML = `<table class="table table--cards">
      <thead><tr><th>Item</th><th>Unidade</th><th class="num">Preço padrão</th><th class="num"><span class="sr-only">Ações</span></th></tr></thead>
      <tbody>${items
        .map(
          (it) => `<tr>
            <td data-label="Item"><span class="cell-strong">${esc(it.name)}</span></td>
            <td data-label="Unidade">${esc(it.unit)}</td>
            <td data-label="Preço padrão" class="num cell-strong">${formatCents(it.price)}</td>
            <td data-label="" class="num">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-action="edit" data-id="${it.id}" title="Editar" aria-label="Editar ${esc(it.name)}">${icon('edit', 16)}</button>
                <button type="button" class="icon-btn icon-btn--danger" data-action="delete" data-id="${it.id}" title="Excluir" aria-label="Excluir ${esc(it.name)}">${icon('trash', 16)}</button>
              </div>
            </td>
          </tr>`
        )
        .join('')}</tbody>
    </table>`;
  }

  async function load() {
    try {
      const res = await api.get('/api/catalog');
      if (disposed) return;
      items = res.items;
      renderList();
    } catch (err) {
      if (disposed || err.status === 401) return;
      toast(err.message || 'Não foi possível carregar o catálogo.', 'error');
    }
  }

  function openItemModal(item = null) {
    const modal = openModal({
      title: item ? 'Editar item' : 'Novo item do catálogo',
      body: `
        <div class="form-grid">
          <div class="field">
            <label class="label" for="cat-name">Nome do item</label>
            <input id="cat-name" class="input" maxlength="120" placeholder="Ex: Cobertura em policarbonato" value="${esc(item?.name || '')}">
            <p class="field-error" data-err="name"></p>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="label" for="cat-unit">Unidade</label>
              <select id="cat-unit" class="input">${UNITS.map((u) => `<option value="${esc(u)}" ${item?.unit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label class="label" for="cat-price">Preço padrão</label>
              <input id="cat-price" class="input" placeholder="R$ 0,00">
              <p class="field-error" data-err="price"></p>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn--secondary" data-cancel>Cancelar</button>
          <button type="button" class="btn btn--primary" data-save>${icon('check', 15)}Salvar item</button>
        </div>`
    });
    const nameEl = modal.body.querySelector('#cat-name');
    const unitEl = modal.body.querySelector('#cat-unit');
    const priceEl = modal.body.querySelector('#cat-price');
    const priceApi = moneyInput(priceEl, item?.price || 0);
    const saveBtn = modal.body.querySelector('[data-save]');
    modal.body.querySelector('[data-cancel]').addEventListener('click', () => modal.close());

    async function submit() {
      const payload = { name: nameEl.value.trim(), unit: unitEl.value, price: priceApi.get() };
      modal.body.querySelectorAll('.field-error').forEach((e) => (e.textContent = ''));
      modal.body.querySelectorAll('.is-invalid').forEach((e) => e.classList.remove('is-invalid'));
      saveBtn.disabled = true;
      try {
        if (item) await api.put(`/api/catalog/${item.id}`, payload);
        else await api.post('/api/catalog', payload);
        modal.close();
        toast(item ? 'Item atualizado.' : 'Item adicionado ao catálogo.', 'success');
        await load();
        ctx.refreshCatalog().catch(() => {});
      } catch (err) {
        saveBtn.disabled = false;
        if (err.errors) {
          for (const [k, msg] of Object.entries(err.errors)) {
            const el = modal.body.querySelector(`[data-err="${k}"]`);
            if (el) el.textContent = msg;
            const input = { name: nameEl, price: priceEl, unit: unitEl }[k];
            if (input) input.classList.add('is-invalid');
          }
        } else {
          toast(err.message || 'Não foi possível salvar o item.', 'error');
        }
      }
    }

    saveBtn.addEventListener('click', submit);
    modal.body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        submit();
      }
    });
  }

  root.addEventListener('click', async (e) => {
    if (e.target.closest('#btn-new-item') || e.target.closest('[data-open-new]')) {
      openItemModal();
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const item = items.find((i) => String(i.id) === btn.dataset.id);
    if (!item) return;
    if (btn.dataset.action === 'edit') {
      openItemModal(item);
    } else if (btn.dataset.action === 'delete') {
      const ok = await confirmDialog({
        title: 'Excluir item do catálogo',
        message: `Excluir "${item.name}" do catálogo? Orçamentos já criados não são afetados.`,
        confirmLabel: 'Excluir',
        danger: true
      });
      if (!ok) return;
      try {
        await api.delete(`/api/catalog/${item.id}`);
        toast('Item excluído.', 'success');
        await load();
        ctx.refreshCatalog().catch(() => {});
      } catch (err) {
        toast(err.message || 'Não foi possível excluir.', 'error');
      }
    }
  });

  await load();

  return () => {
    disposed = true;
  };
}
