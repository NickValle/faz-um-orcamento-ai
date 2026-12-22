import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { todayISO, addDaysISO } from '../shared/calc.js';

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let db = null;
const sentEmails = [];

const fakeMailer = {
  isConfigured: () => true,
  async sendQuote(payload) {
    sentEmails.push(payload);
    return { to: payload.to };
  }
};

const offMailer = {
  isConfigured: () => false,
  async sendQuote() {
    const err = new Error('not configured');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }
};

afterEach(() => {
  if (db) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    db = null;
  }
  sentEmails.length = 0;
});

function makeApp(mailer = fakeMailer) {
  const created = createApp({ dbPath: ':memory:', mailer, baseUrl: 'http://test.local' });
  db = created.db;
  return created.app;
}

async function newUser(app, email, { password = 'senha-forte-1', companyName = 'Empresa Teste' } = {}) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({
    name: 'Usuário Teste',
    email,
    password,
    companyName
  });
  expect(res.status).toBe(201);
  return agent;
}

function item(over = {}) {
  return { description: 'Cobertura em policarbonato', unit: 'm²', quantity: 10, unitPrice: 10000, ...over };
}

function quotePayload(over = {}) {
  const today = todayISO();
  return {
    date: today,
    validUntil: addDaysISO(today, 7),
    clientName: 'Maria de Fátima',
    clientPhone: '(11) 90000-0000',
    clientEmail: 'maria@example.com',
    clientDoc: '123.456.789-00',
    clientAddress: 'Rua das Acácias, 45 - São Paulo/SP',
    paymentMethod: 'Pix à vista',
    notes: 'Prazo de 5 dias úteis.',
    items: [item()],
    addition: 0,
    discount: 0,
    ...over
  };
}

async function createQuote(agent, over = {}) {
  const res = await agent.post('/api/quotes').send(quotePayload(over));
  expect(res.status).toBe(201);
  return res.body.quote;
}

/* ------------------------------------------------------------------ */

describe('autenticação', () => {
  it('registra, mantém sessão por cookie, faz logout e login', async () => {
    const app = makeApp();
    const agent = request.agent(app);

    const reg = await agent
      .post('/api/auth/register')
      .send({ name: 'Ana', email: 'Ana@Example.com', password: 'senha-forte-1', companyName: 'Ana Serviços' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('ana@example.com');
    expect(reg.headers['set-cookie'][0]).toMatch(/sid=/);
    expect(reg.headers['set-cookie'][0]).toMatch(/HttpOnly/);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Ana');

    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);

    expect((await agent.post('/api/auth/login').send({ email: 'ana@example.com', password: 'errada-123' })).status).toBe(
      401
    );
    const login = await agent
      .post('/api/auth/login')
      .send({ email: 'ANA@example.com', password: 'senha-forte-1' });
    expect(login.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  it('recusa e-mail duplicado e entradas inválidas', async () => {
    const app = makeApp();
    await newUser(app, 'bia@example.com');
    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bia', email: 'bia@example.com', password: 'outra-senha-1' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');

    const weak = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bia', email: 'bia2@example.com', password: '123' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.errors.password).toBeTruthy();
  });

  it('protege rotas privadas sem sessão', async () => {
    const app = makeApp();
    for (const path of ['/api/quotes', '/api/settings', '/api/catalog', '/api/dashboard', '/api/export/json']) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
    }
  });
});

describe('configurações e catálogo', () => {
  it('retorna padrões e salva dados da empresa', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'carla@example.com', { companyName: 'Carla Cobertas' });

    const initial = await agent.get('/api/settings');
    expect(initial.status).toBe(200);
    expect(initial.body.settings).toMatchObject({
      companyName: 'Carla Cobertas',
      quotePrefix: 'ORC-',
      nextNumber: 1,
      defaultValidityDays: 7,
      accentColor: '#1d4ed8'
    });

    const put = await agent.put('/api/settings').send({
      companyName: 'Empresa Teste',
      cnpj: '00.000.000/0000-00',
      phone: '(11) 90000-0000',
      accentColor: '#0F766E',
      logoDataUrl: PNG_1PX,
      defaultValidityDays: 10,
      quotePrefix: 'JM-',
      nextNumber: 50
    });
    expect(put.status).toBe(200);
    expect(put.body.settings).toMatchObject({
      companyName: 'Empresa Teste',
      accentColor: '#0f766e',
      defaultValidityDays: 10,
      quotePrefix: 'JM-',
      nextNumber: 50
    });

    const bad = await agent.put('/api/settings').send({ accentColor: 'azul', logoDataUrl: 'javascript:alert(1)' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.errors.accentColor).toBeTruthy();
    expect(bad.body.error.errors.logoDataUrl).toBeTruthy();
  });

  it('gerencia o catálogo (CRUD) e isola por usuário', async () => {
    const app = makeApp();
    const a = await newUser(app, 'a@example.com');
    const b = await newUser(app, 'b@example.com');

    const created = await a.post('/api/catalog').send({ name: 'Cobertura em policarbonato', unit: 'm²', price: 18990 });
    expect(created.status).toBe(201);
    const id = created.body.item.id;

    const list = await a.get('/api/catalog');
    expect(list.body.items).toHaveLength(1);

    const updated = await a.put(`/api/catalog/${id}`).send({ name: 'Cobertura premium', unit: 'm²', price: 21990 });
    expect(updated.status).toBe(200);
    expect(updated.body.item.price).toBe(21990);

    expect((await b.put(`/api/catalog/${id}`).send({ name: 'Hack', unit: 'un', price: 1 })).status).toBe(404);
    expect((await b.get('/api/catalog')).body.items).toHaveLength(0);

    expect((await a.post('/api/catalog').send({ name: '', unit: 'un', price: 100 })).status).toBe(422);
    expect((await a.delete(`/api/catalog/${id}`)).status).toBe(204);
    expect((await a.delete(`/api/catalog/${id}`)).status).toBe(404);
  });
});

describe('orçamentos', () => {
  it('numera automaticamente e recalcula totais no servidor', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'd@example.com');

    const res = await agent.post('/api/quotes').send(
      quotePayload({
        items: [item({ quantity: 10, unitPrice: 19990 }), item({ description: 'Instalação', unit: 'h', quantity: 2.5, unitPrice: 9000 })],
        addition: 1000,
        discount: 500,
        subtotal: 1,
        total: 999999999
      })
    );
    expect(res.status).toBe(201);
    const q = res.body.quote;
    expect(q.number).toBe('ORC-0001');
    expect(q.status).toBe('rascunho');
    expect(q.version).toBe(1);
    expect(q.subtotal).toBe(199900 + 22500);
    expect(q.total).toBe(199900 + 22500 + 1000 - 500);
    expect(q.items[0].total).toBe(199900);
    expect(q.publicToken).toMatch(/^[a-f0-9]{32}$/);

    const second = await createQuote(agent);
    expect(second.number).toBe('ORC-0002');

    const settings = await agent.get('/api/settings');
    expect(settings.body.settings.nextNumber).toBe(3);

    const list = await agent.get('/api/quotes');
    expect(list.body.quotes).toHaveLength(2);
    expect(list.body.quotes[0].number).toBe('ORC-0002');

    const filtered = await agent.get('/api/quotes?q=Maria');
    expect(filtered.body.quotes).toHaveLength(2);
    expect((await agent.get('/api/quotes?status=aprovado')).body.quotes).toHaveLength(0);
  });

  it('valida entrada e regras de envio', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'e@example.com');

    const neg = await agent.post('/api/quotes').send(quotePayload({ discount: 999999 }));
    expect(neg.status).toBe(422);
    expect(neg.body.error.errors.discount).toBeTruthy();

    const sendIncomplete = await agent.post('/api/quotes').send({ status: 'enviado' });
    expect(sendIncomplete.status).toBe(422);
    expect(sendIncomplete.body.error.errors.clientName).toBeTruthy();
    expect(sendIncomplete.body.error.errors.items).toBeTruthy();

    const draft = await agent.post('/api/quotes').send({});
    expect(draft.status).toBe(201);
    const patch = await agent.patch(`/api/quotes/${draft.body.quote.id}/status`).send({ status: 'enviado' });
    expect(patch.status).toBe(422);

    const badDate = await agent.post('/api/quotes').send(quotePayload({ date: '2026-12-10', validUntil: '2026-12-01' }));
    expect(badDate.status).toBe(422);
    expect(badDate.body.error.errors.validUntil).toBeTruthy();
  });

  it('versiona alterações após o envio e permite restaurar versões', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'f@example.com');
    const q = await createQuote(agent);
    expect(q.total).toBe(100000);

    // Rascunho: editar não cria versão
    const draftEdit = await agent.put(`/api/quotes/${q.id}`).send(quotePayload({ items: [item({ quantity: 10 })] }));
    expect(draftEdit.status).toBe(200);
    expect(draftEdit.body.quote.version).toBe(1);

    // Envia
    const sent = await agent.patch(`/api/quotes/${q.id}/status`).send({ status: 'enviado' });
    expect(sent.status).toBe(200);
    expect(sent.body.quote.status).toBe('enviado');

    // Edita depois de enviado -> v2
    const v2 = await agent.put(`/api/quotes/${q.id}`).send(quotePayload({ items: [item({ quantity: 20 })] }));
    expect(v2.status).toBe(200);
    expect(v2.body.quote.version).toBe(2);
    expect(v2.body.quote.total).toBe(200000);
    expect(v2.body.quote.status).toBe('enviado');

    // Salvar igual não cria nova versão
    const same = await agent.put(`/api/quotes/${q.id}`).send(quotePayload({ items: [item({ quantity: 20 })] }));
    expect(same.body.quote.version).toBe(2);

    const versions = await agent.get(`/api/quotes/${q.id}/versions`);
    expect(versions.body.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions.body.versions[1].total).toBe(100000);

    const restored = await agent.post(`/api/quotes/${q.id}/versions/1/restore`).send({});
    expect(restored.status).toBe(200);
    expect(restored.body.quote.version).toBe(3);
    expect(restored.body.quote.total).toBe(100000);

    const after = await agent.get(`/api/quotes/${q.id}/versions`);
    expect(after.body.versions.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(after.body.versions[0].note).toMatch(/Restaurado da v1/);

    expect((await agent.post(`/api/quotes/${q.id}/versions/99/restore`).send({})).status).toBe(404);
  });

  it('duplica, altera status manualmente e exclui', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'g@example.com');
    const q = await createQuote(agent);

    const dup = await agent.post(`/api/quotes/${q.id}/duplicate`);
    expect(dup.status).toBe(201);
    expect(dup.body.quote.id).not.toBe(q.id);
    expect(dup.body.quote.number).toBe('ORC-0002');
    expect(dup.body.quote.status).toBe('rascunho');
    expect(dup.body.quote.total).toBe(q.total);
    expect(dup.body.quote.publicToken).not.toBe(q.publicToken);

    const approved = await agent.patch(`/api/quotes/${q.id}/status`).send({ status: 'aprovado' });
    expect(approved.status).toBe(200);
    expect(approved.body.quote.approvedAt).toBeTruthy();

    expect((await agent.patch(`/api/quotes/${q.id}/status`).send({ status: 'invalido' })).status).toBe(422);
    expect((await agent.delete(`/api/quotes/${q.id}`)).status).toBe(204);
    expect((await agent.get(`/api/quotes/${q.id}`)).status).toBe(404);
  });

  it('isola orçamentos entre usuários', async () => {
    const app = makeApp();
    const a = await newUser(app, 'h1@example.com');
    const b = await newUser(app, 'h2@example.com');
    const q = await createQuote(a);

    expect((await b.get(`/api/quotes/${q.id}`)).status).toBe(404);
    expect((await b.put(`/api/quotes/${q.id}`).send(quotePayload())).status).toBe(404);
    expect((await b.delete(`/api/quotes/${q.id}`)).status).toBe(404);
    expect((await b.post(`/api/quotes/${q.id}/duplicate`)).status).toBe(404);
    expect((await b.get(`/api/quotes/${q.id}/versions`)).status).toBe(404);
    expect((await b.get('/api/quotes')).body.quotes).toHaveLength(0);
  });

  it('sugere clientes recorrentes', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'i@example.com');
    await createQuote(agent, { clientName: 'João Pereira', clientPhone: '(11) 90000-1111' });
    await createQuote(agent, { clientName: 'João Pereira', clientPhone: '(11) 90000-1111' });
    const clients = await agent.get('/api/clients?q=joão');
    expect(clients.status).toBe(200);
    expect(clients.body.clients).toHaveLength(1);
    expect(clients.body.clients[0].phone).toBe('(11) 90000-1111');
  });
});

describe('link público de aprovação', () => {
  it('exibe orçamento sem login e registra aprovação com assinatura', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'j@example.com', { companyName: 'Empresa Teste' });
    const q = await createQuote(agent);

    const pub = await request(app).get(`/api/public/quotes/${q.publicToken}`);
    expect(pub.status).toBe(200);
    expect(pub.body.quote.number).toBe(q.number);
    expect(pub.body.quote.total).toBe(q.total);
    expect(pub.body.company.companyName).toBe('Empresa Teste');
    expect(pub.body.quote.publicToken).toBeUndefined();
    expect(pub.body.quote.clientEmail).toBeUndefined();

    const approve = await request(app)
      .post(`/api/public/quotes/${q.publicToken}/approve`)
      .send({ signerName: 'Maria de Fátima', signatureDataUrl: PNG_1PX });
    expect(approve.status).toBe(200);
    expect(approve.body.quote.status).toBe('aprovado');
    expect(approve.body.quote.signerName).toBe('Maria de Fátima');
    expect(approve.body.quote.approvedAt).toBeTruthy();

    const again = await request(app).post(`/api/public/quotes/${q.publicToken}/approve`).send({ signerName: 'X' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_APPROVED');

    const rejectAfter = await request(app).post(`/api/public/quotes/${q.publicToken}/reject`).send({});
    expect(rejectAfter.status).toBe(409);

    const internal = await agent.get(`/api/quotes/${q.id}`);
    expect(internal.body.quote.status).toBe('aprovado');
  });

  it('registra recusa com motivo', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'k@example.com');
    const q = await createQuote(agent);

    const reject = await request(app)
      .post(`/api/public/quotes/${q.publicToken}/reject`)
      .send({ reason: 'Valor acima do previsto' });
    expect(reject.status).toBe(200);
    expect(reject.body.quote.status).toBe('recusado');
    expect(reject.body.quote.rejectionReason).toBe('Valor acima do previsto');
    expect(reject.body.quote.rejectedAt).toBeTruthy();
  });

  it('bloqueia aprovação de orçamento vencido e valida assinatura', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'l@example.com');
    const today = todayISO();
    const expired = await agent.post('/api/quotes').send(
      quotePayload({ date: addDaysISO(today, -10), validUntil: addDaysISO(today, -3), status: 'enviado' })
    );
    expect(expired.status).toBe(201);
    expect(expired.body.quote.expired).toBe(true);

    const res = await request(app)
      .post(`/api/public/quotes/${expired.body.quote.publicToken}/approve`)
      .send({ signerName: 'Maria' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('QUOTE_EXPIRED');

    const fresh = await createQuote(agent);
    const badSig = await request(app)
      .post(`/api/public/quotes/${fresh.publicToken}/approve`)
      .send({ signerName: 'Maria', signatureDataUrl: 'data:text/html;base64,PHNjcmlwdD4=' });
    expect(badSig.status).toBe(422);
    expect(badSig.body.error.errors.signatureDataUrl).toBeTruthy();

    expect((await request(app).get('/api/public/quotes/token-inexistente')).status).toBe(404);
  });
});

describe('envio por e-mail', () => {
  it('envia com link de aprovação e marca como enviado', async () => {
    const app = makeApp(fakeMailer);
    const agent = await newUser(app, 'm@example.com', { companyName: 'Empresa Teste' });
    const q = await createQuote(agent);

    const res = await agent.post(`/api/quotes/${q.id}/send`).send({ to: 'cliente@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.sent).toBe(true);
    expect(res.body.link).toBe(`http://test.local/aprovacao/${q.publicToken}`);
    expect(res.body.quote.status).toBe('enviado');

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('cliente@example.com');
    expect(sentEmails[0].link).toContain(`/aprovacao/${q.publicToken}`);
    expect(sentEmails[0].quote.number).toBe(q.number);
    expect(sentEmails[0].company.companyName).toBe('Empresa Teste');

    const invalid = await agent.post(`/api/quotes/${q.id}/send`).send({ to: 'nao-e-email' });
    expect(invalid.status).toBe(422);
  });

  it('responde 503 com o link quando SMTP não está configurado', async () => {
    const app = makeApp(offMailer);
    const agent = await newUser(app, 'n@example.com');
    const q = await createQuote(agent);
    const res = await agent.post(`/api/quotes/${q.id}/send`).send({ to: 'cliente@example.com' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
    expect(res.body.error.link).toContain(`/aprovacao/${q.publicToken}`);
  });
});

describe('painel (dashboard)', () => {
  it('calcula KPIs, série mensal e distribuição por status', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'o@example.com');

    const q1 = await createQuote(agent, { clientName: 'Cliente A', items: [item({ quantity: 10, unitPrice: 10000 })] }); // 100000
    const q2 = await createQuote(agent, { clientName: 'Cliente B', items: [item({ quantity: 5, unitPrice: 10000 })] }); // 50000
    const q3 = await createQuote(agent, { clientName: 'Cliente C', items: [item({ quantity: 3, unitPrice: 10000 })] }); // 30000
    await createQuote(agent, { clientName: 'Cliente D', items: [item({ quantity: 2, unitPrice: 10000 })] }); // 20000 (rascunho)

    await agent.patch(`/api/quotes/${q1.id}/status`).send({ status: 'aprovado' }).expect(200);
    await agent.patch(`/api/quotes/${q2.id}/status`).send({ status: 'recusado' }).expect(200);
    await agent.patch(`/api/quotes/${q3.id}/status`).send({ status: 'enviado' }).expect(200);

    const res = await agent.get('/api/dashboard?period=all');
    expect(res.status).toBe(200);
    const d = res.body;
    expect(d.kpis).toMatchObject({
      quoteCount: 4,
      totalQuoted: 180000,
      approvedValue: 100000,
      approvedCount: 1,
      rejectedCount: 1,
      openCount: 1,
      openValue: 30000,
      draftCount: 1,
      conversionRate: 0.5,
      ticketAverage: 100000
    });

    const thisMonth = todayISO().slice(0, 7);
    const monthBucket = d.monthly.find((m) => m.month === thisMonth);
    expect(monthBucket).toBeTruthy();
    expect(monthBucket.quoted).toBe(180000);
    expect(monthBucket.approved).toBe(100000);

    const statusMap = Object.fromEntries(d.byStatus.map((s) => [s.status, s]));
    expect(statusMap.aprovado).toMatchObject({ count: 1, value: 100000 });
    expect(statusMap.recusado).toMatchObject({ count: 1, value: 50000 });
    expect(statusMap.enviado).toMatchObject({ count: 1, value: 30000 });
    expect(statusMap.rascunho).toMatchObject({ count: 1, value: 20000 });
    expect(d.recent).toHaveLength(4);

    // Período curto não enxerga orçamentos antigos
    await createQuote(agent, {
      clientName: 'Antigo',
      date: addDaysISO(todayISO(), -200),
      validUntil: addDaysISO(todayISO(), -190)
    });
    const recentOnly = await agent.get('/api/dashboard?period=90');
    expect(recentOnly.body.kpis.quoteCount).toBe(4);
  });

  it('retorna métricas vazias sem orçamentos', async () => {
    const app = makeApp();
    const agent = await newUser(app, 'p@example.com');
    const res = await agent.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.kpis.quoteCount).toBe(0);
    expect(res.body.kpis.conversionRate).toBeNull();
    expect(res.body.kpis.ticketAverage).toBeNull();
    expect(res.body.monthly.length).toBeGreaterThan(0);
    expect(res.body.monthly.every((m) => m.quoted === 0 && m.approved === 0)).toBe(true);
  });
});

describe('exportação e importação', () => {
  it('exporta JSON/CSV e importa backup em outra conta', async () => {
    const app = makeApp();
    const a = await newUser(app, 'qa@example.com', { companyName: 'Empresa Teste' });
    await a.put('/api/settings').send({ cnpj: '00.000.000/0000-00' }).expect(200);
    await a.post('/api/catalog').send({ name: 'Calha', unit: 'm', price: 8500 }).expect(201);
    const q1 = await createQuote(a, { clientName: 'Cliente "Aspas"; Ponto' });
    await agent_status(a, q1.id, 'enviado');
    await createQuote(a, { clientName: 'Outro Cliente' });

    const json = await a.get('/api/export/json');
    expect(json.status).toBe(200);
    expect(json.headers['content-disposition']).toContain('faz-um-orcamento-backup-');
    expect(json.body.app).toBe('faz-um-orcamento-ai');
    expect(json.body.quotes).toHaveLength(2);
    expect(json.body.catalog).toHaveLength(1);
    expect(json.body.settings.companyName).toBe('Empresa Teste');

    const csv = await a.get('/api/export/csv');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-disposition']).toContain('orcamentos-');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('Numero;Status;Data;Validade;Cliente');
    expect(csv.text).toContain('"Cliente ""Aspas""; Ponto"');
    expect(csv.text).toContain('Enviado');

    const b = await newUser(app, 'qb@example.com');
    const imp = await b.post('/api/import/json').send(json.body);
    expect(imp.status).toBe(200);
    expect(imp.body).toMatchObject({ imported: 2, skipped: 0, catalogAdded: 1 });
    const listB = await b.get('/api/quotes');
    expect(listB.body.quotes.map((q) => q.number).sort()).toEqual(['ORC-0001', 'ORC-0002']);
    expect((await b.get('/api/catalog')).body.items).toHaveLength(1);

    // Reimportar renumera para não colidir
    const imp2 = await b.post('/api/import/json').send(json.body);
    expect(imp2.body.imported).toBe(2);
    expect(imp2.body.catalogAdded).toBe(0);
    const listB2 = await b.get('/api/quotes');
    expect(listB2.body.quotes).toHaveLength(4);
    expect(new Set(listB2.body.quotes.map((q) => q.number)).size).toBe(4);

    const invalid = await b.post('/api/import/json').send({ nada: true });
    expect(invalid.status).toBe(422);
  });
});

async function agent_status(agent, id, status) {
  const res = await agent.patch(`/api/quotes/${id}/status`).send({ status });
  expect(res.status).toBe(200);
}
