/** Bills: create (atomic numbering, the owner types every price), history, view, cancel, CSV export; customers + Pay later dues. (port of api/lib/bills.php) */
import {
  Reply, q, out, fail, body, qs, needAuth, needOwner, me, pinGuardFail, audit, kvPut, shopId, begin, commit, rollback,
  strOf, vStr, vInt, vMoney, vPhone, vCustPhone, vGstin, vDate, money, toPaise, date, strtotime, mbLen, mbSubstr, numberFormat, phpRound,
  shopFileName,
} from '../core.js';
import { deviceLabel, passwordOk, trustedDeviceId } from './auth.js';
import { gstPeriodLocked, sendXlsx, xFloat } from './gst.js';
import { dateRange } from './settings.js';
import { vBillGstin, gstinRate } from './gstnumbers.js';

export const MAX_LINES = 200;
export const PAY_MODES = ['Cash', 'UPI', 'Later'];   // Later = "Pay later": the customer pays at month end (a due)
export const MAX_RATE = 99999999;                    // ₹9,99,999.99 for one piece
export const BILL_GST_RATES = ['0.00', '5.00', '12.00', '18.00', '28.00'];

/* ---- small PHP-like helpers (local) ---- */
/** (int)$v */
const int = v => Math.trunc(Number(v) || 0);
/** (string)$v — null → '' */
const str = v => (v === null || v === undefined ? '' : String(v));
/** PHP truthiness of a DB value / string ('' and '0' are false) */
const truthy = v => !(v === null || v === undefined || v === false || v === 0 || v === '' || v === '0');
/** DECIMAL(…,2) column as PHP PDO gave it: "500.00" */
const dec2 = v => (v === null || v === undefined ? null : Number(v).toFixed(2));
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
export function vSlno(v) {
  v = vStr(v, 'Sl. No.', 20);
  if (v !== '' && !/^[A-Za-z0-9][A-Za-z0-9_/.\- ]*$/.test(v)) fail('Sl. No.: use only numbers, letters, _, - or /');
  return v;
}
export async function billFull(id) {
  const b = (await q('SELECT * FROM {bills} WHERE id = ?', [id])).row;
  if (!b) return null;
  const items = (await q('SELECT product_id, name, details, hsn, qty, rate, amount, taxable, tax FROM {bill_items} WHERE bill_id = ? ORDER BY sort', [id])).rows;
  const by = (await q('SELECT name FROM {users} WHERE id = ?', [int(b.created_by)])).col;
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
    items: items.map(i => ({ name: i.name, details: i.details, hsn: i.hsn, qty: int(i.qty),
      rate: Number(i.rate), amount: Number(i.amount), taxable: Number(i.taxable), tax: Number(i.tax) })),
  };
}

/** The bill's GST mode from the settings row (read inside the bill's transaction). */
async function gstModeOf(set, grate) {
  return (int(set.bill_gst_on) === 1 && grate > 0 && str(set.gstin) !== '' && set.gst_scheme === 'regular') ? str(set.bill_gst_mode) : 'none';
}

export async function rBillsCreate() {
  const u = await needAuth();
  const b = body();
  const ref = strOf(b.ref ?? '', 'Reference');
  if (!/^[a-f0-9]{32}$/.test(ref)) fail('Bad request');
  const name = vStr(b.name ?? '', 'Customer name', 80);
  const phone = vCustPhone(b.phone ?? '');
  const gstin = vGstin(b.gstin ?? '');
  const sl = vSlno(b.sl_no ?? '');
  if (sl === '') fail('Type the Sl. No. (your bill book number).');
  const paid = b.paid_by ?? '';
  if (!PAY_MODES.includes(paid)) fail('Choose Cash, UPI or Pay later.');
  if (mbLen(name) < 2) fail('Type the customer name.');                  // every bill says whom it is for
  if (phone === '') fail('Type the customer phone number.');
  const items = isArr(b.items) ? Object.values(b.items) : null;
  if (!items || !items.length) fail('Add at least one product.');
  if (items.length > MAX_LINES) fail('Too many items on one bill.');
  const want = new Map(); const asked = [];
  for (const it of items) {
    if (!isArr(it)) fail('Bad request');
    const pid = vInt(it.id ?? null, 'Product', 1, Number.MAX_SAFE_INTEGER);
    const qty = vInt(it.qty ?? null, 'Quantity', 1, 9999);
    if (it.rate === undefined || it.rate === '' || it.rate === null) fail('Type the price for every item.');
    const rate = vMoney(it.rate, 'Price');                                        // the owner's price for this bill (no fixed product price)
    if (rate <= 0) fail('Type the price for every item.');
    if (rate > MAX_RATE) fail('Price: the amount is too large.');
    want.set(pid, (want.get(pid) ?? 0) + qty);
    if (want.get(pid) > 9999) fail('Quantity: please enter a number from 1 to 9999');
    asked.push([pid, qty, rate]);
  }

  // same click sent twice → return the bill already made
  let rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col;
  if (rid) out({ bill: await billFull(int(rid)), repeat: true });

  let no, total, gmode, grate, bid;
  await begin();
  try {
    const keys = [...want.keys()];
    const inq = keys.map(() => '?').join(',');
    const rows = (await q(`SELECT id, name, details, hsn, price FROM {products} WHERE active = 1 AND id IN (${inq})`, keys)).rows;
    const byId = new Map(); for (const r of rows) byId.set(int(r.id), r);
    for (const pid of keys) if (!byId.has(pid)) { await rollback(); fail('A product on this bill was removed. Please refresh.', 409); }

    no = int((await q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')).col);
    await q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [no + 1]);

    let cid = null;
    if (phone !== '') {   // always true now: every bill has a mobile number
      await q(`INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, ?, NOW())
               ON DUPLICATE KEY UPDATE name = VALUES(name), gstin = IF(VALUES(gstin) = "", gstin, VALUES(gstin)), last_bill_at = NOW()`, [name, phone, gstin]);
      cid = int((await q('SELECT id FROM {customers} WHERE phone = ?', [phone])).col);
    }
    let pieces = 0; const lines = []; const amounts = [];
    for (const [pid, qty, rate] of asked) {   // one line per item, at the price typed on this bill
      const p = byId.get(pid); const amt = rate * qty;
      pieces += qty; amounts.push(amt);
      lines.push([pid, p.name, p.details, p.hsn, qty, money(rate), money(amt)]);
    }
    // the GST setting is read inside the same transaction, so a bill always uses the setting saved at that moment
    const set = (await q('SELECT gstin, gst_scheme, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')).row;
    grate = Number(set.bill_gst_rate);
    gmode = await gstModeOf(set, grate);
    const inter = gstin !== '' && str(set.gstin).length === 15 && gstin.slice(0, 2) !== str(set.gstin).slice(0, 2);
    const g = billGst(amounts, gmode, grate, inter);
    total = g.total;
    if (total > 99_999_999_999) { await rollback(); fail('Bill total is too large.'); }
    const r = await q(`INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off, items_count, paid_by, created_by, device_name, client_ref)
           VALUES (?, ?, CURDATE(), CURTIME(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [no, sl, cid, name, phone, gstin, money(total), gmode, gmode === 'none' ? '0.00' : numberFormat(grate, 2, '.', ''), money(g.taxable),
        money(g.cgst), money(g.sgst), money(g.igst), money(g.round_off), pieces, paid, int(u.id), mbSubstr(await deviceLabel(await trustedDeviceId()), 0, 100), ref]);
    bid = int(r.insertId);
    for (let k = 0; k < lines.length; k++) {
      await q('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [bid, ...lines[k], money(g.lines[k][0]), money(g.lines[k][1]), k]);
    }
    await commit();
  } catch (e) {
    if (e instanceof Reply) throw e;
    await rollback();
    if (e?.errno === 1062 && (rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col)) out({ bill: await billFull(int(rid)), repeat: true });
    throw e;
  }
  await audit(int(u.id), 'bill_create', `No.${no} ₹` + money(total) + ` ${paid}` + (gmode !== 'none' ? ` GST ${grate}% ${gmode}` : ''));
  out({ bill: await billFull(bid) });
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
  const why = await gstPeriodLocked(dt);
  if (why) fail(why, 409);
  const items = isArr(b.items) ? Object.values(b.items) : null;
  if (!items || !items.length) fail('Add at least one product.');
  if (items.length > MAX_LINES) fail('Too many items on one bill.');
  const asked = [];
  for (const it of items) {
    if (!isArr(it)) fail('Bad request');
    const pn = vStr(it.name ?? '', 'Product name', 120);
    if (pn === '') fail('Type the product name.');
    const qty = vInt(it.qty ?? null, 'Quantity', 1, 9999);
    if (it.rate === undefined || it.rate === '' || it.rate === null) fail(`Type the price of "${pn}".`);
    const rate = vMoney(it.rate, 'Price');
    if (rate <= 0) fail(`Type the price of "${pn}".`);
    if (rate > MAX_RATE) fail('Price: the amount is too large.');
    asked.push([pn, qty, rate]);
  }
  const paidBy = b.paid_by === undefined || b.paid_by === '' || b.paid_by === null ? 'Later' : b.paid_by;
  if (!['Cash', 'UPI', 'Later'].includes(paidBy)) fail('Choose how the bill is paid: Cash, UPI or Pay later.');
  // advance (Pay later only) is optional: empty = ₹0 (the whole total goes to Pay later)
  const a = paidBy === 'Later' ? b.advance : 0;
  const adv = (a === undefined || a === '' || a === null || (typeof a === 'string' && /^[ \t\n\x0B\f\r]*0+(\.0+)?[ \t\n\x0B\f\r]*$/.test(a)) || a === 0) ? 0 : vMoney(a, 'Advance');
  if (adv < 0) fail('Advance: please type a correct amount.');
  const advBy = adv > 0 ? (b.advance_by ?? '') : '';
  if (adv > 0 && !['Cash', 'UPI'].includes(advBy)) fail('Choose how the advance was paid: Cash or UPI.');
  // GST on this bill. New app: `gstin` = one of the saved GST numbers ('' = No GST) → GST on/off follows it.
  // Older apps: `gst` 'on' / 'off' / not sent (the Settings switch), seller GSTIN = the Settings GSTIN.
  let gstPick = b.gst ?? '';
  let sellerGstin = null;
  if (b.gstin !== undefined && b.gstin !== null) {
    sellerGstin = await vBillGstin(b.gstin);
    gstPick = sellerGstin ? 'on' : 'off';
  } else if (!['', 'on', 'off'].includes(gstPick)) fail('Choose GST or No GST.');

  return { name, phone, dt, sl, asked, paidBy, adv, advBy, gstPick, sellerGstin };
}

/** GST + totals for typed products, the same for a new bill and an edited one (inside the transaction). */
async function customTotals(asked, gstPick, adv, sellerGstin = null) {
  const set = (await q('SELECT gstin, gst_scheme, bill_gst_on, bill_gst_rate, bill_gst_mode FROM {settings} WHERE id = 1')).row;
  let grate = Number(set.bill_gst_rate);
  let gmode;
  if (sellerGstin !== null) {
    // a GST number was picked (or No GST): its own GST % decides; 0 % = the number is printed, no GST added
    grate = await gstinRate(sellerGstin);
    gmode = sellerGstin && grate > 0 ? (str(set.bill_gst_mode) || 'add') : 'none';
  } else gmode = gstPick === 'off' ? 'none' : await gstModeOf(gstPick === 'on' ? { ...set, bill_gst_on: 1 } : set, grate);
  const g = billGst(asked.map(x => x[2] * x[1]), gmode, grate, false);
  if (g.total > 99_999_999_999) { await rollback(); fail('Bill total is too large.'); }
  if (adv > g.total) { await rollback(); fail('The advance is more than the bill total (₹' + money(g.total) + ').'); }
  return { g, gmode, grate };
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
  const { name, phone, dt, sl, asked, paidBy, adv, advBy, gstPick, sellerGstin } = await customInput(b);

  let rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col;
  if (rid) out({ bill: await billFull(int(rid)), repeat: true });   // same tap sent twice

  let no, total, bid;
  await begin();
  try {
    const { g, gmode, grate } = await customTotals(asked, gstPick, adv, sellerGstin);
    total = g.total;

    no = int((await q('SELECT next_bill_no FROM {settings} WHERE id = 1 FOR UPDATE')).col);
    await q('UPDATE {settings} SET next_bill_no = ? WHERE id = 1', [no + 1]);
    await q(`INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, "", NOW())
           ON DUPLICATE KEY UPDATE name = VALUES(name), last_bill_at = NOW()`, [name, phone]);
    const cid = int((await q('SELECT id FROM {customers} WHERE phone = ?', [phone])).col);
    const pieces = asked.reduce((s, x) => s + x[1], 0);
    const r = await q(`INSERT INTO {bills} (bill_no, sl_no, bill_date, bill_time, customer_id, customer_name, customer_phone, customer_gstin, seller_gstin, total, gst_mode, gst_rate, taxable, cgst, sgst, igst, round_off, items_count, paid_by, kind, advance, advance_by, created_by, device_name, client_ref)
           VALUES (?, ?, ?, CURTIME(), ?, ?, ?, "", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "custom", ?, ?, ?, ?, ?)`,
      [no, sl, dt, cid, name, phone, sellerGstin, money(total), gmode, gmode === 'none' ? '0.00' : numberFormat(grate, 2, '.', ''), money(g.taxable),
        money(g.cgst), money(g.sgst), money(g.igst), money(g.round_off), pieces, paidBy, money(adv), advBy, int(u.id), mbSubstr(await deviceLabel(await trustedDeviceId()), 0, 100), ref]);
    bid = int(r.insertId);
    for (let k = 0; k < asked.length; k++) {
      const [pn, qty, rate] = asked[k];
      await q('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, NULL, ?, "", "", ?, ?, ?, ?, ?, ?)',
        [bid, pn, qty, money(rate), money(rate * qty), money(g.lines[k][0]), money(g.lines[k][1]), k]);
    }
    await commit();
  } catch (e) {
    if (e instanceof Reply) throw e;
    await rollback();
    if (e?.errno === 1062 && (rid = (await q('SELECT id FROM {bills} WHERE client_ref = ?', [ref])).col)) out({ bill: await billFull(int(rid)), repeat: true });
    throw e;
  }
  await audit(int(u.id), 'bill_custom', `No.${no} ₹` + money(total) + (paidBy !== 'Later' ? ` paid ${paidBy}` : '') + ' advance ₹' + money(adv) + (truthy(advBy) ? ` ${advBy}` : '') + (dt !== date('Y-m-d') ? ` date ${dt}` : ''));
  out({ bill: await billFull(bid) });
}

/** [where, args, from, to, search] for the bill list / export. */
export async function billWhere() {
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
  await needAuth();
  const [w, a, from, to, qv] = await billWhere();
  const page = vInt(qs('page') ?? '1', 'page', 1, 100000);
  const rows = (await q(`SELECT id, bill_no, sl_no, bill_date, bill_time, customer_name, customer_phone, total, items_count, paid_by, kind, advance, status, device_name,
                 (SELECT GROUP_CONCAT(CONCAT(name, IF(qty > 1, CONCAT(' ×', qty), '')) ORDER BY sort SEPARATOR '\u001f') FROM {bill_items} WHERE bill_id = bills.id) items
               FROM {bills} bills WHERE ${w} ORDER BY bill_no DESC LIMIT 200 OFFSET ` + ((page - 1) * 200), a)).rows;
  const sum = (await q(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Cash' THEN total WHEN status='ok' AND advance_by='Cash' THEN advance END),0) cash,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='UPI' THEN total WHEN status='ok' AND advance_by='UPI' THEN advance END),0) upi,
                     COALESCE(SUM(CASE WHEN status='ok' AND paid_by='Later' THEN total - advance END),0) later,
                     COALESCE(SUM(status='cancelled'),0) cancelled FROM {bills} WHERE ${w}`, a)).row;
  let cust = null;
  const digits = qv.replace(/\D/g, '');
  if (digits.length === 10) {
    const c = (await q("SELECT COUNT(*) n, MIN(bill_date) since, COALESCE(SUM(CASE WHEN status='ok' THEN total END),0) total, MAX(customer_name) name FROM {bills} WHERE customer_phone = ?", [digits])).row;
    if (int(c.n) > 0) cust = { name: c.name, phone: digits, bills: int(c.n), since: c.since, total: Number(c.total) };
  }
  const owner = (await me()).role === 'owner';
  out({ from, to, page,
    summary: owner ? { bills: int(sum.n), total: Number(sum.total), cash: Number(sum.cash), upi: Number(sum.upi), later: Number(sum.later), cancelled: int(sum.cancelled) }
      : { bills: int(sum.n), total: null, cash: null, upi: null, later: null, cancelled: int(sum.cancelled) },
    customer: owner ? cust : null,
    bills: rows.map(r => ({ id: int(r.id), bill_no: int(r.bill_no), sl_no: str(r.sl_no), date: r.bill_date, time: str(r.bill_time).slice(0, 5),
      name: r.customer_name, phone: r.customer_phone, total: Number(r.total), pieces: int(r.items_count),
      paid_by: r.paid_by, kind: str(r.kind), advance: Number(r.advance), status: r.status, items: str(r.items), device: str(r.device_name) })) });
}

/** Suggested Sl. No. for the next bill: SABSN_001, SABSN_002 … (highest SABSN_n used so far + 1, cancelled bills count too). */
export const SLNO_PREFIX = 'SABSN_';
export async function rBillsNextSlno() {
  await needAuth();
  const max = (await q(`SELECT MAX(CAST(SUBSTRING(sl_no, ?) AS UNSIGNED)) FROM {bills} WHERE sl_no REGEXP ?`,
    [SLNO_PREFIX.length + 1, '^' + SLNO_PREFIX + '[0-9]+$'])).col;
  const n = int(max ?? 0) + 1;
  out({ sl_no: SLNO_PREFIX + String(n).padStart(3, '0') });
}

export async function rBillsGet() {
  await needAuth();
  const id = vInt(qs('id') ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const b = await billFull(id);
  if (!b) fail('Bill not found.', 404);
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
  const bd = (await q('SELECT bill_date FROM {bills} WHERE id = ?', [id])).col;
  if (truthy(bd)) { const why = await gstPeriodLocked(str(bd)); if (why) fail(why, 409); }
  const n = (await q("UPDATE {bills} SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ? AND status = 'ok'", [reason, int(o.id), id])).affected;
  if (!n) fail('Bill not found or already cancelled.', 409);
  const no = (await q('SELECT bill_no FROM {bills} WHERE id = ?', [id])).col;
  await audit(int(o.id), 'bill_cancel', `No.${str(no)}: ${reason}`);
  out({ bill: await billFull(id) });
}

/**
 * Edit a bill (owner): the same form as New Bill. The bill keeps its id, running number, time and who made it;
 * customer, Sl. No., date, products, GST and payment are replaced. Not for cancelled bills or a filed GST period
 * (old or new date).
 */
export async function rBillsUpdate() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const old = (await q('SELECT id, bill_no, bill_date, status FROM {bills} WHERE id = ?', [id])).row;
  if (!old) fail('Bill not found.', 404);
  if (old.status !== 'ok') fail('A cancelled bill cannot be edited.', 409);
  const was = str(old.bill_date).slice(0, 10);
  const lockOld = await gstPeriodLocked(was);
  if (lockOld) fail(lockOld, 409);
  const { name, phone, dt, sl, asked, paidBy, adv, advBy, gstPick, sellerGstin } = await customInput(b, was);
  let total;
  await begin();
  try {
    const { g, gmode, grate } = await customTotals(asked, gstPick, adv, sellerGstin);
    total = g.total;
    await q(`INSERT INTO {customers} (name, phone, gstin, last_bill_at) VALUES (?, ?, "", NOW())
           ON DUPLICATE KEY UPDATE name = VALUES(name)`, [name, phone]);
    const cid = int((await q('SELECT id FROM {customers} WHERE phone = ?', [phone])).col);
    const pieces = asked.reduce((t, x) => t + x[1], 0);
    await q(`UPDATE {bills} SET sl_no = ?, bill_date = ?, customer_id = ?, customer_name = ?, customer_phone = ?, customer_gstin = "", seller_gstin = ?,
             total = ?, gst_mode = ?, gst_rate = ?, taxable = ?, cgst = ?, sgst = ?, igst = ?, round_off = ?, items_count = ?,
             paid_by = ?, kind = "custom", advance = ?, advance_by = ? WHERE id = ?`,
      [sl, dt, cid, name, phone, sellerGstin, money(total), gmode, gmode === 'none' ? '0.00' : numberFormat(grate, 2, '.', ''), money(g.taxable),
        money(g.cgst), money(g.sgst), money(g.igst), money(g.round_off), pieces, paidBy, money(adv), advBy, id]);
    await q('DELETE FROM {bill_items} WHERE bill_id = ?', [id]);
    for (let k = 0; k < asked.length; k++) {
      const [pn, qty, rate] = asked[k];
      await q('INSERT INTO {bill_items} (bill_id, product_id, name, details, hsn, qty, rate, amount, taxable, tax, sort) VALUES (?, NULL, ?, "", "", ?, ?, ?, ?, ?, ?)',
        [id, pn, qty, money(rate), money(rate * qty), money(g.lines[k][0]), money(g.lines[k][1]), k]);
    }
    await commit();
  } catch (e) {
    if (e instanceof Reply) throw e;
    await rollback();
    throw e;
  }
  await audit(int(o.id), 'bill_edit', `No.${str(old.bill_no)} Sl.${sl} ₹` + money(total) + ` ${paidBy}` + (dt !== was ? ` date ${was}→${dt}` : ''));
  out({ bill: await billFull(id) });
}

/**
 * Delete a bill for good (owner + password). Its products go with it; money already received on Pay later stays
 * with the customer. Not for a filed GST period. Cancelling (which keeps the record) is the safer choice.
 */
export async function rBillsDelete() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const row = (await q('SELECT id, password_hash FROM {users} WHERE id = ?', [int(o.id)])).row ?? null;
  if (typeof b.password !== 'string' || !(await passwordOk(row, b.password))) { await audit(int(o.id), 'delete_pass_fail', `#${id}`); await pinGuardFail('delete bill'); }
  const bill = (await q('SELECT bill_no, sl_no, bill_date, customer_name, total FROM {bills} WHERE id = ?', [id])).row;
  if (!bill) fail('Bill not found.', 404);
  const why = await gstPeriodLocked(str(bill.bill_date).slice(0, 10));
  if (why) fail(why, 409);
  await begin();
  try {
    await q('DELETE FROM {bill_items} WHERE bill_id = ?', [id]);
    await q('DELETE FROM {bills} WHERE id = ?', [id]);
    await commit();
  } catch (e) { await rollback(); throw e; }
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
  const list = (await q(`SELECT b.*, (SELECT GROUP_CONCAT(CONCAT(name, ' x', qty, ' @ ', rate) ORDER BY sort SEPARATOR '; ') FROM {bill_items} WHERE bill_id = b.id) items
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
    if (ok) { sum.pcs += int(r.items_count); sum.adv += adv; sum.bal += bal; sum.taxable += Number(r.taxable); sum.gst += gst; sum.total += Number(r.total); }
  }
  const lead = withCustGstin ? 7 : 6;   // columns before "Items"
  rows.push([]);
  rows.push([B(`Total · ${list.filter(r => r.status === 'ok').length} bills (cancelled not counted)`), ...Array(lead - 1).fill(''), '', sum.pcs, '',
    xFloat(sum.adv), xFloat(sum.bal), xFloat(sum.taxable), '', xFloat(sum.gst), xFloat(sum.total)]);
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

/* ---------------- customers: search by name / mobile ---------------- */
/** Typing "har" in the bill's name box → old customers whose name or mobile matches (newest first), with what they owe. */
export async function rCustomersSearch() {
  await needAuth();
  const qv = vStr(qs('q') ?? '', 'Search', 40);
  if (mbLen(qv) < 2) out({ customers: [] });
  const like = '%' + likeEsc(qv) + '%';
  const digits = qv.replace(/\D/g, '');
  const rows = (await q(`SELECT id, name, phone, gstin FROM {customers} WHERE phone IS NOT NULL AND (name LIKE ? OR phone LIKE ?)
               ORDER BY (name LIKE ?) DESC, last_bill_at DESC LIMIT 20`, [like, digits.length >= 3 ? '%' + digits + '%' : '~~none~~', likeEsc(qv) + '%'])).rows;
  const due = await duesByCustomer(rows.map(r => int(r.id)));
  out({ customers: rows.map(r => ({ id: int(r.id), name: r.name, phone: str(r.phone), gstin: r.gstin, due: (due[int(r.id)] ?? 0) / 100 })) });
}

/* ---------------- Pay later (dues) ---------------- */
/**
 * paise each customer still owes: Pay later bills (not cancelled) minus money received.
 * ids = null → every customer. Returns a plain object { customerId: paise } (the PHP id-keyed array).
 */
export async function duesByCustomer(ids = null) {
  if (Array.isArray(ids) && ids.length === 0) return {};
  const inq = ids === null ? '' : ' AND customer_id IN (' + ids.map(int).join(',') + ')';
  const res = {};
  for (const r of (await q(`SELECT customer_id, SUM(total - advance) t FROM {bills} WHERE paid_by = 'Later' AND status = 'ok' AND customer_id IS NOT NULL${inq} GROUP BY customer_id`)).rows) res[int(r.customer_id)] = toPaise(r.t);
  for (const r of (await q(`SELECT customer_id, SUM(amount) t FROM {dues_payments} WHERE 1=1${inq} GROUP BY customer_id`)).rows) res[int(r.customer_id)] = (res[int(r.customer_id)] ?? 0) - toPaise(r.t);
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
  out({ customer: { id: int(c.id), name: c.name, phone: str(c.phone), due: ((await duesByCustomer([id]))[id] ?? 0) / 100 },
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
  const due = (await duesByCustomer([id]))[id] ?? 0;
  if (amt > due) { await rollback(); fail('This is more than the customer owes (₹' + numberFormat(due / 100, 2) + ').', 409); }
  await q('INSERT INTO {dues_payments} (customer_id, amount, method, note, paid_at, created_by) VALUES (?, ?, ?, ?, NOW(), ?)', [id, money(amt), method, note, int(o.id)]);
  await commit();
  await audit(int(o.id), 'due_received', c.name + ' ₹' + money(amt) + ` ${method}`);
  out({ ok: true, due: (due - amt) / 100 });
}
