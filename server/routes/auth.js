import { Router } from 'express';
import {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  parseCookies,
  createRateLimiter
} from '../auth.js';
import { ensureSettingsRow, nowISO } from '../repo.js';
import { sendError, sendValidation } from './util.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authRoutes(db) {
  const router = Router();
  const limiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 60 });
  let dummyHashPromise = null;

  router.post('/register', limiter, async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const companyName = String(req.body?.companyName ?? '').trim();

    const errors = {};
    if (!name) errors.name = 'Informe seu nome.';
    else if (name.length > 120) errors.name = 'Nome deve ter no máximo 120 caracteres.';
    if (!EMAIL_RE.test(email) || email.length > 200) errors.email = 'Informe um e-mail válido.';
    if (password.length < 8) errors.password = 'A senha deve ter pelo menos 8 caracteres.';
    else if (password.length > 200) errors.password = 'Senha muito longa.';
    if (companyName.length > 200) errors.companyName = 'Nome da empresa muito longo.';
    if (Object.keys(errors).length) return sendValidation(res, errors);

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return sendError(res, 409, 'EMAIL_TAKEN', 'Já existe uma conta com este e-mail. Faça login.');
    }

    const hash = await hashPassword(password);
    let userId;
    try {
      const info = db
        .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(name, email, hash, nowISO());
      userId = Number(info.lastInsertRowid);
    } catch (err) {
      if (String(err?.message || '').includes('UNIQUE')) {
        return sendError(res, 409, 'EMAIL_TAKEN', 'Já existe uma conta com este e-mail. Faça login.');
      }
      throw err;
    }

    ensureSettingsRow(db, userId, { companyName: companyName || name });
    const session = createSession(db, userId);
    setSessionCookie(req, res, session.token, session.maxAgeSeconds);
    res.status(201).json({ user: { id: userId, name, email } });
  });

  router.post('/login', limiter, async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      return sendValidation(res, {
        ...(email ? {} : { email: 'Informe o e-mail.' }),
        ...(password ? {} : { password: 'Informe a senha.' })
      });
    }
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      // Tempo de resposta semelhante ao de um usuário existente.
      dummyHashPromise ||= hashPassword('senha-ficticia-para-tempo-constante');
      await verifyPassword(password, await dummyHashPromise);
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.');
    }
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) return sendError(res, 401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.');

    const session = createSession(db, user.id);
    setSessionCookie(req, res, session.token, session.maxAgeSeconds);
    res.json({ user: { id: user.id, name: user.name, email: user.email } });
  });

  router.post('/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie).sid;
    destroySession(db, token);
    clearSessionCookie(req, res);
    res.status(204).end();
  });

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
