# Faz um Orçamento Aí

**Orçamentos profissionais em minutos, não em horas.**

Gerador de orçamentos completo: monte o orçamento com itens do seu catálogo, gere um PDF profissional com a sua marca, envie um link de aprovação com assinatura digital, acompanhe tudo em um painel de resultados e acesse de qualquer celular ou computador.

![Demonstração do Faz um Orçamento Aí](docs/demo.gif)

## A origem do projeto

O **Faz um Orçamento Aí** nasceu de uma necessidade real e bem específica: a empresa do meu pai, uma pequena empresa de coberturas e esquadrias, precisava montar orçamentos bonitos e mandar o PDF para os clientes sem sofrimento. O nome é uma brincadeira com o jeito que o pedido chegava: "faz um orçamento aí".

> "Meu pai tem 43 anos e não é familiarizado com tecnologia. O pedido era simples: tinha que ser **fácil de usar** e **bonito de enviar**."

A primeira versão era um HTML simples, focado só na empresa dele, com os dados da empresa fixos no código e um botão que gerava o PDF. Funcionava, mas era um projeto de uma empresa só.

Depois decidi transformar aquilo em um produto de verdade, que qualquer prestador de serviço pudesse usar: contas separadas, catálogo de serviços, histórico de orçamentos, link de aprovação online, painel de resultados e uma interface pensada para quem não é da área de tecnologia. Foi quando surgiu uma questão importante de segurança que virou parte da história do projeto.

### De ferramenta interna a portfólio: a limpeza dos dados reais

Como a primeira versão nasceu para a empresa do meu pai, ela continha dados reais fixos no código: razão social, CNPJ, endereço, telefone, e-mail e o logotipo, além de prints antigos com essas informações. Publicar isso como projeto de portfólio seria expor dados de uma empresa real.

Então, antes de abrir o projeto, fiz uma sanitização completa:

- **Dados fictícios no lugar dos reais:** o seed de demonstração agora usa uma empresa fictícia ("Construtora Exemplo"), com CNPJ, endereço, telefone e e-mail de exemplo (`example.com`), além de clientes e orçamentos inventados.
- **Logo real removido:** o logotipo da empresa foi substituído por um ícone genérico criado para a demonstração.
- **Arquivos legados apagados:** o HTML/JS antigo e os prints que continham dados da empresa foram removidos do projeto.
- **Histórico do Git recriado do zero:** o repositório publicado não tem os commits antigos; o histórico começa já na versão sanitizada.
- **Conta demo fictícia:** `demo@example.com` / `demo1234`, sem relação com nenhum dado real.

Hoje **nenhum dado real da empresa está neste repositório**. A história ficou registrada aqui porque aprender a identificar exposição de dados e corrigir o passado de um repositório é parte do que esse projeto representa.

---

## Funcionalidades

### Orçamentos

- Itens múltiplos com descrição, unidade, quantidade, valor unitário e total por linha.
- Catálogo de serviços com preço padrão: digitar o nome do item preenche unidade e preço sozinhos.
- Subtotal, acréscimo e desconto recalculados automaticamente (e sempre revalidados no servidor).
- Numeração automática com prefixo configurável (`ORC-0001`, `ORC-0002`...), com opção de número manual.
- Status do orçamento: rascunho, enviado, aprovado ou recusado, com destaque para orçamentos vencidos.
- Autopreenchimento de clientes recorrentes (nome, telefone, e-mail, documento e endereço).
- Rascunho local automático para não perder um orçamento novo se a página fechar.
- **Versionamento:** alterações feitas depois do envio viram uma nova versão (v2, v3...), com histórico e restauração de versões antigas.
- Duplicação de orçamento, busca por número ou cliente e filtro por status.

### PDF profissional

- Layout A4 gerado com jsPDF + AutoTable (bibliotecas locais, sem CDN).
- Cabeçalho com logo, dados da empresa e cor de destaque configurável.
- Tabela de itens com paginação automática (linhas não são cortadas entre páginas) e rodapé com "Página X de Y".
- Bloco de totais, forma de pagamento e observações.
- Campos de assinatura da empresa e do cliente, incluindo a assinatura digital desenhada na aprovação online.
- Pré-visualização A4 em tempo real enquanto o orçamento é digitado.

### Compartilhamento e aprovação online

- **WhatsApp:** abre a conversa com o cliente com mensagem pronta e link de aprovação.
- **E-mail:** envio opcional via SMTP (Nodemailer) com resumo do orçamento e link; sem SMTP configurado, o app oferece copiar o link.
- **Link público de aprovação** (`/aprovacao/:token`): o cliente abre no celular sem login, revisa o orçamento, assina na tela com o dedo ou mouse, e aprova ou recusa (com motivo opcional). Orçamentos vencidos não podem ser aprovados, e decisões duplicadas são bloqueadas.

### Painel de resultados

- Indicadores: total orçado, valor aprovado, taxa de conversão, ticket médio, valores em aberto e vencidos.
- Gráfico mensal de orçado x aprovado com tooltip e visão em tabela.
- Distribuição por status com quantidade, percentual e valor.
- Lista de orçamentos recentes e filtro de período (90 dias, 6 meses, 12 meses ou tudo).

### Empresa, catálogo e dados

- Configurações da empresa: logo (upload com redimensionamento automático no navegador), CNPJ, endereço, contato, site, cor de destaque, validade padrão, prefixo e próximo número.
- Catálogo de serviços com criar, editar e excluir.
- Backup: exportar tudo em JSON, exportar orçamentos em CSV (pronto para Excel) e importar backup JSON (com renumeração automática em caso de conflito).
- Conta demo pronta com 15 orçamentos e 9 serviços de exemplo.

### Experiência no navegador

- 100% web: funciona direto no navegador do celular ou do computador, sem instalação.
- Totalmente responsivo, de 320px a telas grandes: tabelas viram cartões no celular, editor com pré-visualização colapsável, menu lateral deslizante.
- Atalhos: `Ctrl+S` salva o orçamento; menu do app tem atalho direto para "Novo orçamento".

---

## Stack

| Camada | Tecnologia | Por quê |
| --- | --- | --- |
| Runtime | Node.js 22+ | `node:sqlite` nativo, sem dependências nativas para compilar |
| API | Express 5 | Leve, direto, fácil de ler e testar |
| Banco | SQLite (arquivo único) | Zero configuração, fácil de fazer backup e de rodar em qualquer lugar |
| Frontend | HTML + CSS próprio + JavaScript ES Modules | Sem framework e sem etapa de build: menos superfície de erro, carregamento rápido e deploy simples |
| PDF | jsPDF + jsPDF-AutoTable (arquivos locais) | Gera o PDF no próprio navegador, com controle total do layout |
| E-mail | Nodemailer (SMTP opcional) | Envio real quando configurado, com fallback amigável quando não |
| Testes | Vitest + Supertest | 45 testes de regras de negócio, API e e-mail |
| Qualidade | ESLint 9 + GitHub Actions | Lint e testes rodam a cada push e pull request |
| Infra | Dockerfile, `render.yaml`, `.env.example` | Deploy em qualquer lugar em poucos minutos |

---

## Como rodar

Pré-requisitos: **Node.js 22.13 ou superior** (testado no Node 26).

```bash
git clone https://github.com/NickValle/Faz-um-orcamento-ai.git
cd faz-um-orcamento-ai
npm install
npm run seed     # cria o banco de demonstração em data/app.db
npm start        # http://localhost:3000
```

Acesse `http://localhost:3000/entrar` e entre com a conta demo:

- **E-mail:** `demo@example.com`
- **Senha:** `demo1234`

> Todos os dados da conta demo são fictícios. O `npm run seed` recria `data/app.db` do zero.

### Scripts

| Comando | O que faz |
| --- | --- |
| `npm start` | Inicia o servidor |
| `npm run dev` | Inicia com recarga automática (watch) |
| `npm run seed` | Recria o banco de demonstração (apaga os dados atuais) |
| `npm test` | Roda os 45 testes (Vitest) |
| `npm run lint` | Roda o ESLint |
| `npm run icons` | Regenera o favicon do site |

---

## Decisões técnicas

- **Dinheiro em centavos inteiros.** Todos os valores trafegam e são calculados em centavos (`19990` = R$ 199,90), evitando erros de ponto flutuante. A conversão para reais acontece só na exibição.
- **Validação compartilhada entre servidor e navegador.** O módulo `shared/calc.js` é importado pelo servidor, pelo frontend e pelos testes. O servidor nunca confia nos totais enviados pelo cliente: recalcula tudo e devolve erros por campo (422).
- **Sem framework no frontend.** ES Modules nativos, design system em CSS próprio e nenhuma etapa de build. Isso deixa o app leve, fácil de hospedar em qualquer lugar e compatível com uma CSP restritiva (`script-src 'self'`), sem CDNs externos.
- **SQLite nativo do Node.** `node:sqlite` evita dependências nativas e mantém o deploy simples: o banco é um arquivo só. Transações usam `SAVEPOINT`, o que permite compor operações (por exemplo, criar orçamento + itens + snapshot da versão).
- **Versionamento por fingerprint.** Depois que um orçamento é enviado, qualquer mudança de conteúdo gera uma nova versão (snapshot em JSON). Salvar sem mudar nada não cria versão; restaurar uma versão antiga cria uma nova versão a partir dela, preservando o histórico.
- **PDF gerado no navegador.** Além de não custar processamento no servidor, os dados do orçamento não saem do dispositivo para gerar o PDF. A fonte padrão do jsPDF não suporta alguns caracteres Unicode, então valores e sinais são normalizados antes de serem escritos.
- **Gráficos em SVG feitos à mão.** Sem biblioteca de gráficos: eixo e gridlines em hairline, barras finas, tooltip acessível por teclado, visão em tabela para leitores de tela e uma paleta validada para daltonismo (azul `#257de0` para orçado e verde `#008a17` para aprovado, com contraste e separação verificadas para deuteranopia, protanopia e tritanopia).
- **Segurança por padrão em vez de biblioteca pesada.** Não há Helmet nem ORM: os headers de segurança são explícitos no Express, o banco usa consultas parametrizadas e a sessão é um token aleatório de 256 bits guardado em cookie `HttpOnly`.
- **Mensagens de erro em português e sem "stack trace".** Erros de validação retornam o campo e a mensagem; erros internos nunca expõem detalhes ao cliente.

---

## Segurança e privacidade

- **Senhas:** hash com `scrypt` (salt aleatório por usuário) e comparação em tempo constante.
- **Sessões:** token aleatório de 256 bits em cookie `HttpOnly` + `SameSite=Lax`, expiração de 30 dias, destruído no logout; `Secure` e `Strict-Transport-Security` automáticos quando a conexão é HTTPS.
- **CSRF:** além do `SameSite`, requisições de escrita em `/api` com `Origin` de outro host são recusadas (403).
- **CSP e headers:** `Content-Security-Policy` com `default-src 'self'` (sem scripts inline, sem CDN), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`.
- **XSS:** todo texto digitado pelo usuário passa por escape antes de entrar no HTML; tooltips e mensagens usam `textContent`.
- **SQL:** 100% das consultas são parametrizadas.
- **Link público de aprovação:** token aleatório de 128 bits; a API pública devolve apenas os dados necessários do orçamento (sem e-mail, telefone, documento ou endereço do cliente, e sem o token) e marca a página como `noindex`.
- **Validação de entrada:** limites de tamanho, tipos, datas de calendário reais, e-mail, quantidade, valor unitário, desconto maior que o total, número máximo de itens e de catálogo.
- **Upload de logo:** aceita apenas PNG, JPEG ou WebP em data URL com limite de tamanho, redimensionado no navegador; SVG e scripts não são aceitos.
- **Rate limiting:** em memória, nas rotas de autenticação e decisão pública.
- **Isolamento multiempresa:** toda consulta é filtrada pelo usuário da sessão; um usuário não enxerga, edita, duplica ou exclui nada de outro (retorna 404).
- **Dependências:** `npm audit` sem vulnerabilidades; nenhum script de terceiros carregado no navegador (jsPDF e AutoTable são servidos localmente).
- **LGPD por design:** cada conta controla seus próprios dados, pode exportá-los (JSON/CSV), importar backup e excluir orçamentos; a conta demo usa somente dados fictícios.
- **Dados reais fora do repositório:** como contado acima, os dados da empresa do meu pai foram removidos do código, das imagens e do histórico do Git.

---

## Responsividade e acessibilidade

- Layout testado de **320px a 1440px** em todas as telas (landing, login, painel, lista, editor, catálogo, configurações, aprovação pública e modais), sem rolagem horizontal.
- Tabelas viram cartões no celular; linhas de item do orçamento reorganizam os campos em grade; a pré-visualização fica colapsável; o menu lateral vira gaveta.
- Foco visível, `aria-label` em botões de ícone, `aria-pressed` nos filtros, contraste adequado e respeito a `prefers-reduced-motion`.
- Gráficos com alternativa em tabela e legenda; status sempre com ícone e rótulo, nunca só cor.

---

## API (resumo)

| Método e rota | Descrição |
| --- | --- |
| `POST /api/auth/register`, `login`, `logout`, `GET /api/auth/me` | Autenticação por sessão |
| `GET/POST /api/quotes`, `GET/PUT/DELETE /api/quotes/:id` | Orçamentos |
| `PATCH /api/quotes/:id/status` | Mudança de status |
| `POST /api/quotes/:id/duplicate` | Duplicar orçamento |
| `GET /api/quotes/:id/versions`, `POST /api/quotes/:id/versions/:v/restore` | Versões |
| `POST /api/quotes/:id/send` | Enviar por e-mail |
| `GET/POST/PUT/DELETE /api/catalog` | Catálogo |
| `GET/PUT /api/settings` | Dados da empresa |
| `GET /api/dashboard?period=90\|180\|365\|all` | Indicadores e séries do painel |
| `GET /api/export/json`, `GET /api/export/csv`, `POST /api/import/json` | Backup |
| `GET /api/public/quotes/:token`, `POST .../approve`, `POST .../reject` | Aprovação pública (sem login) |

---

## Roadmap

- [ ] Troca de senha e autenticação em dois fatores opcional
- [ ] Testes ponta a ponta (Playwright) no CI
- [ ] Aviso por e-mail quando o cliente aprovar ou recusar um orçamento
- [ ] Modelos de orçamento e itens favoritos
- [ ] Recorrência (orçamentos e contratos mensais)
- [ ] Backup automático do SQLite em deploy (ex.: Litestream)
- [ ] Suporte a múltiplas moedas e idiomas

---

## Autor

Feito por **Nick Valle** ([@NickValle](https://github.com/NickValle)) como projeto de portfólio e, antes de tudo, para resolver um problema real do meu pai.

Se esse projeto te ajudou de alguma forma ou você tem sugestões, fique à vontade para abrir uma issue.

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE) para mais detalhes.
