import { Router } from 'express';
import { STATUS, STATUS_LIST, addDaysISO, todayISO, isQuoteExpired } from '../../shared/calc.js';
import { mapQuoteSummary } from '../repo.js';

const PERIOD_DAYS = { 90: 90, 180: 180, 365: 365, all: null };
const MONTHS_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MAX_MONTHS = 24;

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS_PT[m - 1]}/${String(y).slice(2)}`;
}

function buildMonthKeys(startKey, endKey) {
  const keys = [];
  let [y, m] = startKey.split('-').map(Number);
  const [ey, em] = endKey.split('-').map(Number);
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 600) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return keys.slice(-MAX_MONTHS);
}

export function dashboardRoutes(db) {
  const router = Router();

  router.get('/dashboard', (req, res) => {
    const rawPeriod = String(req.query.period ?? '180');
    const period = Object.hasOwn(PERIOD_DAYS, rawPeriod) ? rawPeriod : '180';
    const days = PERIOD_DAYS[period];
    const today = todayISO();
    const from = days ? addDaysISO(today, -(days - 1)) : null;

    const rows = from
      ? db
          .prepare('SELECT date, status, total, valid_until FROM quotes WHERE user_id = ? AND date >= ?')
          .all(req.user.id, from)
      : db.prepare('SELECT date, status, total, valid_until FROM quotes WHERE user_id = ?').all(req.user.id);

    const kpis = {
      quoteCount: rows.length,
      totalQuoted: 0,
      approvedCount: 0,
      approvedValue: 0,
      rejectedCount: 0,
      openCount: 0,
      openValue: 0,
      expiredCount: 0,
      draftCount: 0,
      conversionRate: null,
      ticketAverage: null
    };
    const byStatusMap = Object.fromEntries(
      STATUS_LIST.map((s) => [s, { status: s, count: 0, value: 0 }])
    );

    for (const r of rows) {
      const bucket = byStatusMap[r.status] || (byStatusMap[r.status] = { status: r.status, count: 0, value: 0 });
      bucket.count += 1;
      bucket.value += r.total;
      if (r.status === STATUS.RASCUNHO) {
        kpis.draftCount += 1;
      } else {
        kpis.totalQuoted += r.total;
      }
      if (r.status === STATUS.APROVADO) {
        kpis.approvedCount += 1;
        kpis.approvedValue += r.total;
      } else if (r.status === STATUS.RECUSADO) {
        kpis.rejectedCount += 1;
      } else if (r.status === STATUS.ENVIADO) {
        kpis.openCount += 1;
        kpis.openValue += r.total;
        if (isQuoteExpired(r.valid_until, r.status, today)) kpis.expiredCount += 1;
      }
    }
    const decided = kpis.approvedCount + kpis.rejectedCount;
    kpis.conversionRate = decided ? kpis.approvedCount / decided : null;
    kpis.ticketAverage = kpis.approvedCount ? Math.round(kpis.approvedValue / kpis.approvedCount) : null;

    // Série mensal (orçado x aprovado)
    const endKey = today.slice(0, 7);
    let startKey;
    if (from) {
      startKey = from.slice(0, 7);
    } else {
      const dates = rows.map((r) => r.date).filter(Boolean).sort();
      startKey = dates[0] ? dates[0].slice(0, 7) : endKey;
    }
    if (startKey > endKey) startKey = endKey;

    const monthKeys = buildMonthKeys(startKey, endKey);
    const monthMap = new Map(monthKeys.map((k) => [k, { month: k, label: monthLabel(k), quoted: 0, approved: 0 }]));
    for (const r of rows) {
      const bucket = monthMap.get(String(r.date).slice(0, 7));
      if (!bucket) continue;
      if (r.status !== STATUS.RASCUNHO) bucket.quoted += r.total;
      if (r.status === STATUS.APROVADO) bucket.approved += r.total;
    }
    const monthly = monthKeys.map((k) => monthMap.get(k));

    const byStatus = [STATUS.APROVADO, STATUS.ENVIADO, STATUS.RECUSADO, STATUS.RASCUNHO].map(
      (s) => byStatusMap[s]
    );

    const recentRows = from
      ? db
          .prepare(
            'SELECT * FROM quotes WHERE user_id = ? AND date >= ? ORDER BY updated_at DESC, id DESC LIMIT 6'
          )
          .all(req.user.id, from)
      : db
          .prepare('SELECT * FROM quotes WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 6')
          .all(req.user.id);

    res.json({
      period,
      from,
      to: today,
      kpis,
      monthly,
      byStatus,
      recent: recentRows.map(mapQuoteSummary)
    });
  });

  return router;
}
