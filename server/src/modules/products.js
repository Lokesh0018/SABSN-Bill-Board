/** Products: list, add/edit, hide, photo upload, Excel/CSV import, bulk photos, template. (port of api/lib/products.php) */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Unzip, UnzipInflate } from 'fflate';
import { Jimp, defaultFormats, defaultPlugins } from 'jimp';
import {
  Reply, q, out, fail, body, qs, form, files, needAuth, needOwner, audit, shopId, begin, commit,
  vStr, vInt, vMoney, vHsn, vBarcode, money, date, clean, mbLen, mbSubstr, sendCsv, shopFileName, UPLOADS_DIR,
} from '../core.js';

const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const IMPORT_MAX_BYTES = 3 * 1024 * 1024;
const IMPORT_MAX_ROWS = 5000;
/** No built-in category names: the list is only the categories the shop's own products use (the old template had furniture names). */
const DEFAULT_CATS = [];

/* ---- small PHP-like helpers (local) ---- */
/** (int)$v */
const int = v => Math.trunc(Number(v) || 0);
/** PHP falsy for strings: '' and '0' (for `$x ?: 'default'`) */
const falsyStr = s => s === '' || s === '0' || s === null || s === undefined;
/** PHP empty() */
const phpEmpty = v => v === undefined || v === null || v === false || v === 0 || v === '' || v === '0' || (Array.isArray(v) && v.length === 0);
/** PHP basename() (Linux: '/' only) */
const basename = s => { s = String(s ?? '').replace(/\\/g, '/').replace(/\/+$/, ''); const i = s.lastIndexOf('/'); return i >= 0 ? s.slice(i + 1) : s; };
/** PHP trim() default characters */
const phpTrim = s => String(s).replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
/** PHP 8 strtolower (ASCII only) */
const asciiLower = s => String(s).replace(/[A-Z]/g, c => c.toLowerCase());
/** bin2hex(random_bytes(12)) . '.jpg' */
const newPhotoName = () => crypto.randomBytes(12).toString('hex') + '.jpg';

async function uploadsDir() {
  const d = path.join(UPLOADS_DIR, 'products', 's' + int(shopId()));   // each shop its own folder
  await fs.mkdir(d, { recursive: true, mode: 0o755 });
  return d;
}
/** Product row with its category name (products keep only the category id) */
const PRODUCT_SQL = 'SELECT p.*, c.name category FROM {products} p JOIN {categories} c ON c.id = p.category_id';

/** Id of a category by name; made on first use. Exported for the seed / services scripts. */
export async function categoryId(name) {
  const n = String(name || '').trim() || 'Other';
  return int((await q('INSERT INTO {categories} (name) VALUES (?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)', [n])).insertId);
}

function productOut(p) {
  return { id: int(p.id), name: p.name, details: p.details, category: p.category,
    price: Number(p.price), hsn: p.hsn, unit: String(p.unit ?? ''), barcode: p.barcode,
    photo: p.photo ? 'uploads/products/s' + int(shopId()) + '/' + p.photo : null, photo_name: p.photo_name, active: !!int(p.active) };
}

export async function rProductsList() {
  const u = await needAuth();
  const all = (qs('all') ?? '') === '1' && u.role === 'owner';
  const rows = (await q(PRODUCT_SQL + (all ? '' : ' WHERE p.active = 1') + ' ORDER BY c.name, p.name LIMIT 20000')).rows;
  const cats = [...new Set(rows.filter(r => int(r.active)).map(r => String(r.category)))].sort((a, b) => a.localeCompare(b));   // from the rows above, no second query
  out({ products: rows.map(productOut), categories: [...new Set([...DEFAULT_CATS, ...cats.map(String)])] });
}

/** Unit a product is sold in: '' = pieces; kg, bag, L, m … (letters, a dot or a space) */
function vUnit(v) {
  const u = vStr(v ?? '', 'Unit', 12);
  if (u !== '' && !/^[\p{L}][\p{L}. ]*$/u.test(u)) fail('Unit: use letters only, like kg or bag');
  return u;
}

export async function rProductsSave() {
  const o = await needOwner();
  const b = body();
  const id = b.id !== undefined && b.id !== null && b.id !== '' ? vInt(b.id, 'id', 1, Number.MAX_SAFE_INTEGER) : null;
  const old = id ? (await q('SELECT hsn, unit, barcode, details, price FROM {products} WHERE id = ?', [id])).row : null;
  const has = k => Object.prototype.hasOwnProperty.call(b, k);
  const d = [
    vStr(b.name ?? '', 'Product name', 120, true),
    has('details') || !old ? vStr(b.details ?? '', 'Details', 160) : String(old.details ?? ''),   // the edit form sends no details: keep them
    (cat => (falsyStr(cat) ? 'Other' : cat))(vStr(b.category ?? 'Other', 'Category', 60)),   // validated after name/details, like the PHP array
    has('price') || !old ? money((b.price ?? '') === '' || (b.price ?? null) === null ? 0 : vMoney(b.price, 'Price')) : Number(old.price ?? 0).toFixed(2),   // price is typed on every bill now (optional here; kept on edit)
    has('hsn') ? vHsn(b.hsn) : String(old?.hsn ?? ''),          // not sent = kept as it is
    has('barcode') ? vBarcode(b.barcode) : (old?.barcode ?? null),
    has('unit') ? vUnit(b.unit) : String(old?.unit ?? ''),
  ];
  if (d[5] !== null) {
    const dup = (await q('SELECT id, name FROM {products} WHERE barcode = ? AND id <> ?', [d[5], id ?? 0])).row;
    if (dup) fail('This barcode is already used by "' + dup.name + '".', 409);
  }
  let pid = id;
  if (pid) {
    await q('UPDATE {products} SET name=?, details=?, category_id=?, price=?, hsn=?, barcode=?, unit=? WHERE id = ?', [d[0], d[1], await categoryId(d[2]), d[3], d[4], d[5], d[6], pid]);
    if (!(await q('SELECT id FROM {products} WHERE id = ?', [pid])).col) fail('Product not found.', 404);
    await audit(int(o.id), 'product_edit', `#${pid} ${d[0]} ₹${d[3]}`);
  } else {
    const r = await q('INSERT INTO {products} (name, details, category_id, price, hsn, barcode, unit) VALUES (?, ?, ?, ?, ?, ?, ?)', [d[0], d[1], await categoryId(d[2]), d[3], d[4], d[5], d[6]]);
    pid = int(r.insertId);
    await audit(int(o.id), 'product_add', `#${pid} ${d[0]} ₹${d[3]}`);
  }
  out({ product: productOut((await q(PRODUCT_SQL + ' WHERE p.id = ?', [pid])).row) });
}

export async function rProductsHide() {
  const o = await needOwner();
  const b = body();
  const id = vInt(b.id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const active = !phpEmpty(b.show) ? 1 : 0;
  if (!(await q('UPDATE {products} SET active = ? WHERE id = ?', [active, id])).affected && !(await q('SELECT id FROM {products} WHERE id = ?', [id])).col) fail('Product not found.', 404);
  await audit(int(o.id), active ? 'product_show' : 'product_hide', `#${id}`);
  out({ ok: true });
}

/** Delete a product for good. Old bills keep its name, price and amount (they are saved on each bill line). */
export async function rProductsDelete() {
  const o = await needOwner();
  const id = vInt(body().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  const p = (await q('SELECT name, photo FROM {products} WHERE id = ?', [id])).row;
  if (!p) fail('Product not found.', 404);
  await begin();
  await q('UPDATE {bill_items} SET product_id = NULL WHERE product_id = ?', [id]);   // the bill line stays, it just no longer points at the product
  await q('DELETE FROM {products} WHERE id = ?', [id]);
  await commit();
  if (p.photo && /^[a-f0-9]{24}\.jpg$/.test(String(p.photo))) await fs.unlink(path.join(await uploadsDir(), p.photo)).catch(() => {});
  await audit(int(o.id), 'product_delete', `#${id} ${p.name}`);
  out({ ok: true });
}

/* ---------------- photos ---------------- */
/**
 * PHP uploaded($_FILES[...]): checks one uploaded file ({ name, type, data: Buffer, size } from files('x')[0])
 * and returns its bytes (a Buffer) for savePhoto(). Same messages as before.
 */
function uploaded(f) {
  if (f && (f.error === 'too_big' || f.truncated)) fail('Photo is larger than 5 MB.');   // cut off by the upload limit (8 MB): PHP saw the size here
  if (!f || typeof f !== 'object' || f.error) fail('Upload failed. Please try again.');
  if (Number(f.size ?? f.data?.length ?? 0) > PHOTO_MAX_BYTES) fail('Photo is larger than 5 MB.');
  if (!Buffer.isBuffer(f.data)) fail('Upload failed.');
  return f.data;
}

/** getimagesize() + finfo for the 3 allowed types: { type: 'jpeg'|'png'|'webp', w, h } from the file header, or null. */
function imageInfo(b) {
  try {
    if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') {
      return { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    }
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
      let i = 2;
      while (i + 1 < b.length) {
        if (b[i] !== 0xff) return null;
        let m = b[i + 1];
        if (m === 0xff) { i++; continue; }                                   // fill bytes
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }   // no length
        if (m === 0xd9 || m === 0xda) return null;                         // end / scan before a frame header
        if (i + 9 > b.length) return null;
        const len = b.readUInt16BE(i + 2);
        if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
          return { type: 'jpeg', h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        }
        if (len < 2) return null;
        i += 2 + len;
      }
      return null;
    }
    if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const chunk = b.toString('latin1', 12, 16);
      if (chunk === 'VP8 ') return { type: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        if (b[20] !== 0x2f) return null;
        const b0 = b[21], b1 = b[22], b2 = b[23], b3 = b[24];
        return { type: 'webp', w: 1 + (((b1 & 0x3f) << 8) | b0), h: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) };
      }
      if (chunk === 'VP8X') return { type: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    }
  } catch { /* short / broken header */ }
  return null;
}

/** Jimp has no WEBP decoder built in: use @jimp/wasm-webp when it is installed (like GD built without WEBP otherwise). */
let WEBP_JIMP;
async function jimpFor(type) {
  if (type !== 'webp') return Jimp;
  if (WEBP_JIMP === undefined) {
    try {
      const [{ createJimp }, webp] = await Promise.all([import('@jimp/core'), import('@jimp/wasm-webp')]);
      WEBP_JIMP = createJimp({ plugins: defaultPlugins, formats: [...defaultFormats, webp.default ?? webp] });
    } catch { WEBP_JIMP = null; }
  }
  return WEBP_JIMP;
}

/**
 * Re-draws the image (removes hidden code/metadata), resizes, saves as a new random .jpg.
 * buf = the Buffer from uploaded(); dir = folder (default: this shop's product photos); returns the new file name.
 */
export async function savePhoto(buf, dir = null, max = 600) {
  dir = await dir;   // a caller may pass a dir helper's promise
  const info = Buffer.isBuffer(buf) ? imageInfo(buf) : null;
  if (!info) fail('Photo must be a JPG, PNG or WEBP picture.');
  const { w, h } = info;
  if (w < 1 || h < 1 || w > 10_000 || h > 10_000 || w * h > 25_000_000) fail('Photo size is not supported.');
  let src = null;
  try {
    const J = await jimpFor(info.type);
    if (J) src = await J.read(buf, { exifRotate: false });   // GD does not turn photos by their EXIF tag either
  } catch (e) {
    if (e instanceof Reply) throw e;
    src = null;
  }
  if (!src) fail('This photo could not be read.');
  const scale = Math.min(1, max / Math.max(w, h));   // product tiles: 600 px is sharp on HD screens · supplier bills: 1600 px stays readable
  const nw = Math.max(1, Math.round(w * scale)), nh = Math.max(1, Math.round(h * scale));
  if (src.bitmap.width !== nw || src.bitmap.height !== nh) src.resize({ w: nw, h: nh });
  const dst = new Jimp({ width: nw, height: nh, color: 0xffffffff });   // white under transparent parts
  dst.composite(src, 0, 0);
  const jpg = await dst.getBuffer('image/jpeg', { quality: 80 });
  const name = newPhotoName();
  await fs.writeFile(path.join(dir ?? await uploadsDir(), name), jpg);
  return name;
}
export async function setPhoto(id, file) {
  const old = (await q('SELECT photo FROM {products} WHERE id = ?', [id])).col;
  await q('UPDATE {products} SET photo = ? WHERE id = ?', [file, id]);
  if (old && /^[a-f0-9]{24}\.jpg$/.test(String(old))) await fs.unlink(path.join(await uploadsDir(), String(old))).catch(() => {});
}

export async function rProductsSales() {
  await needOwner();
  const id = vInt(qs('id') ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  // lines linked to the product, and older lines typed by the same name (they were saved without a product id)
  const name = (await q('SELECT name FROM {products} WHERE id = ?', [id])).col;
  if (name === null) fail('Product not found.', 404);
  const get = async from => (await q(`SELECT COALESCE(SUM(i.qty),0) qty, COALESCE(SUM(i.amount),0) amount, COUNT(DISTINCT b.id) bills, MAX(b.bill_date) last
        FROM {bill_items} i JOIN {bills} b ON b.id = i.bill_id
       WHERE (i.product_id = ? OR (i.product_id IS NULL AND i.name = ?)) AND b.status = 'ok' AND b.bill_date >= ?`, [id, name, from])).row;
  const m = await get(date('Y-m-01')), all = await get('2000-01-01');
  out({ month: { qty: Number(m.qty), amount: Number(m.amount), bills: int(m.bills) }, all: { qty: Number(all.qty), amount: Number(all.amount), bills: int(all.bills), last: all.last } });
}

export async function rProductsPhoto() {
  const o = await needOwner();
  const id = vInt(form().id ?? null, 'id', 1, Number.MAX_SAFE_INTEGER);
  if (!(await q('SELECT id FROM {products} WHERE id = ?', [id])).col) fail('Product not found.', 404);
  const file = await savePhoto(uploaded(files('file')[0]));
  await setPhoto(id, file);
  await audit(int(o.id), 'product_photo', `#${id}`);
  out({ photo: 'uploads/products/s' + int(shopId()) + '/' + file });
}

export async function rProductsPhotos() {
  const o = await needOwner();
  const list = files('files');
  if (!list.length) fail('Choose some photos first.');
  const n = list.length;
  if (n > 60) fail('Upload up to 60 photos at a time.');
  let matched = 0; const unmatched = [];
  for (let i = 0; i < n; i++) {
    const f = list[i];
    const orig = basename(String(f?.name ?? ''));
    if (!f || f.error || f.truncated || Number(f.size ?? f.data?.length ?? 0) > PHOTO_MAX_BYTES || !Buffer.isBuffer(f.data)) { unmatched.push(orig); continue; }
    const ids = (await q('SELECT id FROM {products} WHERE photo_name = ? AND active = 1', [mbSubstr(orig, 0, 120)])).cols;
    if (!ids.length) { unmatched.push(orig); continue; }
    const file = await savePhoto(f.data);
    for (let k = 0; k < ids.length; k++) {
      const pid = int(ids[k]);
      if (k === 0) await setPhoto(pid, file);
      else { const copy = newPhotoName(); const dir = await uploadsDir(); await fs.copyFile(path.join(dir, file), path.join(dir, copy)); await setPhoto(pid, copy); }
    }
    matched++;
  }
  await audit(int(o.id), 'photos_bulk', `${matched} matched`);
  out({ matched, total: n, unmatched: unmatched.slice(0, 50) });
}

/* ---------------- Excel / CSV import ---------------- */
export async function rProductsTemplate() {
  await needOwner();
  sendCsv(await shopFileName() + '-Products-Template.csv', [
    ['Name', 'Category', 'Photo name'],   // just these: no price (typed on every bill), no HSN / barcode
    ['Rose plant (red)', 'Flowering plants', 'rose-red.jpg'],
    ['Terracotta pot 12 inch', 'Pots & planters', 'pot-12.jpg'],
  ]);
}

/** fgetcsv($fh, 0, $sep, '"', '') over the whole text: a blank line is [null], like PHP. */
function parseCsv(text, sep, limit) {
  const rows = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] === '\n')) {   // blank line
      rows.push([null]); i += text[i] === '\n' ? 1 : 2;
      if (rows.length > limit) break;
      continue;
    }
    const row = [];
    let field = '', atStart = true, inQ = false, done = false;
    while (!done) {
      if (i >= n) { row.push(field); break; }
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; } else { inQ = false; i++; }
        } else { field += ch; i++; }
        continue;
      }
      if (atStart) {
        let j = i; while (j < n && (text[j] === ' ' || text[j] === '\t') && text[j] !== sep) j++;
        if (text[j] === '"') { inQ = true; atStart = false; i = j + 1; continue; }
        atStart = false;
      }
      if (ch === sep) { row.push(field); field = ''; atStart = true; i++; continue; }
      if (ch === '\n') { row.push(field); i++; done = true; continue; }
      if (ch === '\r' && text[i + 1] === '\n') { row.push(field); i += 2; done = true; continue; }
      field += ch; i++;
    }
    rows.push(row);
    if (rows.length > limit) break;
  }
  return rows;
}

/** PHP read_csv_file(): the uploaded .csv (Buffer) → rows of cells. */
function readCsvFile(buf) {
  let raw = Buffer.from(buf);
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) raw = raw.subarray(3);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(raw); }
  catch { text = new TextDecoder('windows-1252').decode(raw); }
  let first = text.replace(/^\n+/, '').split('\n')[0];
  if (first === '0') first = '';
  const count = (s, ch) => s.split(ch).length - 1;
  const sep = count(first, ';') > count(first, ',') ? ';' : ',';
  return parseCsv(text, sep, IMPORT_MAX_ROWS + 1);
}

/* minimal XML reading for .xlsx (no DTD / entities from outside: like LIBXML_NONET) */
function xmlDecode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);|<[^>]*>/g, (m, cdata, ent) => {
    if (cdata !== undefined) return cdata;
    if (ent === undefined) return '';
    if (ent[0] === '#') {
      const cp = ent[1] === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    }
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[ent];
  });
}
const tagRe = (tag, flags = '') => new RegExp(`<${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, flags);
/** inner XML of the first <tag> (or '' for <tag/>), null when there is none */
function firstTag(xml, tag) { const m = tagRe(tag).exec(xml); return m ? (m[2] ?? '') : null; }
/** all <tag> elements: [{ attrs, inner }] */
function allTags(xml, tag) { return [...xml.matchAll(tagRe(tag, 'g'))].map(m => ({ attrs: m[1] ?? '', inner: m[2] ?? '' })); }
function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? xmlDecode(m[1] ?? m[2] ?? '') : '';
}
/** (string)$el->t — only a direct <t> child (rich-text runs and phonetic hints removed first) */
function directT(inner) {
  const t = firstTag(inner.replace(tagRe('r', 'g'), '').replace(tagRe('rPh', 'g'), ''), 't');
  return t === null ? null : xmlDecode(t);
}

/** PHP read_xlsx_file(): the uploaded .xlsx (Buffer) → rows of cells (first sheet), protected against zip bombs. */
function readXlsxFile(buf) {
  const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const MAX_XLSX_UNZIPPED = 20 * 1024 * 1024;
  const MAX_XLSX_ENTRIES = 1000;
  const z = {};
  let total = 0, entries = 0, tooBig = false, ok = true;
  try {
    const unzip = new Unzip(file => {
      if (++entries > MAX_XLSX_ENTRIES) { tooBig = true; throw new Error('Too many entries'); }
      if (file.name !== 'xl/sharedStrings.xml' && file.name !== 'xl/worksheets/sheet1.xml') return;
      if (Number(file.originalSize || 0) > MAX_XLSX_UNZIPPED) { tooBig = true; throw new Error('Too big'); }
      const chunks = [];
      file.ondata = (err, data, final) => {
        if (err) throw err;
        total += data.length;
        if (total > MAX_XLSX_UNZIPPED) { tooBig = true; throw new Error('Too big'); }
        chunks.push(data);
        if (final) z[file.name] = Buffer.concat(chunks);
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    unzip.push(u8, true);
  } catch { ok = false; }
  if (tooBig) fail('This Excel file is too big.');
  if (!ok) fail('This Excel file could not be read.');
  const text = u => new TextDecoder('utf-8').decode(u).replace(/\r\n?/g, '\n');
  const shared = [];
  if (z['xl/sharedStrings.xml']) {
    for (const si of allTags(text(z['xl/sharedStrings.xml']), 'si')) {
      const t = directT(si.inner);
      if (t !== null) shared.push(t);
      else { let s = ''; for (const r of allTags(si.inner, 'r')) { const rt = firstTag(r.inner, 't'); s += rt === null ? '' : xmlDecode(rt); } shared.push(s); }
    }
  }
  if (!z['xl/worksheets/sheet1.xml']) fail('No sheet found in this Excel file.');
  const sheetData = firstTag(text(z['xl/worksheets/sheet1.xml']), 'sheetData') ?? '';
  const rows = [];
  for (const row of allTags(sheetData, 'row')) {
    const r = new Map();
    for (const c of allTags(row.inner, 'c')) {
      const ref = attr(c.attrs, 'r');
      if (!/^[A-Z]{1,2}\d{1,6}$/.test(ref)) continue;            // ignore odd cell addresses (no huge column numbers)
      let col = 0;
      for (const ch of ref.replace(/\d/g, '')) col = col * 26 + (ch.charCodeAt(0) - 64);
      const t = attr(c.attrs, 't');
      const vRaw = firstTag(c.inner, 'v');
      const v = vRaw === null ? '' : xmlDecode(vRaw);
      let val;
      if (t === 's') val = shared[parseInt(v.trim(), 10) || 0] ?? '';
      else if (t === 'inlineStr') { const is = firstTag(c.inner, 'is'); val = is === null ? '' : (directT(is) ?? ''); }
      else val = v;
      r.set(Math.max(0, col - 1), val);
    }
    if (r.size) { const max = Math.max(...r.keys()); rows.push(Array.from({ length: max + 1 }, (_, k) => r.get(k) ?? '')); }
    if (rows.length > IMPORT_MAX_ROWS + 1) break;
  }
  return rows;
}

export async function rProductsImport() {
  const o = await needOwner();
  const f = files('file')[0];
  if (f && (f.error === 'too_big' || f.truncated)) fail('The sheet is larger than 3 MB.');   // cut off by the upload limit (8 MB)
  if (!f || f.error || !Buffer.isBuffer(f.data)) fail('Choose the filled sheet first.');
  if (Number(f.size ?? f.data.length) > IMPORT_MAX_BYTES) fail('The sheet is larger than 3 MB.');
  const base = basename(String(f.name ?? ''));
  const dot = base.lastIndexOf('.');
  const ext = asciiLower(dot >= 0 ? base.slice(dot + 1) : '');
  const rows = ext === 'csv' ? readCsvFile(f.data) : ext === 'xlsx' ? readXlsxFile(f.data) : fail('Upload the template as .xlsx or .csv');
  if (rows.length < 2) fail('The sheet has no products.');
  if (rows.length > IMPORT_MAX_ROWS + 1) fail('Up to ' + IMPORT_MAX_ROWS + ' products at a time.');
  const head = rows[0].map(hd => asciiLower(phpTrim(hd ?? '')));
  const col = name => { const i = head.indexOf(name); return i < 0 ? false : i; };
  const c = { name: col('name'), details: col('details'), category: col('category'), price: col('price'), hsn: col('hsn'), barcode: col('barcode'), photo: col('photo name') };
  if (c.name === false) fail('The first row must have the column names from the template (Name, Category, …).');
  let added = 0, updated = 0; const errors = [];
  await begin();
  const body1 = rows.slice(1);
  for (let i = 0; i < body1.length; i++) {
    const r = body1[i];
    const line = i + 2;
    const g = k => (c[k] === false ? '' : clean(String(r[c[k]] ?? '')));
    const name = g('name').replace(/\s+/gu, ' ');
    if (name === '' && r.map(x => phpTrim(x ?? '')).join('') === '') continue;   // empty row
    let err = null;   // a Price column in an old sheet is ignored: the price is typed on every bill
    if (name === '' || mbLen(name) > 120) err = 'name missing or too long';
    const details = '';
    const catRaw = mbSubstr(g('category'), 0, 60);
    const cat = falsyStr(catRaw) ? 'Other' : catRaw;
    const hsn = g('hsn').replace(/[ \t\n\x0B\f\r]/g, ''); if (hsn !== '' && !/^\d{4,8}$/.test(hsn)) err ??= 'HSN must be 4–8 digits';
    const bc = g('barcode').replace(/[ \t\n\x0B\f\r]/g, ''); if (bc !== '' && !/^[0-9A-Za-z-]{3,40}$/.test(bc)) err ??= 'barcode has odd characters';
    const photoRaw = mbSubstr(basename(g('photo')), 0, 120);
    const photo = falsyStr(photoRaw) ? null : photoRaw;
    if (err) { errors.push(`Row ${line}: ${err}`); continue; }
    if (bc !== '') { const dup = (await q('SELECT id FROM {products} WHERE barcode = ? AND name <> ?', [bc, name])).col; if (dup) { errors.push(`Row ${line}: barcode already used by another product`); continue; } }
    const ex = (await q('SELECT id FROM {products} WHERE name = ? ORDER BY active DESC, id LIMIT 1', [name])).col;   // same name = same product
    if (ex) { await q('UPDATE {products} SET category_id=?, hsn=IF(?, ?, hsn), barcode=IF(?, ?, barcode), photo_name=COALESCE(?, photo_name), active=1 WHERE id=?', [await categoryId(cat), c.hsn !== false ? 1 : 0, hsn, c.barcode !== false ? 1 : 0, falsyStr(bc) ? null : bc, photo, ex]); updated++; }   // no HSN / barcode column = keep them
    else { await q('INSERT INTO {products} (name, details, category_id, price, hsn, barcode, photo_name) VALUES (?,?,?,?,?,?,?)', [name, details, await categoryId(cat), '0.00', hsn, falsyStr(bc) ? null : bc, photo]); added++; }
  }
  await commit();
  await audit(int(o.id), 'products_import', `${added} added, ${updated} updated, ${errors.length} errors`);
  out({ added, updated, errors: errors.slice(0, 100) });
}
