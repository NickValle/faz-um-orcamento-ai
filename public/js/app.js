import { api } from './api.js';
import { icon, esc, initials } from './ui.js';
import * as dashboardView from './views/dashboard.js';
import * as quotesView from './views/quotes.js';
import * as editorView from './views/quote-editor.js';
import * as catalogView from './views/catalog.js';
import * as settingsView from './views/settings.js';

const state = { user: null, settings: null, catalog: null };

let leaveGuard = null;
let currentCleanup = null;
let renderSeq = 0;

const ROUTES = [
  { re: /^#\/painel\/?$/, name: 'painel', view: dashboardView, nav: 'painel', title: 'Painel' },
  { re: /^#\/orcamentos\/?$/, name: 'orcamentos', view: quotesView, nav: 'orcamentos', title: 'Orçamentos' },
  {
    re: /^#\/orcamento\/novo\/?$/,
    name: 'orcamento-novo',
    view: editorView,
    nav: 'orcamentos',
    title: 'Novo orçamento',
    id: null
  },
  {
    re: /^#\/orcamento\/(\d+)\/?$/,
    name: 'orcamento',
    view: editorView,
    nav: 'orcamentos',
    title: 'Orçamento',
    idFromMatch: 1
  },
  { re: /^#\/catalogo\/?$/, name: 'catalogo', view: catalogView, nav: 'catalogo', title: 'Catálogo' },
  {
    re: /^#\/configuracoes\/?$/,
    name: 'configuracoes',
    view: settingsView,
    nav: 'configuracoes',
    title: 'Configurações'
  }
];

function parseRoute() {
  const hash = location.hash || '#/painel';
  for (const r of ROUTES) {
    const m = r.re.exec(hash);
    if (m) {
      return {
        ...r,
        id: r.idFromMatch ? m[r.idFromMatch] : r.id
      };
    }
  }
  return { ...ROUTES[0], id: undefined };
}

function setActiveNav(nav) {
  document.querySelectorAll('.nav-link[data-nav]').forEach((link) => {
    const active = link.dataset.nav === nav;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('is-open');
  document.getElementById('sidebar-backdrop')?.classList.remove('is-open');
}

function updateBrand() {
  const company = state.settings?.companyName || 'Minha empresa';
  const el = document.getElementById('sidebar-company');
  if (el) {
    el.textContent = company;
    el.title = company;
  }
}

function renderUserCard() {
  const user = state.user;
  if (!user) return;
  const avatar = document.getElementById('user-avatar');
  const name = document.getElementById('user-name');
  const email = document.getElementById('user-email');
  if (avatar) avatar.textContent = initials(user.name);
  if (name) name.textContent = user.name;
  if (email) email.textContent = user.email;
}

function navigate(hash) {
  if ((location.hash || '#/painel') === hash) {
    renderRoute();
    return;
  }
  if (typeof leaveGuard === 'function' && !leaveGuard()) return;
  leaveGuard = null;
  location.hash = hash;
}

async function refreshCatalog() {
  const res = await api.get('/api/catalog');
  state.catalog = res.items;
  return state.catalog;
}

async function renderRoute() {
  const seq = ++renderSeq;
  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch {
      /* ignore */
    }
  }
  currentCleanup = null;
  leaveGuard = null;

  const route = parseRoute();
  document.title = `${route.title} · Faz um Orçamento Aí`;
  setActiveNav(route.nav);
  closeSidebar();
  window.scrollTo({ top: 0 });

  const viewEl = document.getElementById('view');
  const ctx = {
    state,
    route: { name: route.name, id: route.id ?? null },
    navigate,
    render: () => {
      renderRoute();
    },
    setLeaveGuard: (fn) => {
      leaveGuard = fn;
    },
    refreshSettings: async () => {
      const res = await api.get('/api/settings');
      state.settings = res.settings;
      updateBrand();
      return state.settings;
    },
    updateBrand,
    loadCatalog: async () => (Array.isArray(state.catalog) ? state.catalog : refreshCatalog()),
    refreshCatalog
  };

  try {
    const cleanup = await route.view.render(viewEl, ctx);
    if (seq !== renderSeq) {
      if (typeof cleanup === 'function') {
        try {
          cleanup();
        } catch {
          /* ignore */
        }
      }
      return;
    }
    currentCleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (err) {
    console.error(err);
    if (seq === renderSeq) {
      viewEl.innerHTML = `<div class="card card-pad"><div class="alert alert--danger">${icon('alert', 18)}<div>Ocorreu um erro ao carregar esta página: ${esc(err.message || 'erro inesperado')}</div></div></div>`;
    }
  }
}

function setupShellEvents() {
  document.getElementById('btn-menu')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.add('is-open');
    document.getElementById('sidebar-backdrop')?.classList.add('is-open');
  });
  document.getElementById('sidebar-backdrop')?.addEventListener('click', closeSidebar);

  document.getElementById('btn-logout-sidebar')?.addEventListener('click', async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      /* ignore */
    }
    location.href = '/entrar';
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const href = link.getAttribute('href') || '';
    if (!href.startsWith('#')) return;
    e.preventDefault();
    navigate(href);
  });
}

async function boot() {
  setupShellEvents();
  try {
    const [me, settings] = await Promise.all([api.get('/api/auth/me'), api.get('/api/settings')]);
    state.user = me.user;
    state.settings = settings.settings;
  } catch (err) {
    if (err.status !== 401) {
      console.error(err);
      const viewEl = document.getElementById('view');
      if (viewEl) {
        viewEl.innerHTML = `<div class="card card-pad"><div class="alert alert--danger">${icon('alert', 18)}<div>Não foi possível conectar ao servidor: ${esc(err.message)}</div></div></div>`;
      }
    }
    return;
  }
  updateBrand();
  renderUserCard();
  window.addEventListener('hashchange', renderRoute);
  if (!location.hash) history.replaceState(null, '', '#/painel');
  await renderRoute();
}

boot();
