import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createMailer } from './mailer.js';
import { requireAuth } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { settingsRoutes } from './routes/settings.js';
import { quotesRoutes } from './routes/quotes.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { dataRoutes } from './routes/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');

/**
 * Cria a aplicação Express (sem iniciar o servidor) para facilitar os testes.
 */
export function createApp(options = {}) {
  const dbPath = options.dbPath ?? process.env.DB_PATH ?? path.join(ROOT_DIR, 'data', 'app.db');
  const mailer = options.mailer ?? createMailer();
  const baseUrl = options.baseUrl ?? process.env.APP_URL;

  const db = openDb(dbPath);
  const app = express();
  app.disable('x-powered-by');
  // Atrás de proxy reverso (Render, Docker, Nginx), defina TRUST_PROXY=1 no ambiente.
  app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CSP);
    if (req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  // Defesa extra contra CSRF: requisições de escrita precisam vir da mesma origem.
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    try {
      if (new URL(origin).host !== req.headers.host) {
        return res.status(403).json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Origem não permitida.' } });
      }
    } catch {
      return res.status(403).json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Origem não permitida.' } });
    }
    return next();
  });

  app.use(express.json({ limit: '4mb' }));

  /* --------------------------- API pública --------------------------- */
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api', publicRoutes(db));

  /* -------------------- API autenticada (sessão) --------------------- */
  app.use('/api', requireAuth(db));
  app.use('/api', settingsRoutes(db));
  app.use('/api', quotesRoutes(db, { mailer, baseUrl }));
  app.use('/api', dashboardRoutes(db));
  app.use('/api', dataRoutes(db));
  app.use('/api', (req, res) =>
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' } })
  );

  /* ---------------------------- Páginas ------------------------------ */
  app.use('/shared', express.static(SHARED_DIR));
  app.get('/entrar', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'login.html')));
  app.get('/app', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'app.html')));
  app.get('/aprovacao/:token', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'aprovacao.html')));
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

  app.use((req, res) => {
    res.status(404).type('text/plain').send('Página não encontrada.');
  });

  app.use((err, req, res, next) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Conteúdo muito grande. Reduza o tamanho e tente novamente.' }
      });
    }
    if (err instanceof SyntaxError && err.status === 400) {
      return res.status(400).json({ error: { code: 'BAD_JSON', message: 'JSON inválido.' } });
    }
    console.error('[erro]', err);
    if (res.headersSent) return next(err);
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Erro interno do servidor.' } });
  });

  return { app, db, mailer };
}
