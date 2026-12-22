import { formatCents, formatCentsCompact } from '/shared/calc.js';
import { icon } from './ui.js';

/**
 * Gráficos SVG do painel.
 * Paleta validada (dataviz/validate_palette.js) sobre superfície #ffffff:
 *   --viz-1 (#257de0) e --viz-2 (#008a17) passam em contraste, banda de luminosidade,
 *   croma e separação para deuteranopia/protanopia/tritanopia.
 */
export const VIZ = {
  s1: '#257de0',
  s2: '#008a17',
  ink: '#191919',
  ink2: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  good: '#0aac23',
  warning: '#fbb315',
  critical: '#dc3c3d',
  neutral: '#94a3b8'
};

const NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function niceCeil(value) {
  if (!(value > 0)) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const f = value / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * base;
}

function barPath(x, yTop, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return [
    `M${x},${yTop + h}`,
    `L${x},${yTop + rr}`,
    `Q${x},${yTop} ${x + rr},${yTop}`,
    `L${x + w - rr},${yTop}`,
    `Q${x + w},${yTop} ${x + w},${yTop + rr}`,
    `L${x + w},${yTop + h}`,
    'Z'
  ].join(' ');
}

/* ------------------------------------------------------------------ */
/* Barras agrupadas: Orçado x Aprovado por mês                         */
/* ------------------------------------------------------------------ */

export function renderMonthlyBars(host, monthly) {
  host.replaceChildren();
  const data = Array.isArray(monthly) ? monthly : [];
  const hasData = data.some((d) => d.quoted > 0 || d.approved > 0);
  if (!hasData) {
    const empty = document.createElement('div');
    empty.className = 'chart-empty';
    empty.textContent = 'Sem orçamentos neste período.';
    host.appendChild(empty);
    return;
  }

  const W = Math.max(260, Math.floor(host.clientWidth || 560));
  const H = 268;
  const m = { top: 22, right: 6, bottom: 30, left: 60 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;
  const baseY = m.top + plotH;

  const maxVal = Math.max(...data.map((d) => Math.max(d.quoted, d.approved)), 0);
  const top = niceCeil(maxVal);
  const y = (v) => baseY - (v / top) * plotH;

  const svg = svgEl('svg', {
    class: 'viz-svg',
    width: W,
    height: H,
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': 'Gráfico de barras comparando valor orçado e valor aprovado por mês. Os valores também estão disponíveis na opção Ver tabela.'
  });

  // Gridlines + ticks do eixo Y (hairlines sólidas, recessivas)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * top);
  for (const t of ticks) {
    const ty = y(t);
    svg.appendChild(
      svgEl('line', {
        x1: m.left,
        x2: W - m.right,
        y1: ty,
        y2: ty,
        stroke: t === 0 ? VIZ.axis : VIZ.grid,
        'stroke-width': 1
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: m.left - 8,
          y: ty + 4,
          'text-anchor': 'end',
          fill: VIZ.ink2,
          'font-size': 11,
          style: 'font-variant-numeric: tabular-nums'
        },
        formatCentsCompact(t)
      )
    );
  }

  // Barras + áreas de hover
  const band = plotW / data.length;
  const groupW = Math.min(band * 0.68, 2 * 24 + 2);
  const barW = Math.max(3, (groupW - 2) / 2);
  const step = Math.max(1, Math.ceil(40 / band));

  data.forEach((d, i) => {
    const gx = m.left + i * band;
    const x0 = gx + (band - groupW) / 2;
    const series = [
      { key: 'quoted', label: 'Orçado', value: d.quoted || 0, x: x0, color: VIZ.s1 },
      { key: 'approved', label: 'Aprovado', value: d.approved || 0, x: x0 + barW + 2, color: VIZ.s2 }
    ];

    for (const s of series) {
      const rawH = (s.value / top) * plotH;
      const barH = s.value > 0 ? Math.max(1.5, rawH) : 0;
      const barId = `${i}-${s.key}`;

      if (barH > 0) {
        svg.appendChild(
          svgEl('path', {
            d: barPath(s.x, baseY - barH, barW, barH, Math.min(4, barW / 2)),
            fill: s.color,
            class: 'viz-bar',
            'data-bar-id': barId
          })
        );
      }

      const hit = svgEl('rect', {
        x: s.x - 1,
        y: m.top,
        width: Math.max(8, barW + 2),
        height: plotH,
        class: 'viz-hit',
        tabindex: 0,
        role: 'img',
        'aria-label': `${s.label} em ${d.label}: ${formatCents(s.value)}`
      });
      hit.dataset.tipValue = formatCents(s.value);
      hit.dataset.tipName = s.label;
      hit.dataset.tipMonth = d.label;
      hit.dataset.tipColor = s.color;
      hit.dataset.barId = barId;
      hit.dataset.barX = String(s.x + barW / 2);
      hit.dataset.barTop = String(baseY - barH);
      svg.appendChild(hit);
    }

    // Rótulos do eixo X (a partir do último, para garantir o mês mais recente)
    if ((data.length - 1 - i) % step === 0) {
      svg.appendChild(
        svgEl(
          'text',
          {
            x: gx + band / 2,
            y: baseY + 18,
            'text-anchor': 'middle',
            fill: VIZ.ink2,
            'font-size': 11,
            style: 'font-variant-numeric: tabular-nums'
          },
          d.label
        )
      );
    }
  });

  // Rótulo direto seletivo: valor aprovado do mês mais recente
  const lastIdx = data.length - 1;
  const last = data[lastIdx];
  if (last && last.approved > 0) {
    const lx = m.left + lastIdx * band + (band - groupW) / 2 + barW + 2 + barW / 2;
    const ly = y(last.approved) - 6;
    svg.appendChild(
      svgEl(
        'text',
        {
          x: Math.min(lx, W - 24),
          y: Math.max(ly, 12),
          'text-anchor': 'middle',
          fill: VIZ.ink2,
          'font-size': 10.5,
          'font-weight': 600
        },
        formatCentsCompact(last.approved)
      )
    );
  }

  host.appendChild(svg);

  // Camada de tooltip (valores primeiro, nome depois; DOM via textContent)
  const tip = document.createElement('div');
  tip.className = 'viz-tooltip';
  tip.setAttribute('role', 'presentation');
  host.appendChild(tip);

  const showTip = (hit, clientX, clientY) => {
    tip.replaceChildren();
    const val = document.createElement('span');
    val.className = 'viz-tip-value';
    val.textContent = hit.dataset.tipValue;
    const name = document.createElement('span');
    name.className = 'viz-tip-name';
    const key = document.createElement('span');
    key.className = 'viz-tip-key';
    key.style.background = hit.dataset.tipColor;
    name.append(key, document.createTextNode(`${hit.dataset.tipName} · ${hit.dataset.tipMonth}`));
    tip.append(val, name);
    tip.classList.add('is-visible');

    svg.querySelectorAll('.viz-bar').forEach((b) => {
      b.classList.toggle('is-dim', b.dataset.barId !== hit.dataset.barId);
    });

    const hostRect = host.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = clientX - hostRect.left;
    left = Math.min(Math.max(left, tw / 2 + 2), Math.max(tw / 2 + 2, host.clientWidth - tw / 2 - 2));
    let yPos = clientY - hostRect.top - 10;
    yPos = Math.max(yPos, th + 4);
    yPos = Math.min(yPos, H - 4);
    tip.style.left = `${left}px`;
    tip.style.top = `${yPos}px`;
  };

  const hideTip = () => {
    tip.classList.remove('is-visible');
    svg.querySelectorAll('.viz-bar').forEach((b) => b.classList.remove('is-dim'));
  };

  const focusTip = (hit) => {
    const hostRect = host.getBoundingClientRect();
    const cx = hostRect.left + Number(hit.dataset.barX || 0);
    const cy = hostRect.top + Number(hit.dataset.barTop || 0) + 2;
    showTip(hit, cx, cy);
  };

  svg.querySelectorAll('.viz-hit').forEach((hit) => {
    hit.addEventListener('pointerenter', (e) => showTip(hit, e.clientX, e.clientY));
    hit.addEventListener('pointermove', (e) => showTip(hit, e.clientX, e.clientY));
    hit.addEventListener('pointerleave', hideTip);
    hit.addEventListener('focus', () => focusTip(hit));
    hit.addEventListener('blur', hideTip);
  });
}

/* ------------------------------------------------------------------ */
/* Distribuição por status (barras horizontais com ícone + rótulo)     */
/* ------------------------------------------------------------------ */

const STATUS_META = {
  aprovado: { label: 'Aprovado', color: VIZ.good, soft: '#e7f7ea', ink: '#0a6b1c', icon: 'checkCircle' },
  enviado: { label: 'Enviado', color: VIZ.warning, soft: '#fef4dc', ink: '#8a5a00', icon: 'clock' },
  recusado: { label: 'Recusado', color: VIZ.critical, soft: '#fdecec', ink: '#a32424', icon: 'xCircle' },
  rascunho: { label: 'Rascunho', color: VIZ.neutral, soft: '#eef2f6', ink: '#475569', icon: 'edit' }
};

export function renderStatusBars(host, byStatus) {
  const rows = (Array.isArray(byStatus) ? byStatus : []).filter((r) => STATUS_META[r.status]);
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  if (!total) {
    host.innerHTML = '<div class="chart-empty">Sem orçamentos neste período.</div>';
    return;
  }
  const maxCount = Math.max(...rows.map((r) => r.count), 1);

  host.innerHTML = `<div class="status-rows">${rows
    .map((r) => {
      const meta = STATUS_META[r.status];
      const pct = Math.round((r.count / total) * 100);
      const width = r.count > 0 ? Math.max(2, (r.count / maxCount) * 100) : 0;
      const title = `${meta.label}: ${r.count} ${r.count === 1 ? 'orçamento' : 'orçamentos'} (${pct}%) · ${formatCents(r.value)}`;
      return `
        <div class="status-row" title="${title}">
          <div class="status-row-head">
            <span class="status-row-label">
              <span class="status-row-icon" style="background:${meta.soft};color:${meta.ink}">${icon(meta.icon, 13, 2.2)}</span>
              ${meta.label}
            </span>
            <span class="status-row-meta"><strong>${r.count}</strong> (${pct}%) · ${formatCents(r.value)}</span>
          </div>
          <div class="status-row-track" role="presentation">
            <span class="status-row-fill" style="width:${width}%;background:${meta.color}"></span>
          </div>
        </div>`;
    })
    .join('')}</div>
    <p class="status-legend-note">Percentual sobre os ${total} orçamentos do período (inclui rascunhos).</p>`;
}
