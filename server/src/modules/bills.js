/** Bills: create (atomic numbering, the owner types every price), history, view, edit, cancel, delete, Excel export; customers + Pay later dues. (port of api/lib/bills.php) */
import {
  Reply, q, qr, out, fail, body, qs, needAuth, needOwner, me, pinGuardFail, audit, kvPut, shopId, begin, commit, rollback,
  strOf, vStr, vInt, vMoney, vCustPhone, vDate, vGstin, vHsn, money, toPaise, date, strtotime, mbLen, mbSubstr, numberFormat, phpRound,
  shopFileName, isRetryable, sleep,
} from '../core.js';
import { deviceLabel, passwordOk, trustedDeviceId } from './auth.js';
import { sendXlsx, xFloat } from './xlsx.js';
import { dateRange } from './settings.js';
import { vBillGstin, gstinRate } from './gstnumbers.js';

const MAX_LINES = 200;
const MAX_RATE = 99999999;                    // ₹9,99,999.99 for one piece / kg
const MAX_QTY = 99_999_000;                   // 99,999 (in thousandths)

/**
 * Quantity in thousandths (int): 2 → 2000, 2.5 → 2500, 0.25 → 250. Whole numbers or up to 3 decimals (kg, litres).
 * Kept as an integer so line amounts never pick up floating-point dust.
 */
export function vQty(v, field = 'Quantity') {
  const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(t)) fail(`${field}: type a number like 2 or 2.5`);
  const [i, f = ''] = t.split('.');
  const m = Number(i) * 1000 + Number(f.padEnd(3, '0'));
  if (m <= 0) fail(`${field} must be more than zero`);
  if (m > MAX_QTY) fail(`${field} is too large`);
  return m;
}
/** thousandths → "2", "2.5", "0.25" (for the DECIMAL column and for text) */
export const qtyText = m => (m / 1000).toFixed(3).replace(/\.?0+$/, '');
/** price (paise) × quantity (thousandths) → line amount in paise, rounded half up like the app */
export const lineAmount = (ratePaise, qtyMilli) => Math.trunc(phpRound(ratePaise * qtyMilli / 1000));
/** Pieces on a bill: whole quantities are added up; a line sold by weight / length counts as 1 */
const piecesOf = asked => asked.reduce((t, x) => t + (x.qty % 1000 === 0 ? x.qty / 1000 : 1), 0);
/** SQL: a DECIMAL qty as short text (2.500 → 2.5, 3.000 → 3) */
const QTY_TXT = "TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM qty))";
/** Unit names: letters, a dot or a space (kg, bag, L, sq.ft) */
function vUnit(v) {
  const u = vStr(v ?? '', 'Unit', 12);
  if (u !== '' && !/^[\p{L}][\p{L}. ]*$/u.test(u)) fail('Unit: use letters only, like kg or bag');
  return u;
}

/* ---- small PHP-like helpers (local) ---- */
/** (int)$v */
const int = v => Math.trunc(Number(v) || 0);
/** (string)$v — null → '' */
const str = v => (v === null || v === undefined ? '' : String(v));
/** PHP truthiness of a DB value / string ('' and '0' are false) */
const truthy = v => !(v === null || v === undefined || v === false || v === 0 || v === '' || v === '0');
/** PHP is_array(): a JSON list or object */
const isArr = v => v !== null && typeof v === 'object';
/** addcslashes($s, '%_\\') */
const likeEsc = s => s.replace(/[%_\\]/g, '\\$&');

/**
 * GST on one bill, in paise. Each line is taxed on its own and the lines are added up (like a printed tax invoice).
 *  add  → price + GST on top, total rounded to the nearest rupee (the round-off is shown on the bill)
 *  incl → price already contains GST: taxable = price × 100 / (100 + rate)
 *  none → no GST (switch OFF or 0%): Bill of Supply, taxable = price
 * Inter-state (customer GSTIN from another state than the shop's) → IGST, else half CGST + half SGST.
 */
export function billGst(amounts, mode, rate, inter) {
  const lines = []; let taxable = 0, tax = 0;
  for (const amt of amounts) {
    let lt, lx;
    if (mode === 'add') { lt = amt; lx = Math.trunc(phpRound(amt * rate / 100)); }
    else if (mode === 'incl') { lt = Math.trunc(phpRound(amt * 100 / (100 + rate))); lx = amt - lt; }
    else { lt = amt; lx = 0; }
    lines.push([lt, lx]); taxable += lt; tax += lx;
  }
  const igst = inter ? tax : 0;
  const cgst = inter ? 0 : Math.trunc(tax / 2);
  const sgst = inter ? 0 : tax - cgst;
  const gross = taxable + tax;
  const total = mode === 'add' ? Math.trunc(phpRound(gross / 100) * 100) : gross;
  return { lines, taxable, cgst, sgst, igst, round_off: total - gross, total };
}

/** The shop's own serial number (optional): up to 20 letters / numbers / - / . */
function vSlno(v) {
  v = vStr(v, 'Sl. No.', 20);
  if (v !== '' && !/^[A-Za-z0-9][A-Za-z0-9_/.\- ]*$/.test(v)) fail('Sl. No.: use only numbers, letters, _, - or /');
  return v;
}
async function billFull(id) {
  const b = (await q('SELECT * FROM {bills} WHERE id = ?', [id])).row;
  if (!b) return null;
  const [items, by] = await Promise.all([
    qr('SELECT product_id, name, details, hsn, qty, unit, rate, amount, taxable, tax FROM {bill_items} WHERE bill_id = ? ORDER BY sort', [id]).then(r => r.rows),
    qr('SELECT name FROM {users} WHERE id = ?', [int(b.created_by)]).then(r => r.col),
  ]);
  return {
    id: int(b.id), bill_no: int(b.bill_no), sl_no: str(b.sl_no ?? ''), date: b.bill_date, time: str(b.bill_time).slice(0, 5),
    customer: { name: b.customer_name, phone: b.customer_phone, gstin: b.customer_gstin },
    // the shop GSTIN on this bill: '' = No GST; null = older bill (the Settings GSTIN applies)
    gstin: b.seller_gstin === null || b.seller_gstin === undefined ? null : str(b.seller_gstin),
    total: Number(b.total),
    gst: { mode: b.gst_mode, rate: Number(b.gst_rate), taxable: Number(b.taxable), cgst: Number(b.cgst), sgst: Number(b.sgst),
      igst: Number(b.igst), tax: phpRound(Number(b.cgst) + Number(b.sgst) + Number(b.igst), 2), round_off: Number(b.round_off) },
    items_count: int(b.items_count), paid_by: b.paid_by,
    kind: str(b.kind ?? 'normal'), advance: Number(b.advance ?? 0), advance_by: str(b.advance_by ?? ''),
    balance: (b.kind ?? '') === 'custom' && b.paid_by === 'Later' ? phpRound(Number(b.total) - Number(b.advance), 2) : 0.0,
    status: b.status, cancel_reason: b.cancel_reason, cancelled_at: b.cancelled_at, created_by: truthy(by) ? by : '', device: str(b.device_name ?? ''),
    version: int(b.version ?? 0),
    items: items.map(i => ({ product_id: i.product_id === null ? null : int(i.product_id), name: i.name, details: i.details, hsn: i.hsn, qty: Number(i.qty), unit: str(i.unit ?? ''),
      rate: Number(i.rate), amount: Number(i.amount), taxable: Number(i.taxable), tax: Number(i.tax) })),
  };
}

/**
 * The form of a Custom / New Bill (also used to edit one): customer, Sl. No., date, typed products, how it is paid, GST choice.
 * keepDate: when editing, the bill's own date stays allowed even if it is now more than a year back.
 */
async function customInput(b, keepDate = '') {
  const name = vStr(b.name ?? '', 'Customer name', 80);
  const phone = vCustPhone(b.phone ?? '');
  if (mbLen(name) < 2) fail('Type the customer name.');
  if (phone === '') fail('Type the customer phone number.');
  const dt = vDate(b.date ?? '', 'Date');
  const sl = vSlno(b.sl_no ?? '');
  if (sl === '') fail('Type the Sl. No. (your bill book number).');
  if (dt > date('Y-m-d')) fail('The date cannot be in the future.');
  if (dt < date('Y-m-d', strtotime('-1 year')) && dt !== keepDate) fail('The date can be at most 1 year back.');
  const items = isArr(b.items) ? Object.values(b.items) : null;
  if (!items || !items.length) fail('Add at least one product.');
  if (items.length > MAX_LINES) fail('Too many items on one bill.');
  const asked = [];
  for (const it of items) {
    if (!isArr(it)) fail('Bad request');
    const pn = vStr(it.name ?? '', 'Product name', 120);
    if (pn === '') fail('Type the product name.');
    const qty = vQty(it.qty ?? null, `Quantity of "${pn}"`);
    if (it.rate === undefined || it.rate === '' || it.rate === null) fail(`Type the price of "${pn}".`);
    const rate = vMoney(it.rate, 'Price');
    if (rate <= 0) fail(`Type the price of "${pn}".`);
    if (rate > MAX_RATE) fail('Price: the amount is too large.');
    const pid = it.product_id === undefined || it.product_id === null || it.product_id === '' ? null : vInt(it.product_id, 'Product', 1, 4294967295);
    asked.push({ name: pn, qty, rate, unit: vUnit(it.unit), hsn: vHsn(it.hsn ?? ''), pid, amount: lineAmount(rate, qty) });
  }
  // product ids that no longer exist (deleted meanwhile) are simply not linked
  const ids = [...new Set(asked.map(x => x.pid).filter(Boolean))];
  if (ids.length) {
    const have = new Set((await q(`SELECT id FROM {products} WHERE id IN (${ids.map(() => '?').join(',')})`, ids)).cols.map(int));
    for (const x of asked) if (x.pid && !have.has(x.pid)) x.pid = null;
  }
  const paidBy = b.paid_by === undefined || b.paid_by === '' || b.paid_by === null ? 'Later' : b.paid_by;
  if (!['Cash', 'UPI', 'Later'].includes(paidBy)) fail('Choose how the bill is paid: Cash, UPI or Pay later.');
  // advance (Pay later only) is optional: empty = ₹0 (the whole total goes to Pay later)
  const a = paidBy === 'Later' ? b.advance : 0;
  const adv = (a === undefined || a === '' || a === null || (typeof a === 'string' && /^[ \t\n\x0B\f\r]*0+(\.0+)?[ \t\n\x0B\f\r]*$/.test(a)) || a === 0) ? 0 : vMoney(a, 'Advance');
  if (adv < 0) fail('Advance: please type a correct amount.');
  const advBy = adv > 0 ? (b.advance_by ?? '') : '';
  if (adv > 0 && !['Cash', 'UPI'].includes(advBy)) fail('Choose how the advance was paid: Cash or UPI.');
  // GST on this bill: one of the saved GST numbers ('' or not sent = No GST); its own GST % is added
  const sellerGstin = await vBillGstin(b.gstin ?? '');
  // the buyer's GSTIN (business customer, optional): printed on the bill; another state than ours = IGST
  const custGstin = vGstin(b.customer_gstin ?? '');

  return { name, phone, dt, sl, asked, paidBy, adv, advBy, sellerGstin, custGstin };
}

/** GST + totals for typed products, the same for a new bill and an edited one (inside the transaction). */
/** Inter-state supply: the buyer's GSTIN is from another state (first 2 digits) than the shop GSTIN on the bill. */
export const isInterState = (sellerGstin, custGstin) => !!sellerGstin && !!custGstin && sellerGstin.slice(0, 2) !== custGstin.slice(0, 2);

async function customTotals(asked, adv, sellerGstin, custGstin) {
  // the picked GST number's own GST % decides; 0 % (or No GST) = no GST added
  const grate = await gstinRate(sellerGstin);
  const gmode = sellerGstin && grate > 0 ? (str((await q('SELECT bill_gst_mode FROM {settings} WHERE id = 1')).col) || 'add') : 'none';
  const g = billGst(asked.map(x => x.amount), gmode, grate, isInterState(sellerGstin, custGstin));
  if (g.total > 99_999_999_999) { await rollback(); fail('Bill total is too large.'); }
  if (adv > g.total) { await rollback(); fail('The advance is more than the bill total (₹' + money(g.total) + ').'); }
  return { g, gmode, grate };
}

/** The customer row (by phone): made on the first bill; a GSTIN typed on a bill is remembered for next time. Returns its id. */
async function upsertCustomer(name, phone, custGstin, touch) {
  await q(`INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE name = VALUES(name), gstin = IF(VALUES(gstin) <> '', VALUES(gstin), gstin)${touch ? ', last_bill_at = NOW()' : ''}`, [name, phone, custGstin]);
  return int((await q('SELECT id FROM {customers} WHERE phone = ?', [phone])).col);
}
/** Bill lines (inside the caller's transaction) */
async function insertLines(bid, asked, g) {
  for (let k = 0; k < asked.length; k++) {
    const x = asked[k];
    await q('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, unit, rate, amount, taxable, tax, sort) VALUES (?, ?, ?, "", ?, ?, ?, ?, ?, ?, ?, ?)',
      [bid, x.pid, x.name, x.hsn, qtyText(x.qty), x.unit, money(x.rate), money(x.amount), money(g.lines[k][0]), money(g.lines[k][1]), k]);
  }
}
/** Keeps the bill (row + lines) as it is now, before it is edited / cancelled / deleted. The row must be locked. */
async function saveRevision(bill, action, uid) {
  const lines = (await q('SELECT product_id, name, details, hsn, qty, unit, rate, amount, taxable, tax, sort FROM {bill_items} WHERE bill_id = ? ORDER BY sort', [bill.id])).rows;
  await q('INSERT INTO {bill_revisions} (bill_id, bill_no, version, action, snapshot, user_id, at) VALUES (?, ?, ?, ?, ?, ?, NOW())',
    [int(bill.id), int(bill.bill_no), int(bill.version ?? 0), action, JSON.stringify({ bill, lines }), uid]);
}
/** Runs a write transaction, trying again (up to 3 times) when MySQL reports a deadlock / lock wait timeout. */
async function inTransaction(fn) {
  for (let attempt = 1; ; attempt++) {
    await begin();
    try {
      const r = await fn();
      await commit();
      return r;
    } catch (e) {
      await rollback();
      if (!(e instanceof Reply) && isRetryable(e) && attempt < 3) { await sleep(50 * attempt); continue; }
      throw e;
    }
  }
}

/**
 * Custom Bill: products typed by hand (not from Products), a date (today or earlier), an advance paid now.
 * Saved as a normal bill (same numbering, GST setting, reports) with kind = custom.
 * paid_by: Cash / UPI = paid in full now; Later (default) = the balance (total - advance) is owed like Pay later.
 */
export async function rBillsCustom() {
  const u = await needAuth();
  const b = body();
  const ref = strOf(b.ref ?? '', 'Reference');
  if (!/^[a-f0-9]{32}$/.test(ref)) fail('Bad request');
  const { name, phone, dt, sl, asked, paidBy, adv, advBy, sellerGstin, custGstin } = await customInput(b);

  let rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col;
  if (rid) out({ bill: await billFull(int(rid)), repeat: true });   // same tap sent twice

  const device = mbSubstr(await deviceLabel(await trustedDeviceId()), 0, 100);
  let no, total, bid;
  try {
    await inTransaction(async () => {
      const { g, gmode, grate } = await customTotals(asked, adv, sellerGstin, custGstin);
      total = g.total;

      no = int((await q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')).col);
      await q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [no + 1]);
      const cid = await upsertCustomer(name, phone, custGstin, true);
      const r = await q(`INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, seller_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off, items_count, paid_by, kind, advance, advance_by, created_by, device_name, client_ref)
             VALUES (?, ?, ?, CURTIME(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "custom", ?, ?, ?, ?, ?)`,
        [no, sl, dt, cid, name, phone, custGstin, sellerGstin, money(total), gmode, gmode === 'none' ? '0.00' : numberFormat(grate, 2, '.', ''), money(g.taxable),
          money(g.cgst), money(g.sgst), money(g.igst), money(g.round_off), piecesOf(asked), paidBy, money(adv), advBy, int(u.id), device, ref]);
      bid = int(r.insertId);
      await insertLines(bid, asked, g);
      await syncDues(cid);   // the customer's running Pay later balance
    });
  } catch (e) {
    if (e instanceof Reply) throw e;
    if (e?.errno === 1062 && (rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col)) out({ bill: await billFull(int(rid)), repeat: true });
    throw e;
  }
  await audit(int(u.id), 'bill_custom', `No.${no} ₹` + money(total) + (paidBy !== 'Later' ? ` paid ${paidBy}` : '') + ' advance ₹' + money(adv) + (truthy(advBy) ? ` ${advBy}` : '') + (dt !== date('Y-m-d') ? ` date ${dt}` : ''));
  out({ bill: await billFull(bid) });
}

/** [where, args, from, to, search] for the bill list / export. */
async function billWhere() {
  let [from, to] = await dateRange();
  if (((await me())?.role ?? '') !== 'owner') {   // staff: last 7 days only
    const min = date('Y-m-d', strtotime('-6 days'));
    from = from > min ? from : min;
    if (to < from) to = from;
  }
  let w = 'bill_date BETWEEN ? AND ?'; const a = [from, to];
  const qv = vStr(qs('q') ?? '', 'Search', 80);
  if (qv !== '') {
    const like = '%' + likeEsc(qv) + '%';
    const isNumber = /^[0-9 \t\n\x0B\f\r+\-]+$/.test(qv);          // phone search only when the search is just a number
    const digits = isNumber ? qv.replace(/\D/g, '') : '';
    const allDigits = /^[0-9]+$/.test(qv);
    w += ' AND (customer_name LIKE ? OR customer_phone LIKE ? OR sl_no = ?' + (allDigits ? ' OR bill_no = ?' : '') + ')';
    a.push(like, digits !== '' ? '%' + digits + '%' : '~~none~~', qv);
    if (allDigits) a.push(Number(qv));
  }
  return [w, a, from, to, qv];
}

export async function rBillsList() {
  const actor = await needAuth();
  const [w, a, from, to, qv] = await billWhere();
  const page = vInt(qs('page') ?? '1', 'page', 1, 100000);
  const digits = qv.replace(/\D/g, '');
  const owner = actor.role === 'owner';

  const [rows, sum, custRow] = await Promise.all([
    qr(`SELECT id, bill_no, sl_no, bill_date, bill_time, customer_name, customer_phone, total, items_count, paid_by, kind, advance, status, device_name,
               (SELECT GROUP_CONCAT(CONCAT(name, IF(qty <> 1 OR unit <> '', CONCAT(' ×', ${QTY_TXT}, IF(unit <> '', CONCAT(' ', unit), '')), '')) ORDER BY sort SEPARATOR '\u001f') FROM {bill_items} WHERE bill_id = bills.id) items
          FROM {bills} bills WHERE ${w} ORDER BY bill_no DESC LIMIT 200 OFFSET ` + ((page - 1) * 200), a).then(r => r.rows),
    qr(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total,
               COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Cash' THEN total WHEN status='ok' AND advance_by='Cash' THEN advance END),0) cash,
               COALESCE(SUM(CASE WHEN status='ok' AND paid_by='UPI' THEN total WHEN status='ok' AND advance_by='UPI' THEN advance END),0) upi,
               COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Later' THEN total - advance END),0) later,
               COALESCE(SUM(status='cancelled'),0) cancelled FROM {bills} WHERE ${w}`, a).then(r => r.row),
    owner && digits.length === 10
      ? qr("SELECT COUNT(*) n, MIN(bill_date) since, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total, MAX(customer_name) name FROM {bills} WHERE customer_phone = ?", [digits]).then(r => r.row)
      : Promise.resolve(null),
  ]);
  const cust = custRow && int(custRow.n) > 0
    ? { name: custRow.name, phone: digits, bills: int(custRow.n), since: custRow.since, total: Number(custRow.total) }
    : null;
  out({ from, to, page,
    summary: owner ? { bills: int(sum.n), total: Number(sum.total), cash: Number(sum.cash), upi: Number(sum.upi), later: Number(sum.later), cancelled: int(sum.cancelled) }
      : { bills: int(sum.n), total: null, cash: null, upi: null, later: null, cancelled: int(sum.cancelled) },
    customer: owner ? cust : null,
    bills: rows.map(r => ({ id: int(r.id), bill_no: int(r.bill_no), sl_no: str(r.sl_no), date: r.bill_date, time: str(r.bill_time).slice(0, 5),
      name: r.customer_name, phone: r.customer_phone, total: Number(r.total), pieces: int(r.items_count),
      paid_by: r.paid_by, kind: str(r.kind), advance: Number(r.advance), status: r.status, items: str(r.items), device: str(r.device_name) })) });
}

/** Suggested Sl. No. for the next bill: SABSN_001, SABSN_002 … (highest SABSN_n used so far + 1, cancelled bills count too). */
const SLNO_PREFIX = 'SABSN_';
const SLNO_LIKE = SLNO_PREFIX.replaceAll('_', '\\_') + '%';   // 'SABSN\_%' for LIKE ("_" is a wildcard there)
export async function rBillsNextSlno() {
  await needAuth();
  // LIKE 'PREFIX%' reads only those rows through idx_sl_no; REGEXP then keeps the numbered ones
  const max = (await q(`SELECT MAX(CAST(SUBSTRING(sl_no, ?) AS UNSIGNED)) FROM {bills} WHERE sl_no LIKE ? AND sl_no REGEXP ?`,
    [SLNO_PREFIX.length + 1, SLNO_LIKE, '^' + SLNO_PREFIX + '[0-9]+$'])).col;
  const n = int(max ?? 0) + 1;
  out({ sl_no: SLNO_PREFIX + String(n).padStart(3, '0') });
}

export async function rBillsGet() {
  await needAuth();
  const id = vInt(qs('id') ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const b = await billFull(id);
  if (!b) fail('Bill not found.', 404);
  // staff see the last 7 days only (same rule as the bills list): no opening older bills by id
  if (((await me())?.role ?? '') !== 'owner' && b.date < date('Y-m-d', strtotime('-6 days'))) fail('Bill not found.', 404);
  out({ bill: b });
}

export async function rBillsCancel() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const reason = vStr(b.reason ?? '', 'Reason', 160);
  if (mbLen(reason) < 3) fail('Please write the reason (at least 3 letters).');
  const row = (await q('SELECT id, password_hash FROM {users} WHERE id = ?', [int(o.id)])).row ?? null;
  if (typeof b.password !== 'string' || !(await passwordOk(row, b.password))) { await audit(int(o.id), 'cancel_pass_fail', `#${id}`); await pinGuardFail('cancel bill'); }
  // one transaction: the bill, its saved copy and the customer's Pay later balance change together (or not at all)
  const no = await inTransaction(async () => {
    const cb = (await q('SELECT * FROM {bills} WHERE id = ? FOR UPDATE', [id])).row;
    if (!cb || cb.status !== 'ok') fail('Bill not found or already cancelled.', 409);
    await saveRevision(cb, 'cancel', int(o.id));
    await q("UPDATE {bills} SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW(), version = version + 1, updated_at = NOW() WHERE id = ?", [reason, int(o.id), id]);
    await syncDues(cb.customer_id);
    return cb.bill_no;
  });
  await audit(int(o.id), 'bill_cancel', `No.${str(no)}: ${reason}`);
  out({ bill: await billFull(id) });
}

/**
 * Edit a bill (owner): the same form as New Bill. The bill keeps its id, running number, time and who made it;
 * customer, Sl. No., date, products, GST and payment are replaced. Not for cancelled bills.
 */
export async function rBillsUpdate() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  // the version the form was opened with (older apps send none: then only the status check applies)
  const seen = b.version === undefined || b.version === null || b.version === '' ? null : vInt(b.version, 'version', 0, 4294967295);
  const first = (await q('SELECT bill_date FROM {bills} WHERE id = ?', [id])).row;
  if (!first) fail('Bill not found.', 404);
  const { name, phone, dt, sl, asked, paidBy, adv, advBy, sellerGstin, custGstin } = await customInput(b, str(first.bill_date).slice(0, 10));
  let total, old;
  await inTransaction(async () => {
    // locked: a cancel or another edit on a second device waits for this one, and is then checked again
    old = (await q('SELECT * FROM {bills} WHERE id = ? FOR UPDATE', [id])).row;
    if (!old) fail('Bill not found.', 404);
    if (old.status !== 'ok') fail('This bill was cancelled meanwhile: it cannot be edited.', 409);
    if (seen !== null && int(old.version) !== seen) fail('This bill was changed on another device after you opened it. Open it again to see the latest version.', 409, { code: 'bill_changed' });
    const { g, gmode, grate } = await customTotals(asked, adv, sellerGstin, custGstin);
    total = g.total;
    await saveRevision(old, 'edit', int(o.id));
    const cid = await upsertCustomer(name, phone, custGstin, false);
    await q(`UPDATE {bills} SET sl_no = ?, bill_date = ?, customer_id = ?, customer_name = ?, customer_phone = ?, customer_gstin = ?, seller_gstin = ?,
             total = ?, gst_mode = ?, gst_rate = ?, taxable = ?, cgst = ?, sgst = ?, igst = ?, round_off = ?, items_count = ?,
             paid_by = ?, kind = "custom", advance = ?, advance_by = ?, version = version + 1, updated_at = NOW() WHERE id = ? AND status = 'ok'`,
      [sl, dt, cid, name, phone, custGstin, sellerGstin, money(total), gmode, gmode === 'none' ? '0.00' : numberFormat(grate, 2, '.', ''), money(g.taxable),
        money(g.cgst), money(g.sgst), money(g.igst), money(g.round_off), piecesOf(asked), paidBy, money(adv), advBy, id]);
    await q('DELETE FROM {bill_items} WHERE bill_id = ?', [id]);
    await insertLines(id, asked, g);
    await syncDues(old.customer_id, cid);   // old and new customer (the bill may have moved)
  });
  const was = str(old.bill_date).slice(0, 10);
  await audit(int(o.id), 'bill_edit', `No.${str(old.bill_no)} Sl.${sl} ₹` + money(total) + ` ${paidBy}` + (dt !== was ? ` date ${was}→${dt}` : ''));
  out({ bill: await billFull(id) });
}

/**
 * Delete a bill for good (owner + password). Its products go with it; money already received on Pay later stays
 * with the customer. Cancelling (which keeps the record) is the safer choice.
 */
export async function rBillsDelete() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const row = (await q('SELECT id, password_hash FROM {users} WHERE id = ?', [int(o.id)])).row ?? null;
  if (typeof b.password !== 'string' || !(await passwordOk(row, b.password))) { await audit(int(o.id), 'delete_pass_fail', `#${id}`); await pinGuardFail('delete bill'); }
  const bill = await inTransaction(async () => {
    const row = (await q('SELECT * FROM {bills} WHERE id = ? FOR UPDATE', [id])).row;
    if (!row) fail('Bill not found.', 404);
    await saveRevision(row, 'delete', int(o.id));   // a full copy stays in bill_revisions
    await q('DELETE FROM {bill_items} WHERE bill_id = ?', [id]);
    await q('DELETE FROM {bills} WHERE id = ?', [id]);
    await syncDues(row.customer_id);
    return row;
  });
  await audit(int(o.id), 'bill_delete', `No.${str(bill.bill_no)} Sl.${str(bill.sl_no)} ${str(bill.customer_name)} ₹${money(Number(bill.total))} ${str(bill.bill_date).slice(0, 10)}`);
  out({ ok: true });
}

/**
 * Bills as an Excel file (.xlsx): one row per bill + a totals row. Dates are written as dd-mm-yyyy text so Excel always
 * shows them. "GSTIN" is the GST number picked on that bill (older bills: the Settings GSTIN); a Customer GSTIN column is
 * added only when some bill has one. Tax is one "GST amount" column (no CGST / SGST / IGST / round-off split).
 */
export async function rBillsExport() {
  const u = await needOwner();   // customer list is sensitive: owner only
  const [w, a, from, to] = await billWhere();
  const shopGstin = str((await q('SELECT gstin FROM {settings} WHERE id = 1')).col ?? '');
  const list = (await q(`SELECT b.*, (SELECT GROUP_CONCAT(CONCAT(name, ' x', ${QTY_TXT}, IF(unit <> '', CONCAT(' ', unit), ''), ' @ ', rate) ORDER BY sort SEPARATOR '; ') FROM {bill_items} WHERE bill_id = b.id) items
             FROM {bills} b WHERE ${w} ORDER BY b.bill_date, b.bill_time, b.bill_no`, a)).rows;
  const withCustGstin = list.some(r => str(r.customer_gstin) !== '');
  const B = t => ['b', t];
  const head = ['Sl. No.', 'Date', 'Time', 'Customer', 'Phone', 'GSTIN', ...(withCustGstin ? ['Customer GSTIN'] : []), 'Items', 'Pieces',
    'Paid by', 'Advance paid', 'Balance due', 'Amount before GST', 'GST %', 'GST amount', 'Total', 'Status', 'Cancel reason'].map(B);
  const rows = [head];
  const sum = { pcs: 0, adv: 0, bal: 0, taxable: 0, gst: 0, total: 0 };
  for (const r of list) {
    const ok = r.status === 'ok';
    const taxed = r.gst_mode !== 'none';
    const gst = (toPaise(r.cgst) + toPaise(r.sgst) + toPaise(r.igst)) / 100;
    const later = r.paid_by === 'Later';
    const adv = later ? Number(r.advance) : 0;
    const bal = later ? (toPaise(r.total) - toPaise(r.advance)) / 100 : 0;
    const paid = later ? (adv > 0 ? `Pay later · advance ${str(r.advance_by)}` : 'Pay later') : r.paid_by;
    rows.push([
      (r.sl_no ?? '') !== '' ? r.sl_no : String(r.bill_no),
      date('d-m-Y', strtotime(str(r.bill_date).slice(0, 10))),
      str(r.bill_time).slice(0, 5),
      r.customer_name, r.customer_phone,
      r.seller_gstin === null || r.seller_gstin === undefined ? shopGstin : str(r.seller_gstin),
      ...(withCustGstin ? [str(r.customer_gstin)] : []),
      r.items ?? '', int(r.items_count), paid,
      later ? xFloat(adv) : '', later ? xFloat(bal) : '',
      xFloat(r.taxable),
      taxed ? Number(r.gst_rate) + '%' + (r.gst_mode === 'incl' ? ' (in price)' : '') : 'No GST',
      xFloat(gst), xFloat(r.total),
      ok ? 'OK' : 'Cancelled', r.cancel_reason ?? '',
    ]);
    // totals added up in paise (whole numbers): no floating-point drift over thousands of bills
    if (ok) { sum.pcs += int(r.items_count); sum.adv += toPaise(adv); sum.bal += Math.round(bal * 100); sum.taxable += toPaise(r.taxable); sum.gst += Math.round(gst * 100); sum.total += toPaise(r.total); }
  }
  const lead = withCustGstin ? 7 : 6;   // columns before "Items"
  rows.push([]);
  rows.push([B(`Total · ${list.filter(r => r.status === 'ok').length} bills (cancelled not counted)`), ...Array(lead - 1).fill(''), '', sum.pcs, '',
    xFloat(sum.adv / 100), xFloat(sum.bal / 100), xFloat(sum.taxable / 100), '', xFloat(sum.gst / 100), xFloat(sum.total / 100)]);
  await audit(int(u.id), 'bills_export', `${from}..${to} ` + list.length + ' bills');
  sendXlsx(await shopFileName() + '-Bills-' + date('d-M-Y', strtotime(from)) + '-to-' + date('d-M-Y', strtotime(to)) + '.xlsx', { Bills: rows });
}

export async function rCustomersLookup() {
  await needAuth();
  const phone = vCustPhone(qs('phone') ?? '');
  if (phone === '') out({ customer: null });
  const c = (await q('SELECT name, gstin FROM {customers} WHERE phone = ?', [phone])).row;
  out({ customer: c ?? null });
}

/* ---------------- Pay later (dues) ---------------- */
/**
 * paise each customer still owes: Pay later bills (not cancelled) minus money received.
 * ids = null → every customer. Returns a plain object { customerId: paise } (the PHP id-keyed array).
 */
/**
 * Pay later owed per customer, in paise, read from customers.due_paise (kept by syncDues on every bill / payment change).
 * Cost: one indexed read, however many bills the shop has made.
 */
export async function duesByCustomer(ids = null) {
  if (Array.isArray(ids) && ids.length === 0) return {};
  const inq = ids === null ? '' : ' AND id IN (' + ids.map(int).join(',') + ')';
  const res = {};
  for (const r of (await qr(`SELECT id, due_paise FROM {customers} WHERE due_paise <> 0${inq}`)).rows) res[int(r.id)] = Number(r.due_paise);
  return res;
}

/** Recompute the running Pay later balance of these customers from their bills and payments (inside the caller's transaction). */
export async function syncDues(...ids) {
  const list = [...new Set(ids.filter(x => x !== null && x !== undefined).map(int).filter(x => x > 0))];
  if (!list.length) return;
  await q(`UPDATE {customers} c SET c.due_paise = ROUND(100 * (
             COALESCE((SELECT SUM(b.total - b.advance) FROM {bills} b WHERE b.customer_id = c.id AND b.paid_by = 'Later' AND b.status = 'ok'), 0)
           - COALESCE((SELECT SUM(p.amount) FROM {dues_payments} p WHERE p.customer_id = c.id), 0)))
           WHERE c.id IN (${list.map(() => '?').join(',')})`, list);
}

/** Pay later owed per customer worked out from every bill and payment (exact; used where money is taken). */
export async function duesFromBills(ids = null) {
  if (Array.isArray(ids) && ids.length === 0) return {};
  const inq = ids === null ? '' : ' AND customer_id IN (' + ids.map(int).join(',') + ')';
  const res = {};
  const [owed, paid] = await Promise.all([
    qr(`SELECT customer_id, SUM(total - advance) t FROM {bills} WHERE paid_by = 'Later' AND status = 'ok' AND customer_id IS NOT NULL${inq} GROUP BY customer_id`),
    qr(`SELECT customer_id, SUM(amount) t FROM {dues_payments} WHERE 1=1${inq} GROUP BY customer_id`),
  ]);
  for (const r of owed.rows) res[int(r.customer_id)] = toPaise(r.t);
  for (const r of paid.rows) res[int(r.customer_id)] = (res[int(r.customer_id)] ?? 0) - toPaise(r.t);
  return res;
}
/** Who owes how much (biggest first) + the total. */
export async function rDuesList() {
  await needOwner();
  await kvPut('dues_seen_' + shopId(), String(int((await q("SELECT COALESCE(MAX(id), 0) FROM {bills} WHERE paid_by = 'Later'")).col)));   // the red number on Pay later goes away
  const due = Object.fromEntries(Object.entries(await duesByCustomer()).filter(([, v]) => v > 0));
  const list = [];
  const ids = Object.keys(due);
  if (ids.length) {
    const inq = ids.map(int).join(',');
    const info = (await q(`SELECT c.id, c.name, c.phone, (SELECT MIN(bill_date) FROM {bills} WHERE customer_id = c.id AND paid_by = 'Later' AND status = 'ok') since,
                          (SELECT COUNT(*) FROM {bills} WHERE customer_id = c.id AND paid_by = 'Later' AND status = 'ok') bills FROM {customers} c WHERE c.id IN (${inq})`)).rows;
    for (const c of info) list.push({ id: int(c.id), name: c.name, phone: str(c.phone), due: due[int(c.id)] / 100, since: c.since, bills: int(c.bills) });
    list.sort((x, y) => y.due - x.due);
  }
  out({ customers: list, total: Object.values(due).reduce((s, v) => s + v, 0) / 100, shop: str((await q('SELECT shop_name FROM {settings} WHERE id = 1')).col) });
}
/** One customer: their Pay later bills and the money received. */
export async function rDuesCustomer() {
  await needOwner();
  const id = vInt(qs('id') ?? null, 'Customer', 1, Number.MAX_SAFE_INTEGER);
  const c = (await q('SELECT id, name, phone FROM {customers} WHERE id = ?', [id])).row;
  if (!c) fail('Customer not found.', 404);
  const bills = (await q("SELECT id, bill_no, sl_no, bill_date, total, advance, kind, status, items_count FROM {bills} WHERE customer_id = ? AND paid_by = 'Later' ORDER BY bill_date DESC, bill_no DESC LIMIT 200", [id])).rows;
  const pays = (await q('SELECT amount, method, paid_at, note FROM {dues_payments} WHERE customer_id = ? ORDER BY paid_at DESC, id DESC LIMIT 200', [id])).rows;
  out({ customer: { id: int(c.id), name: c.name, phone: str(c.phone), due: ((await duesFromBills([id]))[id] ?? 0) / 100 },
    bills: bills.map(x => ({ id: int(x.id), bill_no: int(x.bill_no), sl_no: str(x.sl_no), date: x.bill_date, total: Number(x.total), advance: Number(x.advance), kind: str(x.kind), status: x.status, pieces: int(x.items_count) })),
    payments: pays.map(p => ({ amount: Number(p.amount), method: p.method, at: str(p.paid_at), note: str(p.note) })) });
}
/** "Received money": full or part of what the customer owes, by Cash or UPI. */
export async function rDuesPay() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.customer_id ?? null, 'Customer', 1, Number.MAX_SAFE_INTEGER);
  const amt = vMoney(b.amount ?? null, 'Amount');
  const method = b.method ?? '';
  if (!['Cash', 'UPI'].includes(method)) fail('Choose Cash or UPI.');
  const note = vStr(b.note ?? '', 'Note', 120);
  if (amt <= 0) fail('Type the amount received.');
  await begin();
  const c = (await q('SELECT id, name FROM {customers} WHERE id = ? FOR UPDATE', [id])).row;
  if (!c) { await rollback(); fail('Customer not found.', 404); }
  const due = (await duesFromBills([id]))[id] ?? 0;   // exact, from the bills (the customer row is locked)
  if (amt > due) { await rollback(); fail('This is more than the customer owes (₹' + numberFormat(due / 100, 2) + ').', 409); }
  await q('INSERT INTO {dues_payments} (customer_id, amount, method, note, paid_at, created_by) VALUES (?, ?, ?, ?, NOW(), ?)', [id, money(amt), method, note, int(o.id)]);
  await syncDues(id);
  await commit();
  await audit(int(o.id), 'due_received', c.name + ' ₹' + money(amt) + ` ${method}`);
  out({ ok: true, due: (due - amt) / 100 });
}
