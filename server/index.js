import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Carrega .env se existir (variáveis já definidas no ambiente têm prioridade).
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* .env é opcional */
}

const PORT = Number(process.env.PORT) || 3000;
const { app, db } = createApp({ baseUrl: process.env.APP_URL });

const server = app.listen(PORT, () => {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  console.log(`\n  Faz um Orçamento Aí rodando em http://localhost:${PORT}`);
  if (!users) {
    console.log('  Nenhuma conta cadastrada ainda.');
    console.log('  Rode "npm run seed" para criar a conta demo ou cadastre-se em /entrar.\n');
  } else {
    console.log('  Acesse http://localhost:' + PORT + '/entrar para entrar.\n');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  A porta ${PORT} já está em uso por outro programa.`);
    console.error(`  Rode com outra porta, por exemplo: PORT=${PORT + 1} npm start`);
    console.error('  ou defina PORT no arquivo .env.\n');
    process.exit(1);
  }
  throw err;
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
