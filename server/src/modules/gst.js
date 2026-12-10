/** GST returns for a composition dealer: CMP-08 (quarterly), GSTR-4 (yearly), HSN summary, purchases, CA pack. Owner only. (Port of api/lib/gst.php) */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  q, out, fail, body, qs, form, files, sendRaw, needOwner, audit, strOf, vStr, vInt, vMoney, vGstin, vDate,
  money, toPaise, date, strtotime, today, phpRound, numberFormat, cfg, shopId, shopFileName, cached, randomHex, mbSubstr, mbLen,
} from '../core.js';
import { savePhoto, uploaded } from './products.js';

export const COMP_RATES = ['1.00', '5.00', '6.00'];
const PHP_INT_MAX = Number.MAX_SAFE_INTEGER;

/* ---------------- small helpers (not in core) ---------------- */
const p2 = n => String(n).padStart(2, '0');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** PHP (float)"string": the leading number, else 0. */
function phpFloat(v) {
  if (typeof v === 'number') return v;
  const m = String(v).match(/^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}
/** PHP empty($v) */
const phpEmpty = v => v === undefined || v === null || v === false || v === 0 || v === '' || v === '0' || (Array.isArray(v) && v.length === 0);
/** (int)((strtotime($a) - strtotime($b)) / 86400) */
const dayDiff = (a, b) => Math.trunc((strtotime(a) - strtotime(b)) / 86400);
const sum = arr => arr.reduce((s, v) => s + v, 0);

/* ---------------- periods ---------------- */
/** '2026-27' → ['2026-04-01', '2027-03-31']; default = current financial year. */
export function fyParam() {
  const fy = strOf(qs('fy') ?? '', 'Financial year');
  if (fy === '') { let y = Number(date('Y')); if (Number(date('n')) < 4) y--; return `${y}-${p2((y + 1) % 100)}`; }
  const m = fy.match(/^(20\d\d)-(\d\d)$/);
  if (!m || (Number(m[1]) + 1) % 100 !== Number(m[2])) fail('Financial year looks wrong (e.g. 2026-27)');
  return fy;
}
export function fyRange(fy) { const y = parseInt(String(fy).slice(0, 4), 10); return [`${y}-04-01`, `${y + 1}-03-31`]; }
/** quarter 1..4 of a financial year → [from, to, label, due] */
export function quarter(fy, qn) {
  const y = parseInt(String(fy).slice(0, 4), 10);
  const [m1, yy] = [[4, y], [7, y], [10, y], [1, y + 1]][qn - 1];
  const from = `${yy}-${p2(m1)}-01`;
  const to = `${yy}-${p2(m1 + 2)}-${p2(new Date(yy, m1 + 2, 0).getDate())}`;          // date('Y-m-t', …)
  const label = MON[m1 - 1] + '–' + MON[m1 + 1] + ' ' + yy;                           // date('M', from) – date('M Y', to)
  const next = new Date(yy, m1 + 2, 1);                                               // $to +1 day = 1st of next month
  const due = `${next.getFullYear()}-${p2(next.getMonth() + 1)}-18`;
  return [from, to, label, due];
}
export function qParam(allowYear = false) {
  const v = qs('q') ?? (allowYear ? '0' : '1');
  return vInt(v, 'Quarter', allowYear ? 0 : 1, 4);
}
export async function fyList() {
  const first = String((await q('SELECT MIN(d) FROM (SELECT MIN(bill_date) d FROM {bills} UNION ALL SELECT MIN(inv_date) FROM {purchases}) x')).col || today());
  let y = parseInt(first.slice(0, 4), 10); if (parseInt(first.slice(5, 7), 10) < 4) y--;
  let cy = Number(date('Y')); if (Number(date('n')) < 4) cy--;
  const list = []; for (let i = cy; i >= Math.max(y, cy - 7); i--) list.push(`${i}-${p2((i + 1) % 100)}`);
  return list;
}
/** GST state code → name (place of supply comes from the shop's own GSTIN, not a fixed state). */
export const GST_STATES = { '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram',
  16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh',
  24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala',
  33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh', 97: 'Other Territory' };
export async function shopPos() {
  const code = String((await q('SELECT gstin FROM {settings} WHERE id = 1')).col ?? '').slice(0, 2);
  return Object.hasOwn(GST_STATES, code) ? `${GST_STATES[code]} (${code})` : '';
}
export async function gstSettings() {
  const s = (await q('SELECT shop_name, address, gstin, gst_scheme, comp_rate FROM {settings} WHERE id = 1')).row;
  s.comp_rate = phpFloat(s.comp_rate ?? 0);
  if (s.gstin === '') s.gst_scheme = 'none';
  return s;
}

/* ---------------- numbers ---------------- */
export async function salesIn(from, to) {
  const r = (await q(`SELECT COUNT(*) n, COALESCE(SUM(taxable),0) t,
                   COALESCE(SUM(CASE WHEN customer_gstin<>'' THEN taxable END),0) b2b, COALESCE(SUM(CASE WHEN customer_gstin<>'' THEN 1 END),0) b2b_n
            FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ?`, [from, to])).row;
  return { bills: Math.trunc(Number(r.n)), turnover: toPaise(r.t), b2b: toPaise(r.b2b), b2b_bills: Math.trunc(Number(r.b2b_n)) };
}
export async function purchasesIn(from, to) {
  const s = async where => (await q(`SELECT COUNT(*) n, COALESCE(SUM(taxable),0) tx, COALESCE(SUM(igst),0) i, COALESCE(SUM(cgst),0) c, COALESCE(SUM(sgst),0) s, COALESCE(SUM(total),0) t
                                   FROM {purchases} WHERE inv_date BETWEEN ? AND ? AND ${where}`, [from, to])).row;
  const fmt = r => ({ n: Math.trunc(Number(r.n)), taxable: toPaise(r.tx), igst: toPaise(r.i), cgst: toPaise(r.c), sgst: toPaise(r.s), total: toPaise(r.t) });
  const all = fmt(await s('1=1'));
  const reg = fmt(await s("supplier_gstin<>'' AND rcm=0"));
  const regRcm = fmt(await s("supplier_gstin<>'' AND rcm=1"));
  const unreg = fmt(await s("supplier_gstin=''"));
  const rcm = fmt(await s('rcm=1'));
  return { all, reg, reg_rcm: regRcm, unreg, rcm };
}
/** Interest on late GST payment: 18% a year, simple, from the day after the due date (Section 50). Paise. */
export function lateInterest(tax, due, paidOn) {
  const end = paidOn || date('Y-m-d');
  const days = dayDiff(end, due);
  return (tax > 0 && days > 0) ? Math.trunc(phpRound(tax * 0.18 * days / 365)) : 0;
}
/** Day of the first bill or purchase in the app. Returns before that day were filed outside the app, so they are never shown as overdue. */
export async function firstRecordDay() {
  return cached('gst.first_record_day', async () => String((await q("SELECT LEAST(COALESCE((SELECT MIN(bill_date) FROM {bills}), '9999-12-31'), COALESCE((SELECT MIN(inv_date) FROM {purchases}), '9999-12-31'))")).col || '9999-12-31'));
}
/** CMP-08 figures for one quarter, all in paise. Rows match FORM GST CMP-08 table 3 (rows 1–5). */
export async function cmp08Calc(fy, qn, rate) {
  const [from, to, label, due] = quarter(fy, qn);
  const s = await salesIn(from, to); const p = await purchasesIn(from, to);
  const half = Math.trunc(phpRound(s.turnover * rate / 200));           // composition tax is split equally: CGST + SGST
  const rcm = p.rcm;
  const pay = { igst: rcm.igst, cgst: half + rcm.cgst, sgst: half + rcm.sgst };
  pay.total = pay.igst + pay.cgst + pay.sgst;
  const period = `${fy}-Q${qn}`;
  const f = (await q("SELECT filed_on, arn, amount_paid FROM {gst_filings} WHERE form='CMP-08' AND period=?", [period])).row || null;
  const td = date('Y-m-d');
  const status = f ? 'filed' : (to >= td ? (from > td ? 'upcoming' : 'open') : (to < await firstRecordDay() ? 'before' : (td <= due ? 'due' : 'overdue')));
  const interest = lateInterest(pay.total, due, f?.filed_on ?? null);
  const paid = f ? toPaise(f.amount_paid) : 0;
  return { q: qn, period, label, from, to, due, status,
    bills: s.bills, turnover: s.turnover, tax: { cgst: half, sgst: half, total: 2 * half },
    rcm: { value: rcm.taxable, igst: rcm.igst, cgst: rcm.cgst, sgst: rcm.sgst },
    payable: pay, interest, paid,
    filing: f ? { filed_on: f.filed_on, arn: f.arn, amount_paid: paid } : null };
}
/** GST rate of a purchase, snapped to the nearest official slab. */
export function purchaseRate(taxable, tax) {
  if (taxable <= 0 || tax <= 0) return 0.0;
  const r = tax * 100 / taxable;
  for (const slab of [0.25, 1.5, 3, 5, 6, 12, 18, 28, 40]) if (Math.abs(r - slab) < 0.3) return slab;
  return phpRound(r, 2);
}
export async function gstr4Calc(fy, rate) {
  const [from, to] = fyRange(fy);
  const qsArr = [];
  for (const x of [1, 2, 3, 4]) qsArr.push(await cmp08Calc(fy, x, rate));
  const p = await purchasesIn(from, to); const s = await salesIn(from, to);
  const f = (await q("SELECT filed_on, arn, amount_paid FROM {gst_filings} WHERE form='GSTR-4' AND period=?", [fy])).row || null;
  const due = (parseInt(String(fy).slice(0, 4), 10) + 1) + '-06-30';   // GSTR-4: 30 June after the year (Notification 12/2024, from FY 2024-25)
  const td = date('Y-m-d');
  const status = f ? 'filed' : (to >= td ? 'open' : (to < await firstRecordDay() ? 'before' : (td <= due ? 'due' : 'overdue')));
  const sumQ = (k, t) => sum(qsArr.map(x => x[k][t]));

  // 3(a) aggregate turnover of the previous financial year
  const py = parseInt(String(fy).slice(0, 4), 10) - 1; const [pf, pt] = fyRange(`${py}-${p2((py + 1) % 100)}`);
  const prevTurnover = (await salesIn(pf, pt)).turnover;

  // Table 4: invoice-wise inward supplies (4A registered, 4B registered + reverse charge, 4C unregistered, 4D import of services)
  const inv = { A: [], B: [], C: [], D: [] };
  const pos = await shopPos();
  for (const r of (await q('SELECT inv_date, supplier, supplier_gstin, inv_no, taxable, igst, cgst, sgst, total, rcm FROM {purchases} WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date, id', [from, to])).rows) {
    const tx = toPaise(r.taxable), i = toPaise(r.igst), c = toPaise(r.cgst), sg = toPaise(r.sgst);
    const sec = r.supplier_gstin === '' ? 'C' : (Number(r.rcm) ? 'B' : 'A');
    inv[sec].push({ gstin: r.supplier_gstin, supplier: r.supplier, no: r.inv_no, date: r.inv_date, value: toPaise(r.total),
      rate: purchaseRate(tx, i + c + sg), taxable: tx, igst: i, cgst: c, sgst: sg, pos });
  }

  // Table 5: summary of CMP-08 for the year (rows 1–4 of the form)
  const t5 = { outward: { value: s.turnover, igst: 0, cgst: sumQ('tax', 'cgst'), sgst: sumQ('tax', 'sgst') },
    inward_rcm: { value: p.rcm.taxable, igst: p.rcm.igst, cgst: p.rcm.cgst, sgst: p.rcm.sgst },
    interest: sum(qsArr.map(x => x.interest)) };
  t5.tax = { igst: t5.outward.igst + t5.inward_rcm.igst, cgst: t5.outward.cgst + t5.inward_rcm.cgst, sgst: t5.outward.sgst + t5.inward_rcm.sgst };

  // Table 6: rate-wise outward (composition rate) and inward reverse-charge supplies
  let t6 = [{ type: 'Outward', rate, value: s.turnover, igst: 0, cgst: t5.outward.cgst, sgst: t5.outward.sgst }];
  const byRate = new Map();   // Map keeps PHP's insertion order (a plain object would sort numeric keys)
  for (const r of inv.B) {
    const k = String(r.rate);
    if (!byRate.has(k)) byRate.set(k, { type: 'Inward (reverse charge)', rate: r.rate, value: 0, igst: 0, cgst: 0, sgst: 0 });
    const row = byRate.get(k);
    for (const t of ['igst', 'cgst', 'sgst']) row[t] += r[t];
    row.value += r.taxable;
  }
  t6 = [...t6, ...byRate.values()];

  // Table 8: per tax type – payable (table 6) vs paid through CMP-08 (quarters marked filed), interest, late fee
  const paidT = { igst: 0, cgst: 0, sgst: 0 };
  for (const x of qsArr) if (x.filing) for (const t of Object.keys(paidT)) paidT[t] += x.payable[t];
  const lateDays = f ? Math.max(0, dayDiff(f.filed_on, due)) : Math.max(0, dayDiff(td, due));
  const totalTax = sum(t6.map(r => r.igst + r.cgst + r.sgst));
  const lateFee = Math.min(lateDays * 5000, totalTax > 0 ? 200000 : 50000);   // ₹50/day (₹25 CGST + ₹25 SGST), max ₹2,000 (₹500 if no tax) – Notification 07/2023
  const t8 = [];
  for (const [t, label] of [['igst', 'Integrated tax'], ['cgst', 'Central tax'], ['sgst', 'State/UT tax'], ['cess', 'Cess']]) {
    const payable = t === 'cess' ? 0 : sum(t6.map(r => r[t]));
    const paid = t === 'cess' ? 0 : paidT[t];
    t8.push({ type: label, payable, paid, balance: Math.max(0, payable - paid),
      interest: t === 'cgst' || t === 'sgst' ? Math.trunc(phpRound(t5.interest / 2)) : 0,
      late_fee: t === 'cgst' || t === 'sgst' ? Math.trunc(lateFee / 2) : 0 });
  }
  const payableAll = sum(t8.map(r => r.payable)); const paidAll = sum(t8.map(r => r.paid));
  return { fy, from, to, due, status,
    filing: f ? { filed_on: f.filed_on, arn: f.arn, amount_paid: toPaise(f.amount_paid) } : null,
    t3a: prevTurnover,
    t4: { A: p.reg, B: p.reg_rcm, C: p.unreg, D: { n: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0, total: 0 } },
    t4_invoices: inv,
    t5,
    t5_quarters: qsArr.map(x => ({ q: x.q, label: x.label, turnover: x.turnover, rcm: x.rcm.value, payable: x.payable, status: x.status, interest: x.interest })),
    t6, t7: [], t8,
    t8_total: { payable: payableAll, paid: paidAll, balance: Math.max(0, payableAll - paidAll), late_fee: lateFee, interest: t5.interest },
    turnover: s.turnover, bills: s.bills, purchases: p.all };
}
/** Composition limit for goods traders in a normal state such as Andhra Pradesh: ₹1.5 crore aggregate turnover in a year. */
export const COMP_LIMIT_PAISE = 1500000000;
export async function hsnCalc(from, to) {
  const rows = (await q(`SELECT COALESCE(NULLIF(i.hsn,''),'—') hsn, SUM(i.qty) qty, SUM(i.taxable) amount, SUM(i.tax) tax, COUNT(DISTINCT i.bill_id) bills
               FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ?
               GROUP BY hsn ORDER BY amount DESC`, [from, to])).rows;
  const names = new Map();   // top 3 different products per HSN, biggest first
  for (const n of (await q(`SELECT COALESCE(NULLIF(i.hsn,''),'—') hsn, i.name, SUM(i.amount) a FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
                WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY hsn, i.name ORDER BY a DESC`, [from, to])).rows) {
    const k = String(n.hsn);
    if (!names.has(k)) names.set(k, []);
    if (names.get(k).length < 3) names.get(k).push(n.name);
  }
  for (const r of rows) r.names = (names.get(String(r.hsn)) || []).join('\n');
  const b2b = (await q(`SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, bill_date, customer_name, customer_gstin, total FROM {bills}
              WHERE status='ok' AND customer_gstin<>'' AND bill_date BETWEEN ? AND ? ORDER BY bill_date, id LIMIT 500`, [from, to])).rows;
  const s = await salesIn(from, to);
  return { rows: rows.map(r => ({ hsn: r.hsn, qty: Math.trunc(Number(r.qty)), amount: toPaise(r.amount), tax: toPaise(r.tax), bills: Math.trunc(Number(r.bills)),
    names: String(r.names ?? '').split('\n').filter(x => x !== '' && x !== '0') })),   // array_values(array_filter(explode()))
  b2b: b2b.map(r => ({ no: String(r.bill_no ?? ''), date: r.bill_date, name: r.customer_name, gstin: r.customer_gstin, total: toPaise(r.total) })),
  totals: { turnover: s.turnover, bills: s.bills, b2b: s.b2b, b2b_bills: s.b2b_bills, b2c: s.turnover - s.b2b, b2c_bills: s.bills - s.b2b_bills } };
}
export function periodOf(fy, qn) {
  if (qn === 0) { const [a, b] = fyRange(fy); return [a, b, `FY ${fy}`]; }
  const [a, b, l] = quarter(fy, qn); return [a, b, `Q${qn} · ${l}`];
}

/** Once a quarter's CMP-08 (or the year's GSTR-4) is marked filed, its bills and purchases are frozen, so the app always matches what was filed. */
export async function gstPeriodLocked(dt) {
  dt = String(dt);
  let y = parseInt(dt.slice(0, 4), 10) || 0; const m = parseInt(dt.slice(5, 7), 10) || 0; if (m < 4) y--;
  const fy = `${y}-${p2((y + 1) % 100)}`; const qn = Math.trunc(((m + 8) % 12) / 3) + 1;
  if ((await q("SELECT 1 FROM {gst_filings} WHERE form='GSTR-4' AND period=?", [fy])).col) return `GSTR-4 for FY ${fy} is already marked filed. Undo "filed" in the GST section first.`;
  if ((await q("SELECT 1 FROM {gst_filings} WHERE form='CMP-08' AND period=?", [`${fy}-Q${qn}`])).col) return `CMP-08 for Q${qn} of FY ${fy} is already marked filed. Undo "filed" in the GST section first.`;
  return null;
}

/* ---------------- routes ---------------- */
/** Where the money went, month by month: what customers paid, GST collected on bills (government's), and the owner's money. */
export async function gstSplit(from, to) {
  const rows = (await q(`SELECT DATE_FORMAT(bill_date, '%Y-%m') m, COUNT(*) n, SUM(gst_mode <> 'none') ng, SUM(total) paid, SUM(taxable) own, SUM(cgst) c, SUM(sgst) s, SUM(igst) i, SUM(round_off) ro
               FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY m ORDER BY m`, [from, to])).rows;
  const list = []; const tot = { bills: 0, gst_bills: 0, paid: 0, owner: 0, cgst: 0, sgst: 0, igst: 0, gst: 0 };
  for (const r of rows) {
    const c = toPaise(r.c), s = toPaise(r.s), i = toPaise(r.i);
    const row = { month: r.m, bills: Math.trunc(Number(r.n)), gst_bills: Math.trunc(Number(r.ng)), paid: toPaise(r.paid),
      owner: toPaise(r.own) + toPaise(r.ro), cgst: c, sgst: s, igst: i, gst: c + s + i };
    for (const k of Object.keys(tot)) tot[k] += row[k];
    list.push(row);
  }
  return { months: list, total: tot };
}
export async function rGstSplit() {
  await needOwner(); const fy = fyParam(); const [a, b, l] = periodOf(fy, qParam(true));
  out({ fy, label: l, from: a, to: b, ...(await gstSplit(a, b)) });
}
export async function rGstOverview() {
  await needOwner(); const fy = fyParam(); const g = await gstSettings();
  const qsArr = [];
  for (const x of [1, 2, 3, 4]) qsArr.push(await cmp08Calc(fy, x, g.comp_rate));
  const y = await gstr4Calc(fy, g.comp_rate);
  const [fa, fb] = fyRange(fy);
  const fys = await fyList();
  const split = await gstSplit(fa, fb);
  out({ fy, fys, settings: g, today: date('Y-m-d'), quarters: qsArr, limit: COMP_LIMIT_PAISE, split,
    annual: { due: y.due, status: y.status, filing: y.filing, turnover: y.turnover, bills: y.bills,
      tax: y.t8_total.payable, paid: y.t8_total.paid, late_fee: y.t8_total.late_fee, purchases: y.purchases, prev_turnover: y.t3a } });
}
export async function rGstCmp08() { await needOwner(); const fy = fyParam(); const g = await gstSettings(); out({ fy, settings: g, ...(await cmp08Calc(fy, qParam(), g.comp_rate)) }); }
export async function rGstGstr4() { await needOwner(); const fy = fyParam(); const g = await gstSettings(); out({ settings: g, ...(await gstr4Calc(fy, g.comp_rate)) }); }
export async function rGstHsn() { await needOwner(); const fy = fyParam(); const [a, b, l] = periodOf(fy, qParam(true)); out({ fy, from: a, to: b, label: l, ...(await hsnCalc(a, b)) }); }

export async function rGstSettings() {
  const o = await needOwner(); const b = body();
  const rate = numberFormat(phpFloat(strOf(b.comp_rate ?? '', 'Rate')), 2, '.', '');
  if (!COMP_RATES.includes(rate)) fail('Choose a composition rate from the list.');
  await q('UPDATE {settings} SET comp_rate = ? WHERE id = 1', [rate]);
  await audit(Math.trunc(Number(o.id)), 'gst_rate', rate + '%');
  out({ ok: true, settings: await gstSettings() });
}
export async function rGstFiled() {
  const o = await needOwner(); const b = body();
  const frm = strOf(b.form ?? '', 'Form'); const period = strOf(b.period ?? '', 'Period');
  if (!((frm === 'CMP-08' && /^20\d\d-\d\d-Q[1-4]$/.test(period)) || (frm === 'GSTR-4' && /^20\d\d-\d\d$/.test(period)))) fail('Unknown return.');
  const on = vDate(b.filed_on ?? '', 'Filed on');
  if (on > date('Y-m-d')) fail('Filed-on date cannot be in the future.');
  const arn = strOf(b.arn ?? '', 'ARN').replace(/\s/g, '').toUpperCase();
  if (arn !== '' && !/^[A-Z0-9]{10,20}$/.test(arn)) fail('ARN looks wrong (10–20 letters/numbers, e.g. AA370926123456X).');
  const ap = b.amount_paid ?? null;
  const paid = (ap ?? '') === '' || ap === 0 || ap === '0' ? 0 : vMoney(b.amount_paid, 'Amount paid');
  await q(`INSERT INTO {gst_filings} (form, period, filed_on, arn, amount_paid, created_by) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE filed_on = VALUES(filed_on), arn = VALUES(arn), amount_paid = VALUES(amount_paid)`, [frm, period, on, arn, money(paid), Math.trunc(Number(o.id))]);
  await audit(Math.trunc(Number(o.id)), 'gst_filed', `${frm} ${period} ${arn}`);
  out({ ok: true });
}
export async function rGstUnfile() {
  const o = await needOwner(); const b = body();
  const frm = strOf(b.form ?? '', 'Form'); const period = strOf(b.period ?? '', 'Period');
  if (!['CMP-08', 'GSTR-4'].includes(frm) || !/^20\d\d-\d\d(-Q[1-4])?$/.test(period)) fail('Unknown return.');
  await q('DELETE FROM {gst_filings} WHERE form = ? AND period = ?', [frm, period]);
  await audit(Math.trunc(Number(o.id)), 'gst_unfile', `${frm} ${period}`);
  out({ ok: true });
}

export async function rPurchasesList() {
  await needOwner(); const fy = fyParam(); const [a, b, l] = periodOf(fy, qParam(true));
  const rows = (await q(`SELECT id, inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note, photo FROM {purchases}
               WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date DESC, id DESC LIMIT 2000`, [a, b])).rows;
  const p = await purchasesIn(a, b);
  out({ fy, label: l, from: a, to: b, totals: p.all,
    rows: rows.map(r => ({ id: Math.trunc(Number(r.id)), date: r.inv_date, supplier: r.supplier, gstin: r.supplier_gstin, inv_no: r.inv_no,
      taxable: toPaise(r.taxable), cgst: toPaise(r.cgst), sgst: toPaise(r.sgst), igst: toPaise(r.igst),
      total: toPaise(r.total), rcm: !!Number(r.rcm), note: r.note, photo: !phpEmpty(r.photo) })) });
}
/** Supplier bill photos: private folder <data_dir>/bill-photos/s<shop>. */
export async function billPhotoDir() {
  const d = path.join(cfg().data_dir, 'bill-photos', 's' + Math.trunc(Number(shopId())));
  await fsp.mkdir(d, { recursive: true, mode: 0o700 }).catch(() => {});
  return d;
}
const PHOTO_RE = /^[a-f0-9]{32}\.jpg$/;
export async function rPurchasesPhotoUpload() {
  const o = await needOwner();
  const id = vInt(form().id ?? null, 'id', 1, PHP_INT_MAX);
  const r = (await q('SELECT inv_date, photo FROM {purchases} WHERE id = ?', [id])).row;
  if (!r) fail('Purchase not found.', 404);
  const why = await gstPeriodLocked(String(r.inv_date));
  if (why) fail(why, 409);
  const buf = await uploaded(files('file')[0]);
  const dir = await billPhotoDir();
  const tmp = await savePhoto(buf, dir, 1600);
  const name = randomHex(16) + '.jpg';
  await fsp.rename(path.join(dir, tmp), path.join(dir, name));
  await q('UPDATE {purchases} SET photo = ? WHERE id = ?', [name, id]);
  if (!phpEmpty(r.photo) && PHOTO_RE.test(r.photo)) await fsp.unlink(path.join(dir, r.photo)).catch(() => {});
  await audit(Math.trunc(Number(o.id)), 'purchase_photo', `#${id}`);
  out({ ok: true });
}
export async function rPurchasesPhotoView() {
  await needOwner();
  const id = vInt(qs('id') ?? null, 'id', 1, PHP_INT_MAX);
  const p = (await q('SELECT photo FROM {purchases} WHERE id = ?', [id])).col;
  const dir = await billPhotoDir();
  let isFile = false;
  if (!phpEmpty(p) && PHOTO_RE.test(String(p))) isFile = await fsp.stat(path.join(dir, String(p))).then(st => st.isFile(), () => false);
  if (!isFile) fail('No photo for this bill.', 404);
  const data = await fsp.readFile(path.join(dir, String(p)));
  sendRaw(data, 'image/jpeg', { headers: { 'Cache-Control': 'private, no-store' } });
}
export function money0(v, field) { if (v === null || v === undefined || v === '' || v === 0 || v === '0') return 0; return vMoney(v, field); }
export async function rPurchasesSave() {
  const o = await needOwner(); const b = body();
  let id = b.id !== undefined && b.id !== null && b.id !== '' ? vInt(b.id, 'id', 1, PHP_INT_MAX) : null;
  const dt = vDate(b.date ?? '', 'Invoice date');
  if (dt > date('Y-m-d')) fail('Invoice date cannot be in the future.');
  const sup = vStr(b.supplier ?? '', 'Supplier name', 120, true);
  const gstin = vGstin(b.gstin ?? '');
  const inv = vStr(b.inv_no ?? '', 'Invoice number', 40, true);
  const tx = vMoney(b.taxable ?? null, 'Taxable value');
  const c = money0(b.cgst ?? 0, 'CGST'), s = money0(b.sgst ?? 0, 'SGST'), i = money0(b.igst ?? 0, 'IGST');
  if (i > 0 && (c > 0 || s > 0)) fail('Use either IGST (other state) or CGST + SGST (same state), not both.');
  if (c + s + i > tx) fail('Tax cannot be more than the taxable value.');
  const rcm = !phpEmpty(b.rcm) ? 1 : 0;
  const note = vStr(b.note ?? '', 'Note', 160);
  let why = await gstPeriodLocked(dt);
  if (why) fail(why, 409);
  if (id) {
    const old = (await q('SELECT inv_date FROM {purchases} WHERE id = ?', [id])).col;
    if (old && (why = await gstPeriodLocked(String(old)))) fail(why, 409);
  }
  const dup = (await q('SELECT id FROM {purchases} WHERE supplier = ? AND inv_no = ? AND id <> ?', [sup, inv, id ?? 0])).col;
  if (dup) fail(`Invoice ${inv} from ${sup} is already entered.`, 409);
  const vals = [dt, sup, gstin, inv, money(tx), money(c), money(s), money(i), money(tx + c + s + i), rcm, note];
  if (id) {
    if (!(await q('SELECT id FROM {purchases} WHERE id = ?', [id])).col) fail('Purchase not found.', 404);
    await q('UPDATE {purchases} SET inv_date=?, supplier=?, supplier_gstin=?, inv_no=?, taxable=?, cgst=?, sgst=?, igst=?, total=?, rcm=?, note=? WHERE id = ?', [...vals, id]);
    await audit(Math.trunc(Number(o.id)), 'purchase_edit', `#${id} ${sup} ${inv}`);
  } else {
    const res = await q('INSERT INTO {purchases} (inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...vals, Math.trunc(Number(o.id))]);
    id = Math.trunc(Number(res.insertId));
    await audit(Math.trunc(Number(o.id)), 'purchase_add', `#${id} ${sup} ${inv}`);
  }
  out({ ok: true, id });
}
export async function rPurchasesDelete() {
  const o = await needOwner(); const b = body();
  const id = vInt(b.id ?? null, 'id', 1, PHP_INT_MAX);
  const r = (await q('SELECT supplier, inv_no, inv_date, photo FROM {purchases} WHERE id = ?', [id])).row;
  if (!r) fail('Purchase not found.', 404);
  const why = await gstPeriodLocked(String(r.inv_date));
  if (why) fail(why, 409);
  await q('DELETE FROM {purchases} WHERE id = ?', [id]);
  if (!phpEmpty(r.photo) && PHOTO_RE.test(r.photo)) await fsp.unlink(path.join(await billPhotoDir(), r.photo)).catch(() => {});
  await audit(Math.trunc(Number(o.id)), 'purchase_delete', `#${id} ${r.supplier} ${r.inv_no}`);
  out({ ok: true });
}

/* ---------------- plain-language business + GST report (data for the PDF) ---------------- */
export async function rGstReport() {
  const o = await needOwner(); const fy = fyParam(); const g = await gstSettings(); const qn = qParam(true);
  const [from, to, label] = periodOf(fy, qn);
  const months = new Map();
  const [ty, tm] = [parseInt(to.slice(0, 4), 10), parseInt(to.slice(5, 7), 10)];
  for (let d = new Date(parseInt(from.slice(0, 4), 10), parseInt(from.slice(5, 7), 10) - 1, 1);
    d.getFullYear() * 12 + d.getMonth() <= ty * 12 + tm - 1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const k = `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    months.set(k, { m: k, bills: 0, sales: 0, purchases: 0, gst_paid_to_suppliers: 0 });
  }
  for (const r of (await q("SELECT DATE_FORMAT(bill_date,'%Y-%m') m, COUNT(*) n, SUM(taxable) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY m", [from, to])).rows) {
    const x = months.get(r.m);
    if (x) { x.bills = Math.trunc(Number(r.n)); x.sales = toPaise(r.t); }
  }
  for (const r of (await q("SELECT DATE_FORMAT(inv_date,'%Y-%m') m, SUM(total) t, SUM(igst+cgst+sgst) g FROM {purchases} WHERE inv_date BETWEEN ? AND ? GROUP BY m", [from, to])).rows) {
    const x = months.get(r.m);
    if (x) { x.purchases = toPaise(r.t); x.gst_paid_to_suppliers = toPaise(r.g); }
  }
  const all = [];
  for (const x of [1, 2, 3, 4]) all.push(await cmp08Calc(fy, x, g.comp_rate));
  const qsArr = all.filter(x => qn === 0 || x.q === qn);
  const y = await gstr4Calc(fy, g.comp_rate);
  const s = await salesIn(from, to); const p = await purchasesIn(from, to);
  const pay = (await q("SELECT paid_by, COUNT(*) n, SUM(total) t FROM {bills} WHERE status='ok' AND bill_date BETWEEN ? AND ? GROUP BY paid_by", [from, to])).rows;
  const canc = (await q("SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM {bills} WHERE status='cancelled' AND bill_date BETWEEN ? AND ?", [from, to])).row;
  const top = (await q("SELECT i.name, SUM(i.qty) qty, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY i.name ORDER BY amount DESC LIMIT 8", [from, to])).rows;
  const cats = (await q("SELECT COALESCE(NULLIF(p.category,''),'Other') name, SUM(i.amount) amount FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id LEFT JOIN {products} p ON p.id = i.product_id WHERE b.status='ok' AND b.bill_date BETWEEN ? AND ? GROUP BY name ORDER BY amount DESC", [from, to])).rows;
  const sup = (await q('SELECT supplier, supplier_gstin, COUNT(*) n, SUM(total) t, SUM(igst+cgst+sgst) g FROM {purchases} WHERE inv_date BETWEEN ? AND ? GROUP BY supplier, supplier_gstin ORDER BY t DESC LIMIT 10', [from, to])).rows;
  const gstSales = sum(qsArr.map(x => x.tax.total));
  const gstRcm = sum(qsArr.map(x => x.payable.total - x.tax.total));
  await audit(Math.trunc(Number(o.id)), 'gst_report', `${fy} Q${qn}`);
  const hsn = (await hsnCalc(from, to)).rows;
  out({ fy, q: qn, label, from, to, generated: date('Y-m-d H:i'), settings: g,
    sales: { bills: s.bills, total: s.turnover, b2b: s.b2b, b2b_bills: s.b2b_bills, cancelled_bills: Math.trunc(Number(canc.n)), cancelled_total: toPaise(canc.t) },
    purchases: { ...p.all, rcm_taxable: p.rcm.taxable },
    gst: { on_sales: gstSales, reverse_charge: gstRcm, total: gstSales + gstRcm,
      paid: sum(qsArr.map(x => (x.filing ? x.payable.total : 0))), interest: sum(qsArr.map(x => x.interest)) },
    quarters: qsArr, annual: { due: y.due, status: y.status, filing: y.filing, late_fee: y.t8_total.late_fee, turnover: y.turnover, prev_turnover: y.t3a },
    limit: COMP_LIMIT_PAISE, months: [...months.values()],
    payments: pay.map(r => ({ mode: r.paid_by, bills: Math.trunc(Number(r.n)), total: toPaise(r.t) })),
    top: top.map(r => ({ name: r.name, qty: Math.trunc(Number(r.qty)), amount: toPaise(r.amount) })),
    cats: cats.map(r => ({ name: r.name, amount: toPaise(r.amount) })),
    suppliers: sup.map(r => ({ name: r.supplier, gstin: r.supplier_gstin, invoices: Math.trunc(Number(r.n)), total: toPaise(r.t), gst: toPaise(r.g) })),
    hsn });
}

/* ---------------- CA pack (Excel with one sheet per report, or JSON) ---------------- */
/** A PHP float in an xlsx cell (written with the 2-decimal number style); plain JS numbers are PHP ints. */
class XFloat { constructor(v) { this.v = v; } }
export const xFloat = v => new XFloat(Number(v));

export async function rGstExport() {
  const o = await needOwner(); const fy = fyParam(); const g = await gstSettings();
  const fmt = strOf(qs('format') ?? 'xlsx', 'Format'); if (!['xlsx', 'json'].includes(fmt)) fail('Format must be xlsx or json');
  const [from, to] = fyRange(fy);
  const y = await gstr4Calc(fy, g.comp_rate); const h = await hsnCalc(from, to);
  const qsArr = [];
  for (const x of [1, 2, 3, 4]) qsArr.push(await cmp08Calc(fy, x, g.comp_rate));
  const bills = (await q(`SELECT IF(sl_no <> '', sl_no, CAST(bill_no AS CHAR)) bill_no, bill_date, customer_name, customer_phone, customer_gstin, items_count, total, paid_by, status FROM {bills}
                WHERE bill_date BETWEEN ? AND ? ORDER BY bill_date, id LIMIT 200000`, [from, to])).rows;
  const pur = (await q('SELECT inv_date, supplier, supplier_gstin, inv_no, taxable, cgst, sgst, igst, total, rcm, note FROM {purchases} WHERE inv_date BETWEEN ? AND ? ORDER BY inv_date, id', [from, to])).rows;
  await audit(Math.trunc(Number(o.id)), 'gst_export', `${fy} ${fmt}`);
  const r = pp => phpRound(pp / 100, 2);
  const name = (await shopFileName()) + '-CA-Pack-FY' + fy;
  const t4n = { A: '4A Inward supplies from a registered supplier (other than reverse charge)', B: '4B Inward supplies from a registered supplier (attracting reverse charge)',
    C: '4C Inward supplies from an unregistered supplier', D: '4D Import of service' };
  const mapObj = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));   // array_map on an assoc array keeps the keys
  const str = v => (v === null || v === undefined ? '' : String(v));
  if (fmt === 'json') {
    const data = { generated_at: date('c'), business: { name: g.shop_name, gstin: g.gstin, scheme: g.gst_scheme, composition_rate_percent: g.comp_rate },
      financial_year: fy, note: 'Prepared from SABSN Billing records. Amounts in rupees. Check with your CA before filing.',
      cmp08: qsArr.map(x => ({ quarter: `Q${x.q}`, period: x.label, due_date: x.due, status: x.status,
        table3: { '1_outward_supplies_incl_exempt': { value: r(x.turnover), igst: 0, cgst: r(x.tax.cgst), sgst: r(x.tax.sgst), cess: 0 },
          '2_inward_reverse_charge_incl_import_of_services': { value: r(x.rcm.value), igst: r(x.rcm.igst), cgst: r(x.rcm.cgst), sgst: r(x.rcm.sgst), cess: 0 },
          '3_tax_payable': { igst: r(x.payable.igst), cgst: r(x.payable.cgst), sgst: r(x.payable.sgst), cess: 0 },
          '4_interest_payable': r(x.interest), '5_tax_and_interest_paid': r(x.paid) },
        filed: x.filing ? { filed_on: x.filing.filed_on, arn: x.filing.arn, amount_paid: r(x.filing.amount_paid) } : null })),
      gstr4: { due_date: y.due, status: y.status, table3a_previous_year_turnover: r(y.t3a),
        table4_summary: mapObj(y.t4, t => ({ invoices: t.n, taxable: r(t.taxable), igst: r(t.igst), cgst: r(t.cgst), sgst: r(t.sgst) })),
        table4_invoices: mapObj(y.t4_invoices, list => list.map(i => ({ supplier_gstin: i.gstin, supplier: i.supplier, invoice_no: i.no, invoice_date: i.date, invoice_value: r(i.value),
          rate_percent: i.rate, taxable: r(i.taxable), igst: r(i.igst), cgst: r(i.cgst), sgst: r(i.sgst), cess: 0, place_of_supply: i.pos }))),
        table5: { '1_outward': mapObj(y.t5.outward, r), '2_inward_reverse_charge': mapObj(y.t5.inward_rcm, r), '3_tax_paid': mapObj(y.t5.tax, r), '4_interest': r(y.t5.interest) },
        table6: y.t6.map(t => ({ type: t.type, rate_percent: t.rate, value: r(t.value), igst: r(t.igst), cgst: r(t.cgst), sgst: r(t.sgst), cess: 0 })),
        table7_tds_tcs: [],
        table8: y.t8.map(t => ({ type: t.type, payable: r(t.payable), paid_through_cmp08: r(t.paid), balance: r(t.balance), interest_payable: r(t.interest), late_fee_payable: r(t.late_fee) })) },
      money_split: (await gstSplit(from, to)).months.map(m => ({ month: m.month, bills: m.bills, bills_with_gst: m.gst_bills, customers_paid: r(m.paid),
        cgst: r(m.cgst), sgst: r(m.sgst), igst: r(m.igst), gst_to_government: r(m.gst), owner_money: r(m.owner) })),
      hsn_summary: h.rows.map(x => ({ hsn: x.hsn, quantity: x.qty, value: r(x.amount), bills: x.bills })),
      b2b_sales: h.b2b.map(x => ({ bill_no: x.no, date: x.date, customer: x.name, gstin: x.gstin, value: r(x.total) })),
      sales_register: bills.map(x => ({ bill_no: str(x.bill_no), date: x.bill_date, customer: x.customer_name, phone: x.customer_phone, gstin: x.customer_gstin,
        pieces: Math.trunc(Number(x.items_count)), value: Number(x.total), paid_by: x.paid_by, status: x.status })),
      purchases: pur.map(x => ({ date: x.inv_date, supplier: x.supplier, gstin: x.supplier_gstin, invoice_no: x.inv_no, taxable: Number(x.taxable),
        cgst: Number(x.cgst), sgst: Number(x.sgst), igst: Number(x.igst), total: Number(x.total), reverse_charge: !!Number(x.rcm), note: x.note })) };
    sendRaw(Buffer.from(JSON.stringify(data, null, 4), 'utf8'), 'application/json; charset=utf-8', { filename: name + '.json' });
  }
  const B = t => ['b', t];
  const rf = pp => xFloat(r(pp));
  const F0 = xFloat(0);
  const invRows = [];
  for (const [k, list] of Object.entries(y.t4_invoices)) {
    invRows.push([B(t4n[k])]);
    for (const i of list) invRows.push([i.gstin || '—', i.supplier, i.no, i.date, rf(i.value), xFloat(i.rate), rf(i.taxable), rf(i.igst), rf(i.cgst), rf(i.sgst), F0, i.pos]);
    if (!list.length) invRows.push(['(none)']);
  }
  const sp = await gstSplit(from, to);
  const ucfirst = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const sheets = {
    'Money split': [[B(`Where the money went · FY ${fy}`)], [B('Month'), B('Bills'), B('Bills with GST'), B('Customers paid'), B('CGST'), B('SGST'), B('IGST'), B('GST to government'), B("Owner's money")],
      ...sp.months.map(m => [m.month, m.bills, m.gst_bills, rf(m.paid), rf(m.cgst), rf(m.sgst), rf(m.igst), rf(m.gst), rf(m.owner)]),
      [B('Total'), sp.total.bills, sp.total.gst_bills, rf(sp.total.paid), rf(sp.total.cgst), rf(sp.total.sgst), rf(sp.total.igst), rf(sp.total.gst), rf(sp.total.owner)],
      [], ['GST to government = GST added on Tax Invoice bills (GST on bills switch ON). Bills of Supply have no GST.']],
    Summary: [[B(`GST summary · FY ${fy}`)], ['Business', g.shop_name], ['GSTIN', g.gstin], ['Scheme', 'Composition · ' + g.comp_rate + '% on sales'],
      ['Sales (turnover)', rf(y.turnover)], ['Bills', y.bills], ['Previous year turnover (GSTR-4 table 3a)', rf(y.t3a)],
      ['Composition tax for the year', rf(y.t8_total.payable)], ['Paid through CMP-08 (quarters marked filed)', rf(y.t8_total.paid)], ['Balance', rf(y.t8_total.balance)],
      ['Purchases (total incl. GST)', rf(y.purchases.total)], ['GSTR-4 due date', y.due], [], ['Prepared from SABSN Billing records on ' + date('d-m-Y') + '. Check with your CA before filing.']],
    'CMP-08': [[B('Quarter'), B('Period'), B('Due date'), B('Status'), B('1 Outward value'), B('1 Central tax'), B('1 State/UT tax'), B('2 RCM inward value'), B('2 Integrated'), B('2 Central'), B('2 State/UT'),
      B('3 Tax payable'), B('4 Interest'), B('5 Tax + interest paid'), B('Filed on'), B('ARN')],
    ...qsArr.map(x => [`Q${x.q}`, x.label, x.due, ucfirst(x.status), rf(x.turnover), rf(x.tax.cgst), rf(x.tax.sgst), rf(x.rcm.value), rf(x.rcm.igst), rf(x.rcm.cgst), rf(x.rcm.sgst),
      rf(x.payable.total), rf(x.interest), rf(x.paid), x.filing?.filed_on ?? '', x.filing?.arn ?? ''])],
    'GSTR-4': [[B(`GSTR-4 · FY ${fy} · due ${y.due}`)], ['3(a) Aggregate turnover in the preceding financial year', rf(y.t3a)], [],
      [B('Table 4 summary'), B('Invoices'), B('Taxable'), B('Integrated'), B('Central'), B('State/UT')],
      ...Object.entries(y.t4).map(([k, t]) => [t4n[k], t.n, rf(t.taxable), rf(t.igst), rf(t.cgst), rf(t.sgst)]),
      [], [B('Table 5 · Summary of self-assessed liability as per CMP-08'), B('Value'), B('Integrated'), B('Central'), B('State/UT')],
      ['1 Outward supplies (including exempt supplies)', rf(y.t5.outward.value), F0, rf(y.t5.outward.cgst), rf(y.t5.outward.sgst)],
      ['2 Inward supplies attracting reverse charge', rf(y.t5.inward_rcm.value), rf(y.t5.inward_rcm.igst), rf(y.t5.inward_rcm.cgst), rf(y.t5.inward_rcm.sgst)],
      ['3 Tax paid (1+2)', '', rf(y.t5.tax.igst), rf(y.t5.tax.cgst), rf(y.t5.tax.sgst)], ['4 Interest paid, if any', rf(y.t5.interest)],
      [], [B('Table 6 · Type'), B('Rate %'), B('Value'), B('Integrated'), B('Central'), B('State/UT')],
      ...y.t6.map(t => [t.type, xFloat(t.rate), rf(t.value), rf(t.igst), rf(t.cgst), rf(t.sgst)]),
      [], [B('Table 7 · TDS/TCS credit received'), 'None'], [], [B('Table 8 · Tax type'), B('Payable (table 6)'), B('Paid through CMP-08'), B('Balance'), B('Interest payable'), B('Late fee payable')],
      ...y.t8.map(t => [t.type, rf(t.payable), rf(t.paid), rf(t.balance), rf(t.interest), rf(t.late_fee)]),
      [], [B('Table 9 · Refund claimed from electronic cash ledger'), 'Not applicable']],
    'GSTR-4 Table 4 invoices': [[B('Supplier GSTIN'), B('Supplier'), B('Invoice no.'), B('Invoice date'), B('Invoice value'), B('Rate %'), B('Taxable value'), B('Integrated'), B('Central'), B('State/UT'), B('Cess'), B('Place of supply')], ...invRows],
    'HSN summary': [[B('HSN'), B('Main products'), B('Quantity'), B('Value'), B('Bills')],
      ...h.rows.map(x => [x.hsn, x.names.join(', '), x.qty, rf(x.amount), x.bills])],
    'B2B sales': [[B('Sl. No.'), B('Date'), B('Customer'), B('Customer GSTIN'), B('Value')],
      ...h.b2b.map(x => [x.no, x.date, x.name, x.gstin, rf(x.total)])],
    'Sales register': [[B('Sl. No.'), B('Date'), B('Customer'), B('Phone'), B('GSTIN'), B('Pieces'), B('Value'), B('Paid by'), B('Status')],
      ...bills.map(x => [str(x.bill_no), x.bill_date, x.customer_name, x.customer_phone, x.customer_gstin, Math.trunc(Number(x.items_count)), xFloat(x.total), x.paid_by === 'Later' ? 'Pay later' : x.paid_by, x.status === 'ok' ? 'OK' : 'Cancelled'])],
    Purchases: [[B('Date'), B('Supplier'), B('Supplier GSTIN'), B('Invoice no.'), B('Taxable'), B('CGST'), B('SGST'), B('IGST'), B('Total'), B('Reverse charge'), B('Note')],
      ...pur.map(x => [x.inv_date, x.supplier, x.supplier_gstin, x.inv_no, xFloat(x.taxable), xFloat(x.cgst), xFloat(x.sgst), xFloat(x.igst), xFloat(x.total), Number(x.rcm) ? 'Yes' : 'No', x.note])],
  };
  sendXlsx(name + '.xlsx', sheets);
}

/**
 * Minimal Excel writer: text is written as inline strings (never formulas), numbers as numbers. A cell ['b', text] is bold.
 * Cells: plain JS number = PHP int (no style), xFloat(n) = PHP float (style 2, #,##0.00), anything else = text (null → '').
 */
export function sendXlsx(filename, sheets) {
  const x = s => String(s).replace(/[^\x09\x0A\x0D\x20-퟿-�]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');   // htmlspecialchars ENT_XML1|ENT_QUOTES
  const col = i => { let s = ''; for (i++; i > 0; i = Math.trunc((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const names = Object.keys(sheets); const n = names.length;
  const range = Array.from({ length: n }, (_, k) => k + 1);
  const z = {};
  z['[Content_Types].xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + range.map(i => '<Override PartName="/xl/worksheets/sheet' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
  z['_rels/.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  z['xl/workbook.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + range.map(i => '<sheet name="' + x(mbSubstr(names[i - 1], 0, 31)) + '" sheetId="' + i + '" r:id="rId' + i + '"/>').join('') + '</sheets></workbook>';
  z['xl/_rels/workbook.xml.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + range.map(i => '<Relationship Id="rId' + i + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + i + '.xml"/>').join('')
    + '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  z['xl/styles.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf fontId="0" numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>';
  names.forEach((sn, si) => {
    let rows = ''; const w = [];
    sheets[sn].forEach((row, ri) => {
      let cells = '';
      row.forEach((v0, ci) => {
        let v = v0;
        const ref = col(ci) + (ri + 1); const bold = Array.isArray(v); if (bold) v = v[1];
        let txt;
        if (v instanceof XFloat) { txt = String(v.v); cells += '<c r="' + ref + '" s="2"><v>' + txt + '</v></c>'; }
        else if (typeof v === 'number') { txt = String(v); cells += '<c r="' + ref + '"><v>' + txt + '</v></c>'; }
        else { txt = v === null || v === undefined ? '' : String(v); cells += '<c r="' + ref + '" t="inlineStr"' + (bold ? ' s="1"' : '') + '><is><t xml:space="preserve">' + x(txt) + '</t></is></c>'; }
        w[ci] = Math.max(w[ci] ?? 8, Math.min(60, mbLen(txt) + 2));
      });
      rows += '<row r="' + (ri + 1) + '">' + cells + '</row>';
    });
    const cols = w.length ? '<cols>' + w.map((v, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + v + '" customWidth="1"/>').join('') + '</cols>' : '';
    z['xl/worksheets/sheet' + (si + 1) + '.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + cols + '<sheetData>' + rows + '</sheetData></worksheet>';
  });
  const zip = zipSync(Object.fromEntries(Object.entries(z).map(([k, v]) => [k, strToU8(v)])));
  sendRaw(Buffer.from(zip), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { filename });
}
