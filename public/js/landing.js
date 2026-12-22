import { api } from './api.js';
import { toast } from './ui.js';

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-demo]');
  if (!btn) return;
  e.preventDefault();
  const all = document.querySelectorAll('[data-demo]');
  all.forEach((b) => {
    b.disabled = true;
    b.classList.add('is-busy');
  });
  try {
    await api.post('/api/auth/login', { email: 'demo@example.com', password: 'demo1234' });
    location.href = '/app';
  } catch (err) {
    all.forEach((b) => {
      b.disabled = false;
      b.classList.remove('is-busy');
    });
    if (err.status === 401) {
      toast('A conta demo não existe neste servidor. Crie uma conta grátis para testar.', 'error');
    } else {
      toast(err.message || 'Não foi possível abrir a demonstração.', 'error');
    }
  }
});
