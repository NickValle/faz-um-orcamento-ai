import { api } from './api.js';
import { toast } from './ui.js';

const params = new URLSearchParams(location.search);
const nextParam = params.get('next') || '';
const nextHash = nextParam.startsWith('#/') ? nextParam : '#/painel';

const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const panelLogin = document.getElementById('panel-login');
const panelRegister = document.getElementById('panel-register');

function setTab(tab) {
  const isLogin = tab === 'login';
  panelLogin.classList.toggle('hidden', !isLogin);
  panelRegister.classList.toggle('hidden', isLogin);
  tabLogin.classList.toggle('is-active', isLogin);
  tabRegister.classList.toggle('is-active', !isLogin);
  tabLogin.setAttribute('aria-selected', String(isLogin));
  tabRegister.setAttribute('aria-selected', String(!isLogin));
}

tabLogin.addEventListener('click', () => setTab('login'));
tabRegister.addEventListener('click', () => setTab('register'));
if (params.get('modo') === 'cadastro') setTab('register');

// Se já estiver logado, vai direto para o app.
api
  .get('/api/auth/me')
  .then(() => {
    location.href = `/app${nextHash}`;
  })
  .catch(() => {});

function clearErrors(formEl) {
  formEl.querySelectorAll('.field-error').forEach((el) => {
    el.textContent = '';
  });
  formEl.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
}

function showErrors(formEl, errors, globalEl) {
  let shown = 0;
  for (const [key, msg] of Object.entries(errors || {})) {
    const errEl = formEl.querySelector(`[data-err="${CSS.escape(key)}"]`);
    if (errEl) {
      errEl.textContent = msg;
      shown += 1;
    }
  }
  if (!shown && globalEl) globalEl.textContent = Object.values(errors || {})[0] || '';
}

function setBusy(btn, busy) {
  btn.disabled = busy;
  btn.classList.toggle('is-busy', busy);
}

/* -------------------------------- Login --------------------------------- */

const formLogin = document.getElementById('form-login');
const loginGlobal = document.getElementById('login-global');
const btnLogin = document.getElementById('btn-login-submit');

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(formLogin);
  const payload = {
    email: document.getElementById('l-email').value.trim(),
    password: document.getElementById('l-pass').value
  };
  setBusy(btnLogin, true);
  try {
    await api.post('/api/auth/login', payload);
    location.href = `/app${nextHash}`;
  } catch (err) {
    if (err.errors) showErrors(formLogin, err.errors, loginGlobal);
    else loginGlobal.textContent = err.message || 'Não foi possível entrar.';
    setBusy(btnLogin, false);
  }
});

/* ------------------------------- Cadastro -------------------------------- */

const formRegister = document.getElementById('form-register');
const registerGlobal = document.getElementById('register-global');
const btnRegister = document.getElementById('btn-register-submit');

formRegister.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(formRegister);
  const payload = {
    name: document.getElementById('r-name').value.trim(),
    companyName: document.getElementById('r-company').value.trim(),
    email: document.getElementById('r-email').value.trim(),
    password: document.getElementById('r-pass').value
  };
  setBusy(btnRegister, true);
  try {
    await api.post('/api/auth/register', payload);
    location.href = '/app#/painel';
  } catch (err) {
    if (err.errors) showErrors(formRegister, err.errors, registerGlobal);
    else registerGlobal.textContent = err.message || 'Não foi possível criar a conta.';
    setBusy(btnRegister, false);
  }
});

/* --------------------------------- Demo ---------------------------------- */

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-demo]');
  if (!btn) return;
  const all = document.querySelectorAll('[data-demo]');
  all.forEach((b) => setBusy(b, true));
  try {
    await api.post('/api/auth/login', { email: 'demo@example.com', password: 'demo1234' });
    location.href = '/app';
  } catch (err) {
    all.forEach((b) => setBusy(b, false));
    if (err.status === 401) {
      toast('A conta demo não existe neste servidor. Crie uma conta grátis para testar.', 'error');
    } else {
      toast(err.message || 'Não foi possível entrar na conta demo.', 'error');
    }
  }
});
