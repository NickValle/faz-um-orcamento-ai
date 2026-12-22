/**
 * Cria o banco de demonstração do Faz um Orçamento Aí com dados 100% fictícios:
 *   conta demo: demo@example.com / demo1234
 *   empresa: Construtora Exemplo (nome, CNPJ, endereço, contato e logo de exemplo)
 *   15 orçamentos espalhados pelos últimos meses (aprovados, recusados, enviados e rascunhos)
 *
 * Uso: npm run seed  (recria data/app.db e apaga os dados atuais!)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { hashPassword } from './auth.js';
import {
  ensureSettingsRow,
  saveSettings,
  createCatalogItem,
  createQuote,
  nowISO
} from './repo.js';
import { validateQuoteInput, addDaysISO, todayISO } from '../shared/calc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const dbPath = path.join(ROOT, 'data', 'app.db');

for (const suffix of ['', '-wal', '-shm']) {
  const file = dbPath + suffix;
  if (fs.existsSync(file)) fs.rmSync(file);
}

const db = openDb(dbPath);
const today = todayISO();
const ago = (days) => addDaysISO(today, -days);

/* ------------------------------ Usuário ------------------------------ */

const passwordHash = await hashPassword('demo1234');
const userInfo = db
  .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
  .run('Equipe Demo', 'demo@example.com', passwordHash, nowISO());
const userId = Number(userInfo.lastInsertRowid);

/* --------------------------- Dados da empresa ------------------------ */

const logoSrc = fs.readFileSync(path.join(__dirname, 'demo-logo.txt'), 'utf8').trim();
const logoDataUrl = logoSrc.startsWith('data:image/') ? logoSrc : `data:image/png;base64,${logoSrc}`;
ensureSettingsRow(db, userId);
const saved = saveSettings(db, userId, {
  companyName: 'Construtora Exemplo',
  cnpj: '00.000.000/0000-00',
  address: 'Avenida Exemplo, 1000\nSala 12, Centro, São Paulo - SP, 01000-000',
  phone: '(11) 90000-0000',
  email: 'contato@example.com',
  site: 'www.example.com',
  accentColor: '#1d4ed8',
  logoDataUrl,
  defaultValidityDays: 7,
  quotePrefix: 'ORC-',
  nextNumber: 1
});
if (!saved.ok) throw new Error(`Falha ao salvar configurações demo: ${JSON.stringify(saved.errors)}`);

/* ------------------------------- Catálogo ---------------------------- */

const catalogSeed = [
  ['Cobertura em policarbonato', 'm²', 18990],
  ['Cobertura em telha sanduíche', 'm²', 24990],
  ['Estrutura metálica galvanizada', 'm²', 32900],
  ['Esquadria de alumínio', 'm²', 58000],
  ['Porta de alumínio', 'un', 125000],
  ['Portão basculante', 'un', 289000],
  ['Calha em chapa galvanizada', 'm', 8500],
  ['Instalação e mão de obra', 'h', 9000],
  ['Manutenção preventiva de cobertura', 'serviço', 35000]
];

const catalog = new Map();
for (const [name, unit, price] of catalogSeed) {
  const res = createCatalogItem(db, userId, { name, unit, price });
  if (res.error) throw new Error(`Catálogo: ${JSON.stringify(res.errors)}`);
  catalog.set(name, { unit, price });
}

/* ---------------------------- Orçamentos demo ------------------------ */

const client = (name, phone, email, doc, address) => ({ name, phone, email, doc, address });

const quotesSeed = [
  {
    daysAgo: 200,
    client: client('Oficina Auto Center Norte', '(11) 90000-1001', 'cliente1001@example.com', '12.345.678/0001-90', 'Rua Exemplo, 21 - São Paulo/SP'),
    items: [
      ['Cobertura em telha sanduíche', 120],
      ['Estrutura metálica galvanizada', 120],
      ['Instalação e mão de obra', 32]
    ],
    status: 'aprovado',
    decidedAfter: 4,
    payment: '50% na aprovação + 50% na entrega',
    notes: 'Prazo de execução: 15 dias úteis após aprovação.'
  },
  {
    daysAgo: 150,
    client: client('Construtora Horizonte Ltda', '(11) 90000-1002', 'cliente1002@example.com', '23.456.789/0001-01', 'Rua Exemplo, 22 - São Paulo/SP'),
    items: [
      ['Cobertura em telha sanduíche', 86],
      ['Estrutura metálica galvanizada', 86],
      ['Calha em chapa galvanizada', 34],
      ['Instalação e mão de obra', 24]
    ],
    status: 'aprovado',
    decidedAfter: 3,
    discount: 85000,
    payment: '30% de entrada + 3x sem juros',
    notes: 'Inclui remoção da cobertura antiga e descarte.'
  },
  {
    daysAgo: 140,
    client: client('Maria de Fátima Sousa', '(11) 90000-1003', 'cliente1003@example.com', '123.456.789-00', 'Rua Exemplo, 23 - São Paulo/SP'),
    items: [
      ['Cobertura em policarbonato', 18],
      ['Instalação e mão de obra', 6]
    ],
    status: 'aprovado',
    decidedAfter: 1,
    payment: 'Pix à vista',
    notes: ''
  },
  {
    daysAgo: 120,
    client: client('Condomínio Jardim das Flores', '(11) 90000-1004', 'cliente1004@example.com', '34.567.890/0001-12', 'Rua Exemplo, 24 - São Paulo/SP'),
    items: [
      ['Portão basculante', 2],
      ['Calha em chapa galvanizada', 28],
      ['Instalação e mão de obra', 10]
    ],
    status: 'aprovado',
    decidedAfter: 5,
    payment: 'Boleto 30/60 dias',
    notes: 'Medidas confirmadas em visita técnica no local.'
  },
  {
    daysAgo: 95,
    client: client('Padaria Pão Dourado', '(11) 90000-1005', 'cliente1005@example.com', '45.678.901/0001-23', 'Rua Exemplo, 25 - São Paulo/SP'),
    items: [
      ['Esquadria de alumínio', 12],
      ['Porta de alumínio', 1],
      ['Instalação e mão de obra', 8]
    ],
    status: 'recusado',
    decidedAfter: 4,
    reason: 'Cliente optou por outro fornecedor com prazo menor.'
  },
  {
    daysAgo: 80,
    client: client('Carlos Eduardo Lima', '(11) 90000-1006', 'cliente1006@example.com', '234.567.890-11', 'Rua Exemplo, 26 - São Paulo/SP'),
    items: [
      ['Cobertura em policarbonato', 32],
      ['Estrutura metálica galvanizada', 32],
      ['Instalação e mão de obra', 10]
    ],
    status: 'aprovado',
    decidedAfter: 2,
    addition: 45000,
    payment: 'Cartão em até 6x',
    notes: 'Acréscimo referente à mão de obra extra para pintura da estrutura.'
  },
  {
    daysAgo: 65,
    client: client('Supermercado Bom Preço', '(11) 90000-1007', 'cliente1007@example.com', '56.789.012/0001-34', 'Rua Exemplo, 27 - São Paulo/SP'),
    items: [
      ['Cobertura em telha sanduíche', 140],
      ['Estrutura metálica galvanizada', 140],
      ['Calha em chapa galvanizada', 40],
      ['Instalação e mão de obra', 36]
    ],
    status: 'aprovado',
    decidedAfter: 6,
    discount: 150000,
    payment: '40% de entrada + 2x de R$ 25.000,00',
    notes: 'Execução aos domingos para não parar a operação do mercado.'
  },
  {
    daysAgo: 50,
    client: client('Ana Paula Rodrigues', '(11) 90000-1008', 'cliente1008@example.com', '345.678.901-22', 'Rua Exemplo, 28 - São Paulo/SP'),
    items: [
      ['Esquadria de alumínio', 9.5],
      ['Porta de alumínio', 1]
    ],
    status: 'recusado',
    decidedAfter: 7,
    reason: 'Orçamento acima do previsto pelo cliente.'
  },
  {
    daysAgo: 40,
    client: client('Escola Saber Mais', '(11) 90000-1009', 'cliente1009@example.com', '67.890.123/0001-45', 'Rua Exemplo, 29 - São Paulo/SP'),
    items: [
      ['Cobertura em policarbonato', 54],
      ['Estrutura metálica galvanizada', 54],
      ['Instalação e mão de obra', 16]
    ],
    status: 'aprovado',
    decidedAfter: 3,
    payment: 'Pix à vista com desconto negociado',
    notes: 'Cobertura da quadra poliesportiva.'
  },
  {
    daysAgo: 30,
    validDays: 15,
    client: client('Ricardo Almeida', '(11) 90000-1010', 'cliente1010@example.com', '456.789.012-33', 'Rua Exemplo, 30 - São Paulo/SP'),
    items: [
      ['Manutenção preventiva de cobertura', 1],
      ['Calha em chapa galvanizada', 18]
    ],
    status: 'enviado',
    payment: 'Pix ou dinheiro',
    notes: ''
  },
  {
    daysAgo: 12,
    validDays: 15,
    client: client('Clínica Vida Plena', '(11) 90000-1011', 'cliente1011@example.com', '78.901.234/0001-56', 'Rua Exemplo, 31 - São Paulo/SP'),
    items: [
      ['Cobertura em policarbonato', 22],
      ['Instalação e mão de obra', 8]
    ],
    status: 'enviado',
    payment: 'Boleto 15/30 dias',
    notes: 'Horário de execução restrito ao período da noite.'
  },
  {
    daysAgo: 6,
    validDays: 10,
    client: client('Fernanda Costa', '(11) 90000-1012', 'cliente1012@example.com', '567.890.123-44', 'Rua Exemplo, 32 - São Paulo/SP'),
    items: [
      ['Porta de alumínio', 1],
      ['Esquadria de alumínio', 6]
    ],
    status: 'enviado',
    payment: 'Cartão em até 3x',
    notes: ''
  },
  {
    daysAgo: 2,
    validDays: 7,
    client: client('João Batista Pereira', '(11) 90000-1013', 'cliente1013@example.com', '678.901.234-55', 'Rua Exemplo, 33 - São Paulo/SP'),
    items: [
      ['Cobertura em telha sanduíche', 40],
      ['Estrutura metálica galvanizada', 40],
      ['Instalação e mão de obra', 12]
    ],
    status: 'enviado',
    payment: '50% na aprovação + 50% na entrega',
    notes: ''
  },
  {
    daysAgo: 1,
    client: client('Luciana Martins', '(11) 90000-1014', 'cliente1014@example.com', '789.012.345-66', 'Rua Exemplo, 34 - São Paulo/SP'),
    items: [
      ['Esquadria de alumínio', 14],
      ['Instalação e mão de obra', 6]
    ],
    status: 'rascunho',
    payment: 'A combinar',
    notes: ''
  },
  {
    daysAgo: 0,
    client: client('Marcos Vinícius', '(11) 90000-1015', 'cliente1015@example.com', '890.123.456-77', 'Rua Exemplo, 35 - São Paulo/SP'),
    items: [['Cobertura em policarbonato', 25]],
    status: 'rascunho',
    payment: 'Pix',
    notes: 'Aguardando confirmação das medidas.'
  }
];

let created = 0;
const statusCount = { aprovado: 0, enviado: 0, recusado: 0, rascunho: 0 };

for (const spec of quotesSeed) {
  const date = ago(spec.daysAgo);
  const validUntil = addDaysISO(date, spec.validDays ?? 7);
  const items = spec.items.map(([name, quantity]) => {
    const c = catalog.get(name);
    if (!c) throw new Error(`Item fora do catálogo: ${name}`);
    return { description: name, unit: c.unit, quantity, unitPrice: c.price };
  });
  const v = validateQuoteInput(
    {
      date,
      validUntil,
      clientName: spec.client.name,
      clientPhone: spec.client.phone,
      clientEmail: spec.client.email,
      clientDoc: spec.client.doc,
      clientAddress: spec.client.address,
      paymentMethod: spec.payment || '',
      notes: spec.notes || '',
      items,
      addition: spec.addition || 0,
      discount: spec.discount || 0
    },
    { forSend: spec.status !== 'rascunho' }
  );
  if (!v.ok) throw new Error(`Orçamento de ${spec.client.name}: ${JSON.stringify(v.errors)}`);

  const opts = {
    status: spec.status,
    createdAt: `${date}T13:15:00.000Z`,
    note: spec.status === 'rascunho' ? 'Criação' : 'Enviado ao cliente'
  };
  if (spec.status === 'aprovado') opts.approvedAt = `${addDaysISO(date, spec.decidedAfter ?? 2)}T15:40:00.000Z`;
  if (spec.status === 'recusado') opts.rejectedAt = `${addDaysISO(date, spec.decidedAfter ?? 3)}T11:20:00.000Z`;

  const quote = createQuote(db, userId, v.value, opts);
  if (spec.status === 'recusado' && spec.reason) {
    db.prepare('UPDATE quotes SET rejection_reason = ? WHERE id = ?').run(spec.reason, quote.id);
  }
  created += 1;
  statusCount[spec.status] += 1;
}

console.log(`\n  Banco demo criado em ${path.relative(ROOT, dbPath)}`);
console.log('  Conta demo: demo@example.com  |  senha: demo1234');
console.log(`  ${created} orçamentos: ${statusCount.aprovado} aprovados, ${statusCount.enviado} enviados, ${statusCount.recusado} recusados, ${statusCount.rascunho} rascunhos`);
console.log('  Catálogo com ' + catalog.size + ' serviços de exemplo\n');

db.close();
