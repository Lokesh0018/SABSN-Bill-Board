/**
 * Adds the nursery's services (as listed on https://sabsn.com/services/) to a shop's product list, category "Services".
 *   npm run add:services                add the 12 services (no prices: the price is typed on every bill)
 *   npm run add:services -- --photos     also give each service its picture from sabsn.com
 *                                                 (only services without a photo; add --replace to redo them all)
 * Safe to run again: a service already in the list is skipped. Details stay short because they print under the item on bills.
 * Pictures: sabsn.com draws its service pictures from 3 sprite sheets; each service is one cell (same table as the site).
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, q, withContext } from '../src/core.js';
import { categoryId, savePhoto, setPhoto } from '../src/modules/products.js';

// [name, short details, picture cell on sabsn.com]
export const SERVICES = [
  ['Garden Design & Landscaping', 'Garden planning, landscape development and garden care', 'landscape'],
  ['Plant Supply & Installation', 'Supply and planting of trees, shrubs and ornamental plants', 'planting'],
  ['Lawn Development & Maintenance', 'Lawn planning, ground preparation, grass laying and upkeep', 'lawn'],
  ['Flowers, Shrubs & Ornamental Plants', 'Flowering plants, ornamental shrubs and seasonal annuals', 'flowers'],
  ['Plant Research, Breeding & Development', 'New plant varieties and improved growing practices', 'research'],
  ['Cocopeat & Coco Fibre Supply', 'Coco-based growing media for propagation and potting', 'cocopeat'],
  ['Organic Compost & Soil Conditioner Supply', 'Organic compost and soil-enrichment materials', 'compost'],
  ['Plant Pots, Planters & Containers', 'Indoor and outdoor pots and decorative planters', 'planters'],
  ['Landscape Civil Works & Infrastructure', 'Pathways, paving, garden edging and raised planters', 'civil'],
  ['Vertical Garden Design, Installation & Maintenance', 'Vertical garden planning, planting, irrigation and upkeep', 'vertical'],
  ['Electrical & Technical Support', 'Electrical installation, lighting and technician supply', 'electrical'],
  ['Housekeeping & Labour Supply', 'Housekeeping, hedge trimming and garden upkeep teams', 'housekeeping'],
];
export const CATEGORY = 'Services';
const SITE = 'https://sabsn.com/images/services/';
// sheet: [file, columns, rows] · cell: [sheet, column, row]
const SHEETS = { four: ['service-atlas.webp', 2, 2], six: ['service-atlas-six.webp', 2, 3], support: ['service-atlas-support.webp', 2, 1] };
const CELLS = {
  electrical: ['support', 0, 0], housekeeping: ['support', 1, 0],
  landscape: ['six', 0, 0], planting: ['six', 1, 0], lawn: ['six', 0, 1], flowers: ['six', 1, 1], compost: ['six', 0, 2], planters: ['six', 1, 2],
  cocopeat: ['four', 0, 0], vertical: ['four', 1, 0], civil: ['four', 0, 1], research: ['four', 1, 1],
};

const { values: opt } = parseArgs({ strict: false, options: { photos: { type: 'boolean' }, replace: { type: 'boolean' } } });

/** Jimp that can read WEBP (the sheets are .webp). */
async function webpJimp() {
  const [{ createJimp }, { defaultFormats, defaultPlugins }, webp] = await Promise.all([import('@jimp/core'), import('jimp'), import('@jimp/wasm-webp')]);
  return createJimp({ plugins: defaultPlugins, formats: [...defaultFormats, webp.default ?? webp] });
}
/** Downloads one sheet from sabsn.com: must be a WEBP picture under 5 MB. */
async function sheet(J, file) {
  const res = await fetch(SITE + file, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'SHM-Billing-setup' } });
  if (!res.ok) throw new Error(`${file}: sabsn.com answered ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 5 * 1024 * 1024 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') throw new Error(`${file}: not a WEBP picture`);
  return J.read(buf);
}

let code = 0;
try {
  await withContext(newContext(), async () => {
    const have = new Set((await q('SELECT LOWER(name) FROM {products}')).cols.map(String));
    let added = 0;
    for (const [name, details] of SERVICES) {
      if (name.length > 120 || details.length > 160) throw new Error(`Too long: ${name}`);
      if (have.has(name.toLowerCase())) continue;
      const r = await q("INSERT INTO {products} (name, details, category_id, price, hsn, barcode) VALUES (?, ?, ?, '0.00', '', NULL)", [name, details, await categoryId(CATEGORY)]);
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (NULL, 'product_add', ?, 'cli', NOW())", [`#${r.insertId} ${name} (service)`]);
      console.log(`  + ${name}`);
      added++;
    }
    console.log(`✓ ${added} service${added === 1 ? '' : 's'} added to "${CATEGORY}" (${SERVICES.length - added} already there). Prices are typed on each bill.`);

    if (!opt.photos) return;
    const J = await webpJimp();
    const sheets = {};
    for (const [k, [file]] of Object.entries(SHEETS)) sheets[k] = await sheet(J, file);
    let done = 0;
    for (const [name, , cell] of SERVICES) {
      const p = (await q('SELECT id, photo FROM {products} WHERE name = ?', [name])).row;
      if (!p) continue;
      if (p.photo && !opt.replace) { console.log(`  · ${name}: has a photo (use --replace to change it)`); continue; }
      const [s, col, row] = CELLS[cell];
      const [, cols, rows] = SHEETS[s];
      const img = sheets[s];
      const cw = Math.floor(img.bitmap.width / cols), ch = Math.floor(img.bitmap.height / rows);
      const png = await img.clone().crop({ x: col * cw, y: row * ch, w: cw, h: ch }).getBuffer('image/png');
      await setPhoto(p.id, await savePhoto(png));   // same as an upload in the app: re-drawn, max 600 px, saved as JPG
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (NULL, 'product_photo', ?, 'cli', NOW())", [`#${p.id} ${name} (sabsn.com)`]);
      console.log(`  ✓ photo: ${name}`);
      done++;
    }
    console.log(`✓ ${done} photo${done === 1 ? '' : 's'} added from sabsn.com`);
  });
} catch (e) { console.error('✗ ' + (e?.message || e)); code = 1; }
await closePool();
process.exit(code);
