import { api } from '../api.js';
import { formatCents, formatDateBR } from '/shared/calc.js';
import { icon, esc, debounce, statusBadge } from '../ui.js';
import { renderMonthlyBars, renderStatusBars, VIZ } from '../charts.js';

const PERIODS = [
  { key: '90', label: 'Últimos 90 dias' },
  { key: '180', label: '6 meses' },
  { key: '365', label: '12 meses' },
  { key: 'all', label: 'Tudo' }
];

let currentPeriod = '180';

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function formatPercent(rate) {
  if (rate == null) return '-';
  return `${(rate * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function monthlyTableHtml(rows) {
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>Mês</th><th class="num">Orçado</th><th class="num">Aprovado</th></tr></thead>
    <tbody>${rows
      .map(
        (r) =>
          `<tr><td>${esc(r.label)}</td><td class="num">${formatCents(r.quoted)}</td><td class="num">${formatCents(r.approved)}</td></tr>`
      )
      .join('')}</tbody>
  </table></div>`;
}

function recentTableHtml(recent) {
  if (!recent.length) {
    return `<div class="chart-empty">Nenhum orçamento neste período.</div>`;
  }
  return `<div class="table-wrap"><table class="table table--cards">
    <thead><tr><th>Número</th><th>Cliente</th><th>Data</th><th class="num">Total</th><th>Status</th></tr></thead>
    <tbody>${recent
      .map(
        (q) => `<tr class="clickable-row" data-id="${q.id}" tabindex="0">
          <td data-label="Número"><span class="cell-strong">${esc(q.number)}</span>${q.version > 1 ? ` <span class="badge badge--version">v${q.version}</span>` : ''}</td>
          <td data-label="Cliente">${esc(q.clientName || '-')}</td>
          <td data-label="Data">${formatDateBR(q.date)}</td>
          <td data-label="Total" class="num cell-strong">${formatCents(q.total)}</td>
          <td data-label="Status">${statusBadge(q.status, { expired: q.expired })}</td>
        </tr>`
      )
      .join('')}</tbody>
  </table></div>`;
}

export async function render(container, ctx) {
  const root = document.createElement('div');
  container.replaceChildren(root);
  let disposed = false;
  let data = null;
  let showTable = false;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Painel</h1>
        <p class="page-sub">Visão geral dos seus orçamentos e resultados.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn--primary" href="#/orcamento/novo" data-link>${icon('plus', 16)}Novo orçamento</a>
      </div>
    </div>
    <div class="dash-filter" role="group" aria-label="Período">
      <span class="dash-filter-label">Período:</span>
      ${PERIODS.map(
        (p) =>
          `<button type="button" class="chip ${p.key === currentPeriod ? 'is-active' : ''}" data-period="${p.key}" aria-pressed="${p.key === currentPeriod}">${p.label}</button>`
      ).join('')}
    </div>
    <div id="dash-content"><div class="chart-empty">Carregando painel…</div></div>`;

  const content = root.querySelector('#dash-content');
  const filterEl = root.querySelector('.dash-filter');

  function updateChips() {
    filterEl.querySelectorAll('[data-period]').forEach((btn) => {
      const active = btn.dataset.period === currentPeriod;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function kpiHtml(k) {
    const nonDraft = k.quoteCount - k.draftCount;
    const decided = k.approvedCount + k.rejectedCount;
    const cards = [
      {
        label: 'Total orçado',
        icon: 'trendingUp',
        tone: 'blue',
        value: formatCents(k.totalQuoted),
        sub: plural(nonDraft, 'orçamento no período', 'orçamentos no período')
      },
      {
        label: 'Valor aprovado',
        icon: 'checkCircle',
        tone: 'green',
        value: formatCents(k.approvedValue),
        sub: plural(k.approvedCount, 'aprovado', 'aprovados')
      },
      {
        label: 'Taxa de conversão',
        icon: 'percent',
        tone: 'violet',
        value: formatPercent(k.conversionRate),
        sub: decided ? `${k.approvedCount} de ${decided} decididos` : 'Nenhum orçamento decidido ainda'
      },
      {
        label: 'Ticket médio',
        icon: 'wallet',
        tone: 'amber',
        value: k.ticketAverage != null ? formatCents(k.ticketAverage) : '-',
        sub: 'por orçamento aprovado'
      }
    ];
    return `<div class="kpi-grid">${cards
      .map(
        (c) => `<div class="kpi">
          <div class="kpi-label"><span class="kpi-icon kpi-icon--${c.tone}">${icon(c.icon, 15, 2)}</span>${c.label}</div>
          <div class="kpi-value">${c.value}</div>
          <div class="kpi-sub">${esc(c.sub)}</div>
        </div>`
      )
      .join('')}</div>`;
  }

  function noteHtml(k) {
    const parts = [];
    if (k.openCount > 0) {
      parts.push(
        `<span class="dash-note-item">${icon('clock', 15)}<span>Em aberto: <strong>${formatCents(k.openValue)}</strong> em ${plural(k.openCount, 'orçamento', 'orçamentos')}</span></span>`
      );
    } else {
      parts.push(
        `<span class="dash-note-item">${icon('checkCircle', 15)}<span>Nenhum orçamento aguardando resposta.</span></span>`
      );
    }
    if (k.expiredCount > 0) {
      parts.push(
        `<span class="dash-note-sep" aria-hidden="true">·</span><span class="dash-note-item" style="color:var(--warning-ink)">${icon('alert', 14)}<span>${plural(k.expiredCount, 'vencido', 'vencidos')}</span></span>`
      );
    }
    return `<div class="dash-note">${parts.join('')}</div>`;
  }

  function drawMonthly() {
    const chartEl = content.querySelector('#monthly-chart');
    const tableEl = content.querySelector('#monthly-table');
    const toggleBtn = content.querySelector('#toggle-monthly');
    if (!chartEl || !tableEl || !data) return;
    if (showTable) {
      chartEl.classList.add('hidden');
      tableEl.classList.remove('hidden');
      tableEl.innerHTML = monthlyTableHtml(data.monthly);
      toggleBtn.textContent = 'Ver gráfico';
    } else {
      tableEl.classList.add('hidden');
      chartEl.classList.remove('hidden');
      renderMonthlyBars(chartEl, data.monthly);
      toggleBtn.textContent = 'Ver tabela';
    }
  }

  function renderContent() {
    const k = data.kpis;
    content.innerHTML = `
      ${kpiHtml(k)}
      ${noteHtml(k)}
      <div class="charts-grid">
        <section class="card chart-card">
          <div class="chart-head">
            <div>
              <h2 class="card-title">Orçado x aprovado por mês</h2>
              <div class="legend" aria-label="Legenda">
                <span class="legend-item"><span class="legend-swatch" style="background:${VIZ.s1}"></span>Orçado</span>
                <span class="legend-item"><span class="legend-swatch" style="background:${VIZ.s2}"></span>Aprovado</span>
              </div>
            </div>
            <button type="button" class="link-btn" id="toggle-monthly">Ver tabela</button>
          </div>
          <div id="monthly-chart" class="viz-host"></div>
          <div id="monthly-table" class="viz-table-wrap hidden"></div>
        </section>
        <section class="card chart-card">
          <div class="chart-head">
            <div>
              <h2 class="card-title">Orçamentos por status</h2>
              <p class="card-sub">Quantidade, participação e valor no período</p>
            </div>
          </div>
          <div id="status-chart"></div>
        </section>
      </div>
      <section class="card card-pad" style="margin-top:14px">
        <div class="card-head">
          <div>
            <h2 class="card-title">Orçamentos recentes</h2>
            <p class="card-sub">Últimas movimentações do período</p>
          </div>
          <a href="#/orcamentos" data-link class="btn btn--ghost btn--sm">Ver todos ${icon('arrowRight', 14)}</a>
        </div>
        ${recentTableHtml(data.recent || [])}
      </section>`;

    if (showTable) showTable = false;
    drawMonthly();
    renderStatusBars(content.querySelector('#status-chart'), data.byStatus);
  }

  async function load(initial) {
    if (!initial) content.classList.add('is-loading');
    try {
      const res = await api.get(`/api/dashboard?period=${encodeURIComponent(currentPeriod)}`);
      if (disposed) return;
      data = res;
      renderContent();
    } catch (err) {
      if (disposed || err.status === 401) return;
      content.innerHTML = `<div class="card card-pad"><div class="alert alert--danger">${icon('alert', 18)}<div>Não foi possível carregar o painel: ${esc(err.message)}</div></div></div>`;
    } finally {
      content.classList.remove('is-loading');
    }
  }

  filterEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    const key = btn.dataset.period;
    if (key === currentPeriod) return;
    currentPeriod = key;
    updateChips();
    load(false);
  });

  content.addEventListener('click', (e) => {
    const toggle = e.target.closest('#toggle-monthly');
    if (toggle) {
      showTable = !showTable;
      drawMonthly();
      return;
    }
    const row = e.target.closest('tr.clickable-row');
    if (row && row.dataset.id && !e.target.closest('a, button')) {
      ctx.navigate(`#/orcamento/${row.dataset.id}`);
    }
  });

  content.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('tr.clickable-row');
    if (row && e.target === row && row.dataset.id) {
      e.preventDefault();
      ctx.navigate(`#/orcamento/${row.dataset.id}`);
    }
  });

  const onResize = debounce(() => {
    if (disposed || !data || showTable) return;
    const chartEl = content.querySelector('#monthly-chart');
    if (chartEl && !chartEl.classList.contains('hidden')) renderMonthlyBars(chartEl, data.monthly);
  }, 160);
  window.addEventListener('resize', onResize);

  await load(true);

  return () => {
    disposed = true;
    window.removeEventListener('resize', onResize);
  };
}
