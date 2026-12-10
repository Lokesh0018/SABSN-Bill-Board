/**
 * The shop's GST numbers (GST page): list, add / edit, delete. New Bill offers them in its GST box; the one picked is
 * saved on the bill (bills.seller_gstin) and printed on it.
 */
import { q, out, fail, body, needAuth, needOwner, audit, vInt, vStr, vGstin } from '../core.js';

const int = v => Math.trunc(Number(v) || 0);
const str = v => (v === null || v === undefined ? '' : String(v));

const row = r => ({ id: int(r.id), gstin: str(r.gstin), name: str(r.name ?? ''), bills: int(r.bills ?? 0) });

/** Every GST number with how many bills use it (anyone logged in: New Bill needs the list) */
export async function rGstinsList() {
  await needAuth();
  const rows = (await q(`SELECT g.id, g.gstin, g.name, (SELECT COUNT(*) FROM {bills} b WHERE b.seller_gstin = g.gstin) bills
                         FROM {gst_numbers} g ORDER BY g.id`)).rows;
  out({ gstins: rows.map(row) });
}

/** Add (no id) or change a GST number. Changing the number itself keeps old bills as they were printed. */
export async function rGstinsSave() {
  const o = await needOwner();
  const b = body();
  const id = b.id !== undefined && b.id !== null && b.id !== '' ? vInt(b.id, 'id', 1, Number.MAX_SAFE_INTEGER) : null;
  const gstin = vGstin(b.gstin ?? '');
  if (gstin === '') fail('Type the GST number (15 letters and numbers).');
  const name = vStr(b.name ?? '', 'Name', 80);
  const dup = (await q('SELECT id FROM {gst_numbers} WHERE gstin = ? AND id <> ?', [gstin, id ?? 0])).col;
  if (dup) fail('This GST number is already saved.', 409);
  let gid = id;
  if (id) {
    const n = (await q('UPDATE {gst_numbers} SET gstin = ?, name = ? WHERE id = ?', [gstin, name, id])).affected;
    if (!n && !(await q('SELECT id FROM {gst_numbers} WHERE id = ?', [id])).col) fail('GST number not found.', 404);
    await audit(int(o.id), 'gstin_edit', `#${id} ${gstin} ${name}`);
  } else {
    gid = int((await q('INSERT INTO {gst_numbers} (gstin, name) VALUES (?, ?)', [gstin, name])).insertId);
    await audit(int(o.id), 'gstin_add', `${gstin} ${name}`);
  }
  const r = (await q(`SELECT g.id, g.gstin, g.name, (SELECT COUNT(*) FROM {bills} b WHERE b.seller_gstin = g.gstin) bills FROM {gst_numbers} g WHERE g.id = ?`, [gid])).row;
  out({ gstin: row(r) });
}

/** Remove a GST number from the list. Bills already made keep the number printed on them. */
export async function rGstinsDelete() {
  const o = await needOwner();
  const id = vInt(body().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const g = (await q('SELECT gstin FROM {gst_numbers} WHERE id = ?', [id])).row;
  if (!g) fail('GST number not found.', 404);
  await q('DELETE FROM {gst_numbers} WHERE id = ?', [id]);
  await audit(int(o.id), 'gstin_delete', `#${id} ${str(g.gstin)}`);
  out({ ok: true });
}

/** For a bill: '' (No GST) or a saved GST number; anything else is refused. */
export async function vBillGstin(v) {
  const g = vGstin(v ?? '');
  if (g === '') return '';
  if (!(await q('SELECT id FROM {gst_numbers} WHERE gstin = ?', [g])).col) fail('Pick one of the saved GST numbers (GST page), or No GST.');
  return g;
}
