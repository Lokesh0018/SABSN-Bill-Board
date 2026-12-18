/** Shop settings (owner) + reports + backup + dashboard + menu badges. (Port of settings.php) */
import mysql from 'mysql2';
import {
  audit, begin, beginSnapshot, body, commit, date, fail, kvRead, needOwner, out, q, qr, qs, rollback, sendRaw,
  shopFileName, shopId, strOf, strtotime, today, vDate, vGstin, vInt, vStr, vText,
} from '../core.js';
import { publicSettings } from './auth.js';
import { duesByCustomer } from './bills.js';

export async function rSettingsSave() {
  const o = await needOwner();
  const b = body();
  const d = [
    vStr(b.shop_name ?? '', 'Shop name', 120, true),
    vStr(b.tagline ?? '', 'Tagline', 160),
    vStr(b.bill_header ?? '', 'Top line on the bill', 60),
    vStr(b.address ?? '', 'Address', 255),
    vStr(b.phone1 ?? '', 'Phone 1', 20),
    vStr(b.phone2 ?? '', 'Phone 2', 20),
    vGstin(b.gstin ?? ''),
    vStr(b.jurisdiction ?? '', 'Jurisdiction', 80),
    vText(b.terms ?? '', 'Terms', 2000),
  ];
  const gstin = d[6];
  const next = vInt(b.next_bill_no ?? null, 'Next bill number', 1, 99999999);
  // GST type follows the GSTIN at once: no GSTIN = no GST (plain BILL); a GSTIN = composition unless the owner picked regular
  let scheme = ['none', 'composition', 'regular'].includes(b.gst_scheme) ? b.gst_scheme : null;
  scheme = gstin === '' ? 'none' : (scheme === null || scheme === 'none' ? String((await q('SELECT gst_scheme FROM {settings} WHERE id = 1')).col || 'composition') : scheme);
  if (scheme === 'none' && gstin !== '') scheme = 'composition';
  await begin();
  const cur = (await q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')).col;
  const max = Number((await q('SELECT COALESCE(MAX(bill_no), 0) FROM {bills}')).col);
  if (next <= max) { await rollback(); fail(`Next bill number must be more than ${max} (the last bill).`); }
  await q('UPDATE {settings} SET shop_name=?, tagline=?, bill_header=?, address=?, phone1=?, phone2=?, gstin=?, jurisdiction=?, terms=?, next_bill_no=?, gst_scheme=? WHERE id = 1',
    [...d, next, scheme]);
  await commit();
  await audit(Number(o.id), 'settings_save', Number(cur) !== next ? `next_bill_no ${cur} → ${next}` : '');
  out({ ok: true, settings: await publicSettings() });
}

/* ---------------- date filters (shared by bills + reports) ---------------- */
export function dateRange() {
  const f = strOf(qs('f') ?? 'today', 'Filter');
  const t = today();
  switch (f) {
    case 'today': return [t, t];
    case 'month': return [date('Y-m-01'), t];
    case 'last': return [date('Y-m-01', strtotime('first day of last month')), date('Y-m-t', strtotime('last day of last month'))];
    case 'all': return ['2000-01-01', '2999-12-31'];
    case 'range': {
      const a = vDate(qs('from') ?? '', 'From date'), z = vDate(qs('to') ?? '', 'To date');
      if (a > z) fail('From date is after To date');
      return [a, z];
    }
    default: fail('Unknown filter');
  }
}

const nums = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v) + 0]));
const ts = ymd => strtotime(ymd);

export async function rReports() {
  await needOwner();
  let [from, to] = dateRange();
  if ((qs('f') ?? '') === 'all') {   // "All" = from the first bill to today (keeps the trend chart sensible)
    const first = (await q("SELECT MIN(bill_date) FROM {bills} WHERE status='ok'")).col;
    const last = String((await q("SELECT COALESCE(MAX(bill_date),'') FROM {bills}")).col ?? '');
    [from, to] = [first || today(), today() > last ? today() : last];
  }
  const R = [from, to];
  const summary = async (a, z) => nums((await qr(`SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(items_count),0) pcs, COALESCE(MAX(total),0) biggest,
                   COALESCE(SUM(CASE WHEN paid_by='Cash' THEN total WHEN advance_by='Cash' THEN advance END),0) cash, COALESCE(SUM(CASE WHEN paid_by='UPI' THEN total WHEN advance_by='UPI' THEN advance END),0) upi,
                   COALESCE(SUM(CASE WHEN paid_by='Cash' THEN 1 END),0) cash_bills, COALESCE(SUM(CASE WHEN paid_by='UPI' THEN 1 END),0) upi_bills,
                   COALESCE(SUM(CASE WHEN paid_by='Later' THEN total - advance END),0) later, COALESCE(SUM(CASE WHEN paid_by='Later' THEN 1 END),0) later_bills,
                   COUNT(DISTINCT customer_id) customers
            FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ?`, [a, z])).row);

  // previous period of the same length (for the ▲/▼ change on the cards)
  const len = Math.trunc((ts(to) - ts(from)) / 86400) + 1;
  const isAll = (qs('f') ?? '') === 'all';
  const pTo = date('Y-m-d', strtotime(`${from} -1 day`)), pFrom = date('Y-m-d', strtotime(`${from} -${len} days`));
  // trend: every day (empty days = 0) for up to 62 days, otherwise by month
  const byMonth = len > 62;

  // every query is independent: run them all at once, each on its own connection
  const [sum, prevSum, rows, cats, top, hours, week, newCust, walkin, topCust, canc, big, best] = await Promise.all([
    summary(from, to),
    isAll ? null : summary(pFrom, pTo),
    qr(byMonth
      ? "SELECT DATE_FORMAT(bill_date,'%Y-%m') k, SUM(total) t, COUNT(*) n FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY k"
      : "SELECT bill_date k, SUM(total) t, COUNT(*) n FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY k", R).then(r => r.rows),
    // category of each line: its product, or (lines typed by name have no product id) the first product with that name — joins, not 2 lookups per line
    qr(`SELECT COALESCE(c.name, c2.name, 'Other') name, SUM(i.amount) amount, SUM(i.qty) qty
          FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
          LEFT JOIN {products} p ON p.id = i.product_id
          LEFT JOIN {categories} c ON c.id = p.category_id
          LEFT JOIN (SELECT name, MIN(id) id FROM {products} GROUP BY name) pn ON i.product_id IS NULL AND pn.name = i.name
          LEFT JOIN {products} p2 ON p2.id = pn.id
          LEFT JOIN {categories} c2 ON c2.id = p2.category_id
         WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ?
         GROUP BY name ORDER BY amount DESC`, R).then(r => r.rows),
    qr(`SELECT i.name, SUM(i.qty) qty, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
         WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY i.name ORDER BY amount DESC LIMIT 8`, R).then(r => r.rows),
    qr("SELECT HOUR(bill_time) h, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY h", R).then(r => r.rows),
    qr("SELECT DAYOFWEEK(bill_date) w, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY w", R).then(r => r.rows),
    qr(`SELECT COUNT(*) FROM (SELECT customer_id FROM {bills} WHERE status='ok' AND customer_id IS NOT NULL
         GROUP BY customer_id HAVING MIN(bill_date) BETWEEN ? AND ?) x`, R).then(r => Number(r.col)),
    qr("SELECT COUNT(*) FROM {bills} WHERE status='ok' AND customer_phone='' AND bill_date BETWEEN ? AND ?", R).then(r => Number(r.col)),
    qr(`SELECT MAX(customer_name) name, customer_phone phone, COUNT(*) bills, SUM(total) amount FROM {bills}
         WHERE status='ok' AND customer_phone<>'' AND bill_date BETWEEN ? AND ? GROUP BY customer_phone ORDER BY amount DESC LIMIT 5`, R).then(r => r.rows),
    qr("SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM {bills} WHERE status='cancelled' AND bill_date BETWEEN ? AND ?", R).then(r => r.row),
    qr("SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, customer_name, total FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? ORDER BY total DESC, bill_no LIMIT 1", R).then(r => r.row),
    qr("SELECT bill_date d, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY bill_date ORDER BY t DESC LIMIT 1", R).then(r => r.row),
  ]);
  const prev = prevSum ? { ...prevSum, from: pFrom, to: pTo } : null;
  const got = {}; for (const r of rows) got[r.k] = [Number(r.t), Number(r.n)];
  const trend = [];
  for (let d = ts(from); d <= ts(to); d = byMonth ? strtotime(date('Y-m-01', d) + ' +1 month') : strtotime(date('Y-m-d', d) + ' +1 day')) {
    const k = byMonth ? date('Y-m', d) : date('Y-m-d', d);
    trend.push({ k, t: got[k]?.[0] ?? 0, n: got[k]?.[1] ?? 0 });
    if (trend.length > 400) break;
  }

  const num = (list, ints, floats) => list.map(r => { const x = { ...r }; for (const k of ints) x[k] = Math.trunc(Number(x[k])); for (const k of floats) x[k] = Number(x[k]); return x; });
  out({
    from, to, days: len, by_month: byMonth, summary: sum, prev, trend,
    cats: num(cats, [], ['qty', 'amount']), top: num(top, [], ['qty', 'amount']),   // qty can be 2.5 (kg)
    hours: num(hours, ['h', 'n'], ['t']), week: num(week, ['w', 'n'], ['t']),
    customers: { unique: sum.customers, new: newCust, returning: Math.max(0, sum.customers - newCust), walkin },
    top_customers: num(topCust, ['bills'], ['amount']),
    cancelled: { n: Number(canc.n), t: Number(canc.t) },
    biggest: big ? { no: String(big.bill_no), name: big.customer_name, t: Number(big.total) } : null,
    best_day: best ? { d: best.d, t: Number(best.t) } : null,
  });
}

/** Full backup of this shop's tables as SQL (passwords left out). */
export async function rBackup() {
  const o = await needOwner();
  await audit(Number(o.id), 'backup');
  const tables = ['settings', 'users', 'categories', 'products', 'customers', 'bills', 'bill_items', 'bill_revisions', 'dues_payments', 'gst_numbers', 'plan_payments'];
  const parts = [`-- SABSN Billing backup ${date('c')}\n-- Restore: mysql <database> < this file (or phpMyAdmin → Import), then: npm run set-login\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n`];
  // every table read at the SAME moment: a bill saved while the backup runs is either fully in it or not at all
  await beginSnapshot();
  try {
    for (const t of tables) {
      parts.push(`\nDELETE FROM \`${t}\`;\n`);
      for (const r of (await q(`SELECT * FROM {${t}}`)).rows) {
        if (t === 'users') r.password_hash = '!';   // passwords are never put in a backup file (nobody can log in with '!')
        const vals = Object.values(r).map(v => (v === null ? 'NULL' : mysql.escape(String(v))));
        parts.push(`INSERT INTO \`${t}\` (\`${Object.keys(r).join('`,`')}\`) VALUES (${vals.join(',')});\n`);
      }
    }
  } finally { await commit(); }
  parts.push('SET FOREIGN_KEY_CHECKS=1;\n');
  sendRaw(Buffer.from(parts.join(''), 'utf8'), 'application/sql; charset=utf-8', { filename: `${await shopFileName()}-Backup-${date('d-M-Y-His')}.sql` });
}

/* ---------------- Dashboard (home screen after login): today, 14-day trend, month, latest bills, money to collect ---------------- */
export async function rDashboard() {
  await needOwner();
  const t = today();
  const span = async (a, z) => nums((await qr(`SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(items_count),0) pcs,
          COALESCE(SUM(CASE WHEN paid_by='Cash' THEN total WHEN advance_by='Cash' THEN advance END),0) cash,
          COALESCE(SUM(CASE WHEN paid_by='UPI' THEN total WHEN advance_by='UPI' THEN advance END),0) upi,
          COALESCE(SUM(CASE WHEN paid_by='Later' THEN total - advance END),0) later
      FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ?`, [a, z])).row);
  const from14 = date('Y-m-d', strtotime('-13 days'));   // 14 days, empty days = 0
  const yday = date('Y-m-d', strtotime('-1 day'));
  // this month vs the same days of last month
  const lmFrom = date('Y-m-01', strtotime('first day of last month'));
  const lmEnd = date('Y-m-t', strtotime(lmFrom));
  const lmTo = lmFrom.slice(0, 8) + date('d') <= lmEnd ? lmFrom.slice(0, 8) + date('d') : lmEnd;

  // independent reads, all at once
  const [today_, yesterday, month, lastMonth, days, recent, dueSum, dueTop] = await Promise.all([
    span(t, t), span(yday, yday), span(date('Y-m-01'), t), span(lmFrom, lmTo),
    qr("SELECT bill_date k, SUM(total) t, COUNT(*) n FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY k", [from14, t]).then(r => r.rows),
    qr('SELECT id, bill_no, sl_no, bill_date, bill_time, customer_name, total, items_count, paid_by, kind, status FROM {bills} ORDER BY id DESC LIMIT 8').then(r => r.rows),
    // money to collect: totals and the top 5 straight from customers.due_paise (indexed), not every customer into memory
    qr('SELECT COUNT(*) n, COALESCE(SUM(due_paise), 0) t FROM {customers} WHERE due_paise > 0').then(r => r.row),
    qr('SELECT id, name, phone, due_paise FROM {customers} WHERE due_paise > 0 ORDER BY due_paise DESC LIMIT 5').then(r => r.rows),
  ]);
  const got = {}; for (const r of days) got[r.k] = [Number(r.t), Number(r.n)];
  const trend = [];
  for (let d = strtotime(from14); d <= strtotime(t); d = strtotime(date('Y-m-d', d) + ' +1 day')) { const k = date('Y-m-d', d); trend.push({ k, t: got[k]?.[0] ?? 0, n: got[k]?.[1] ?? 0 }); }
  out({
    today: today_, yesterday, month, last_month: lastMonth,
    trend,
    recent: recent.map(r => ({ id: Number(r.id), bill_no: Number(r.bill_no), sl_no: String(r.sl_no), date: r.bill_date, time: String(r.bill_time).slice(0, 5),
      customer: String(r.customer_name), total: Number(r.total), items: Number(r.items_count), paid_by: r.paid_by, kind: r.kind, status: r.status })),
    dues: {
      total: Number(dueSum.t) / 100, customers: Number(dueSum.n),
      top: dueTop.map(c => ({ id: Number(c.id), name: String(c.name || 'Customer'), phone: String(c.phone || ''), due: Number(c.due_paise) / 100 })),
    },
  });
}

/* ---------------- small red numbers on the menu: "something inside needs you" ---------------- */
export async function rBadges() {
  await needOwner();
  const seen = Number((await kvRead('dues_seen_' + shopId())) ?? 0);   // new Pay later customers since the owner last opened Pay later
  const fresh = (await q("SELECT DISTINCT customer_id FROM {bills} WHERE paid_by = 'Later' AND status = 'ok' AND customer_id IS NOT NULL AND id > ?", [seen])).cols.map(Number);
  const dues = Object.values(await duesByCustomer(fresh)).filter(v => v > 0).length;
  out({ dues });
}
