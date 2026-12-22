import { api } from '../api.js';
import { icon, esc, toast, confirmDialog, initials } from '../ui.js';

function resizeLogoFile(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('Formato inválido. Use PNG, JPG ou WebP.'));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      reject(new Error('Arquivo muito grande (máximo 4 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida.'));
      img.onload = () => {
        try {
          const draw = (maxW, maxH) => {
            const ratio = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
            const w = Math.max(1, Math.round(img.naturalWidth * ratio));
            const h = Math.max(1, Math.round(img.naturalHeight * ratio));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            return canvas;
          };
          const mime =
            file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
          let dataUrl = draw(600, 300).toDataURL(mime, 0.9);
          if (dataUrl.length > 650000) {
            dataUrl = draw(360, 180).toDataURL('image/jpeg', 0.82);
          }
          if (dataUrl.length > 700000) {
            reject(new Error('Logo muito grande mesmo após redimensionar. Use uma imagem menor.'));
            return;
          }
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function render(container, ctx) {
  const root = document.createElement('div');
  container.replaceChildren(root);
  let settings = ctx.state.settings || {};
  let logoDataUrl = settings.logoDataUrl || '';

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Configurações</h1>
        <p class="page-sub">Personalize os dados que aparecem no PDF e no link de aprovação, e gerencie seus backups.</p>
      </div>
    </div>
    <div class="settings-grid">
      <form class="card card-pad" id="company-form" novalidate>
        <div class="card-head">
          <div>
            <h2 class="card-title">Dados da empresa</h2>
            <p class="card-sub">Aparecem no cabeçalho do PDF e na página de aprovação.</p>
          </div>
        </div>

        <div class="field" style="margin-bottom:16px">
          <span class="label">Logo</span>
          <div class="logo-uploader">
            <div class="logo-preview" id="logo-preview"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn--secondary btn--sm" id="btn-logo-pick">${icon('upload', 15)}Enviar logo</button>
              <button type="button" class="btn btn--ghost btn--sm" id="btn-logo-remove">Remover</button>
              <input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp" class="hidden">
            </div>
          </div>
          <p class="hint">PNG, JPG ou WebP (até 4 MB). Redimensionamos automaticamente para caber no PDF.</p>
          <p class="field-error" data-err="logoDataUrl"></p>
        </div>

        <div class="form-grid">
          <div class="grid-2">
            <div class="field">
              <label class="label" for="s-companyName">Nome / Razão social</label>
              <input id="s-companyName" class="input" maxlength="200" value="${esc(settings.companyName || '')}" placeholder="Ex: Construtora Exemplo">
              <p class="field-error" data-err="companyName"></p>
            </div>
            <div class="field">
              <label class="label" for="s-cnpj">CNPJ / CPF</label>
              <input id="s-cnpj" class="input" maxlength="40" value="${esc(settings.cnpj || '')}" placeholder="00.000.000/0000-00">
              <p class="field-error" data-err="cnpj"></p>
            </div>
          </div>

          <div class="field">
            <label class="label" for="s-address">Endereço</label>
            <textarea id="s-address" class="input textarea" rows="2" maxlength="500" placeholder="Rua, número, bairro, cidade - estado, CEP">${esc(settings.address || '')}</textarea>
            <p class="field-error" data-err="address"></p>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="label" for="s-phone">Telefone / WhatsApp</label>
              <input id="s-phone" class="input" maxlength="60" value="${esc(settings.phone || '')}" placeholder="(11) 99999-9999">
              <p class="field-error" data-err="phone"></p>
            </div>
            <div class="field">
              <label class="label" for="s-email">E-mail</label>
              <input id="s-email" class="input" type="email" maxlength="200" value="${esc(settings.email || '')}" placeholder="contato@empresa.com">
              <p class="field-error" data-err="email"></p>
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="label" for="s-site">Site</label>
              <input id="s-site" class="input" maxlength="200" value="${esc(settings.site || '')}" placeholder="www.suaempresa.com.br">
              <p class="field-error" data-err="site"></p>
            </div>
            <div class="field">
              <label class="label" for="s-accentColor">Cor de destaque</label>
              <div class="color-row">
                <input id="s-accentColor" type="color" value="${esc(settings.accentColor || '#1d4ed8')}" aria-label="Cor de destaque">
                <span class="hint">Usada no PDF, na pré-visualização e no link público.</span>
              </div>
              <p class="field-error" data-err="accentColor"></p>
            </div>
          </div>

          <div class="card-head" style="margin:6px 0 0;border-top:1px solid var(--border);padding-top:16px">
            <div>
              <h2 class="card-title" style="font-size:15px">Numeração e validade</h2>
              <p class="card-sub">Padrões aplicados aos novos orçamentos.</p>
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <label class="label" for="s-quotePrefix">Prefixo do número</label>
              <input id="s-quotePrefix" class="input" maxlength="12" value="${esc(settings.quotePrefix || '')}" placeholder="ORC-">
              <p class="field-error" data-err="quotePrefix"></p>
            </div>
            <div class="field">
              <label class="label" for="s-nextNumber">Próximo número</label>
              <input id="s-nextNumber" class="input" type="number" min="1" step="1" value="${esc(String(settings.nextNumber ?? 1))}">
              <p class="field-error" data-err="nextNumber"></p>
            </div>
            <div class="field">
              <label class="label" for="s-validity">Validade padrão (dias)</label>
              <input id="s-validity" class="input" type="number" min="1" max="365" step="1" value="${esc(String(settings.defaultValidityDays ?? 7))}">
              <p class="field-error" data-err="defaultValidityDays"></p>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:18px;border-top:1px solid var(--border);padding-top:16px">
          <button type="submit" class="btn btn--primary" id="btn-save-settings">${icon('check', 16)}Salvar configurações</button>
        </div>
      </form>

      <div class="settings-stack">
        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h2 class="card-title">Sua conta</h2>
              <p class="card-sub">Dados de acesso ao Faz um Orçamento Aí.</p>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:12px">
            <div class="avatar" style="width:42px;height:42px;font-size:15px">${esc(initials(ctx.state.user?.name))}</div>
            <div style="min-width:0">
              <div style="font-weight:600">${esc(ctx.state.user?.name || '')}</div>
              <div class="muted" style="font-size:13px;overflow-wrap:anywhere">${esc(ctx.state.user?.email || '')}</div>
            </div>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" id="btn-logout" style="margin-top:14px">${icon('logout', 15)}Sair da conta</button>
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h2 class="card-title">Dados e backup</h2>
              <p class="card-sub">Exporte seus orçamentos ou restaure um backup anterior.</p>
            </div>
          </div>
          <div class="backup-actions">
            <button type="button" class="btn btn--secondary btn--sm" id="btn-export-json">${icon('download', 15)}Exportar backup completo (JSON)</button>
            <button type="button" class="btn btn--secondary btn--sm" id="btn-export-csv">${icon('download', 15)}Exportar orçamentos (CSV / Excel)</button>
            <button type="button" class="btn btn--secondary btn--sm" id="btn-import">${icon('upload', 15)}Importar backup (JSON)</button>
            <input type="file" id="import-file" accept="application/json,.json" class="hidden">
          </div>
          <p class="hint" style="margin-top:10px">Na importação, os orçamentos do arquivo são adicionados à sua conta. Números já usados são renumerados automaticamente.</p>
        </section>
      </div>
    </div>`;

  const form = root.querySelector('#company-form');
  const previewEl = root.querySelector('#logo-preview');
  const fileInput = root.querySelector('#logo-file');

  function renderLogoPreview() {
    if (logoDataUrl) {
      previewEl.innerHTML = `<img src="${esc(logoDataUrl)}" alt="Pré-visualização do logo">`;
    } else {
      previewEl.innerHTML = `<span>${icon('image', 22)}</span>`;
    }
  }
  renderLogoPreview();

  root.querySelector('#btn-logo-pick').addEventListener('click', () => fileInput.click());
  root.querySelector('#btn-logo-remove').addEventListener('click', () => {
    logoDataUrl = '';
    fileInput.value = '';
    renderLogoPreview();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      logoDataUrl = await resizeLogoFile(file);
      renderLogoPreview();
      toast('Logo carregado. Clique em "Salvar configurações" para aplicar.', 'info');
    } catch (err) {
      toast(err.message || 'Não foi possível processar a imagem.', 'error');
      fileInput.value = '';
    }
  });

  function collect() {
    return {
      companyName: root.querySelector('#s-companyName').value.trim(),
      cnpj: root.querySelector('#s-cnpj').value.trim(),
      address: root.querySelector('#s-address').value.trim(),
      phone: root.querySelector('#s-phone').value.trim(),
      email: root.querySelector('#s-email').value.trim(),
      site: root.querySelector('#s-site').value.trim(),
      accentColor: root.querySelector('#s-accentColor').value,
      logoDataUrl,
      quotePrefix: root.querySelector('#s-quotePrefix').value.trim(),
      nextNumber: Number(root.querySelector('#s-nextNumber').value),
      defaultValidityDays: Number(root.querySelector('#s-validity').value)
    };
  }

  const saveBtn = root.querySelector('#btn-save-settings');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    root.querySelectorAll('[data-err]').forEach((el) => (el.textContent = ''));
    root.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    saveBtn.disabled = true;
    saveBtn.classList.add('is-busy');
    try {
      const res = await api.put('/api/settings', collect());
      settings = res.settings;
      ctx.state.settings = settings;
      logoDataUrl = settings.logoDataUrl;
      renderLogoPreview();
      ctx.updateBrand();
      toast('Configurações salvas.', 'success');
    } catch (err) {
      if (err.errors) {
        for (const [k, msg] of Object.entries(err.errors)) {
          const el = root.querySelector(`[data-err="${CSS.escape(k)}"]`);
          if (el) el.textContent = msg;
        }
        toast('Verifique os campos destacados.', 'error');
      } else {
        toast(err.message || 'Não foi possível salvar.', 'error');
      }
    } finally {
      saveBtn.disabled = false;
      saveBtn.classList.remove('is-busy');
    }
  });

  root.querySelector('#btn-logout').addEventListener('click', async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      /* ignore */
    }
    location.href = '/entrar';
  });

  root.querySelector('#btn-export-json').addEventListener('click', async () => {
    try {
      const name = await api.download('/api/export/json');
      toast(`Backup exportado: ${name}`, 'success');
    } catch (err) {
      toast(err.message || 'Não foi possível exportar.', 'error');
    }
  });

  root.querySelector('#btn-export-csv').addEventListener('click', async () => {
    try {
      const name = await api.download('/api/export/csv');
      toast(`Planilha exportada: ${name}`, 'success');
    } catch (err) {
      toast(err.message || 'Não foi possível exportar.', 'error');
    }
  });

  const importInput = root.querySelector('#import-file');
  root.querySelector('#btn-import').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      toast('Arquivo inválido: não foi possível ler o JSON.', 'error');
      return;
    }
    if (!payload || !Array.isArray(payload.quotes)) {
      toast('Arquivo inválido: selecione um backup JSON exportado pelo Faz um Orçamento Aí.', 'error');
      return;
    }
    const nQuotes = payload.quotes.length;
    const nCatalog = Array.isArray(payload.catalog) ? payload.catalog.length : 0;
    const ok = await confirmDialog({
      title: 'Importar backup',
      message: `Importar ${nQuotes} ${nQuotes === 1 ? 'orçamento' : 'orçamentos'} e ${nCatalog} ${nCatalog === 1 ? 'item' : 'itens'} de catálogo? Eles serão adicionados à sua conta atual.`,
      confirmLabel: 'Importar'
    });
    if (!ok) return;
    try {
      const res = await api.post('/api/import/json', payload);
      const parts = [`${res.imported} ${res.imported === 1 ? 'orçamento importado' : 'orçamentos importados'}`];
      if (res.catalogAdded) parts.push(`${res.catalogAdded} ${res.catalogAdded === 1 ? 'item de catálogo' : 'itens de catálogo'}`);
      if (res.skipped) parts.push(`${res.skipped} ignorado${res.skipped === 1 ? '' : 's'}`);
      toast(`Importação concluída: ${parts.join(', ')}.`, res.skipped && !res.imported ? 'error' : 'success', 6000);
      ctx.refreshCatalog().catch(() => {});
    } catch (err) {
      toast(err.message || 'Não foi possível importar o backup.', 'error');
    }
  });
}
