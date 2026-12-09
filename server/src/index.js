/**
 * SHM Billing — the Node.js server (replaces api/index.php, .htaccess and dev/router.php).
 *   /api/<route>  (also the old /api/index.php?r=<route>)   JSON API
 *   /api/rzp.php · /api/tg.php · /api/legal.php              Razorpay + Telegram webhooks, legal page (same URLs as before)
 *   /uploads/products/…                                       product photos
 *   everything else                                           the React web app (client/dist), every screen URL → index.html
 * Start: npm start   (PORT / SHM_PORT, default 8090)
 */
process.env.TZ = 'Asia/Kolkata';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import Busboy from 'busboy';
import {
  CONFIG_PLACES, ConfigError, MAX_JSON, ROOT, SERVER_DIR, UPLOADS_DIR, Reply, apiHeaders, cfg, csrfCheck, ctx, fail, isHttps, logError, newContext,
  saveSession, startSession, withContext,
} from './core.js';
import * as auth from './modules/auth.js';
import * as settings from './modules/settings.js';
import * as products from './modules/products.js';
import * as bills from './modules/bills.js';
import * as gst from './modules/gst.js';
import * as license from './modules/license.js';
import * as pay from './modules/pay.js';
import { rzpEntry } from './modules/rzp.js';
import { tgEntry } from './modules/tg.js';
import { legalPage } from './modules/legal.js';

/* ---------------- API routes ---------------- */
const ROUTES = {
  'GET auth/me': auth.rAuthMe,
  'POST auth/setup': auth.rAuthSetup,
  'POST auth/login': auth.rAuthLogin,
  'POST auth/logout': auth.rAuthLogout,
  'POST auth/password': auth.rAuthPassword,
  'POST auth/phone': auth.rAuthPhone,
  'POST auth/email': auth.rAuthEmail,
  'POST auth/pass-check': auth.rAuthPassCheck,
  'GET auth/account': auth.rAuthAccount,
  'GET dashboard': settings.rDashboard,
  'GET users': auth.rUsersList,
  'POST users/add': auth.rUsersAdd,
  'POST users/remove': auth.rUsersRemove,
  'POST settings': settings.rSettingsSave,
  'POST settings/gst': settings.rSettingsBillGst,
  'GET products': products.rProductsList,
  'POST products/save': products.rProductsSave,
  'POST products/hide': products.rProductsHide,
  'POST products/photo': products.rProductsPhoto,
  'POST products/photos': products.rProductsPhotos,
  'POST products/import': products.rProductsImport,
  'GET products/template': products.rProductsTemplate,
  'GET customers/lookup': bills.rCustomersLookup,
  'GET customers/search': bills.rCustomersSearch,
  'GET dues': bills.rDuesList,
  'POST products/delete': products.rProductsDelete,
  'GET badges': settings.rBadges,
  'GET dues/customer': bills.rDuesCustomer,
  'POST dues/pay': bills.rDuesPay,
  'POST bills': bills.rBillsCreate,
  'POST bills/custom': bills.rBillsCustom,
  'GET bills': bills.rBillsList,
  'GET bills/get': bills.rBillsGet,
  'POST bills/cancel': bills.rBillsCancel,
  'GET bills/export': bills.rBillsExport,
  'GET reports': settings.rReports,
  'GET backup': settings.rBackup,
  'GET gst/overview': gst.rGstOverview,
  'GET gst/cmp08': gst.rGstCmp08,
  'GET gst/gstr4': gst.rGstGstr4,
  'GET gst/hsn': gst.rGstHsn,
  'GET gst/export': gst.rGstExport,
  'GET gst/report': gst.rGstReport,
  'POST gst/settings': gst.rGstSettings,
  'GET gst/split': gst.rGstSplit,
  'POST gst/filed': gst.rGstFiled,
  'POST gst/unfile': gst.rGstUnfile,
  'GET purchases': gst.rPurchasesList,
  'POST purchases/save': gst.rPurchasesSave,
  'POST purchases/delete': gst.rPurchasesDelete,
  'POST purchases/photo': gst.rPurchasesPhotoUpload,
  'GET purchases/photo': gst.rPurchasesPhotoView,
  'GET products/sales': products.rProductsSales,
  'GET devices': auth.rDevicesList,
  'POST devices/remove': auth.rDevicesRemove,
  'POST devices/rename': auth.rDevicesRename,
  'POST license/activate': license.rLicenseActivate,
  'GET plans': license.rPlans,
  'GET plan': license.rPlan,
  'POST plan/request': license.rPlanRequest,
  'POST pay/start': pay.rPayStart,
  'POST pay/check': pay.rPayCheck,
  'POST pay/verify': pay.rPayVerify,
  'POST autopay/start': pay.rAutopayStart,
  'POST autopay/verify': pay.rAutopayVerify,
  'POST autopay/cancel': pay.rAutopayCancel,
};
for (const [k, fn] of Object.entries(ROUTES)) if (typeof fn !== 'function') throw new Error(`Route ${k}: handler missing`);
const HOOKS = { 'rzp.php': rzpEntry, 'tg.php': tgEntry, 'legal.php': legalPage };

/* ---------------- web server rules (were .htaccess) ---------------- */
const CSP = "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.razorpay.com; font-src 'self'; connect-src 'self' https://*.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const SITE_HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com"), usb=(self), serial=(self), bluetooth=(self)',
  'Content-Security-Policy': CSP, 'X-Robots-Tag': 'noindex, nofollow, noarchive',
};
const DENY = [/(^|\/)\./, /^\/(sql|tests|src|scripts|node_modules|api\/lib)(\/|$)/i, /\.(sql|md|log|ini|bak|sh|py|php|dist|lock|env|yml|yaml|zip|tar|gz|7z|rar|json)$/i];
const ALLOW_JSON = /^\/(manifest\.webmanifest)$/;
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', pdf: 'application/pdf' };
const WEB = path.join(ROOT, 'client', 'dist');
const gzCache = new Map();

function send(res, status, headers, bodyBuf) {
  res.writeHead(status, headers);
  res.end(bodyBuf);
}
function inside(base, p) {
  const f = path.resolve(base, '.' + p);
  return f.startsWith(base + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}
function sendFile(req, res, file, extra = {}) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const rel = path.relative(WEB, file).replace(/\\/g, '/');
  const cache = ext === 'html' || ext === 'webmanifest' ? 'no-cache'
    : rel.startsWith('assets/') || file.startsWith(UPLOADS_DIR) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';
  const h = { ...SITE_HEADERS, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache, ...extra };
  let data = fs.readFileSync(file);
  if (/^(html|css|js|json|webmanifest|svg|txt)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    const st = fs.statSync(file), key = file + ':' + st.mtimeMs;
    if (!gzCache.has(key)) gzCache.set(key, zlib.gzipSync(data));
    data = gzCache.get(key); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding';
  }
  send(res, 200, h, req.method === 'HEAD' ? undefined : data);
}
function plain(res, status, text) { send(res, status, { ...SITE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, text); }

function serveStatic(req, res, p) {
  if (p.includes('\0') || (DENY.some(r => r.test(p)) && !ALLOW_JSON.test(p))) return plain(res, 403, 'Forbidden');
  if (/^\/uploads\//i.test(p)) {
    if (!/^\/uploads\/products\/(s\d{1,7}\/)?[a-f0-9]{24}\.jpg$/i.test(p)) return plain(res, 403, 'Forbidden');
    const f = inside(UPLOADS_DIR, p.slice('/uploads'.length));
    return f ? sendFile(req, res, f) : plain(res, 404, 'Not found');
  }
  if (p === '/robots.txt') return sendFile(req, res, path.join(SERVER_DIR, 'robots.txt'));
  if (p !== '/') { const f = inside(WEB, p); if (f) return sendFile(req, res, f); }
  if (/^\/(api|uploads)\//.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) return plain(res, 404, 'Not found');
  const index = path.join(WEB, 'index.html');
  if (!fs.existsSync(index)) return plain(res, 503, 'Web app not built yet: run `npm run build` (or `npm --prefix client run dev` while working on the screens).');
  return sendFile(req, res, index);   // every screen URL → the web app
}

/* ---------------- request body ---------------- */
function readBody(req, c) {
  const type = String(req.headers['content-type'] || '');
  if (req.method !== 'POST') return Promise.resolve();
  if (type.startsWith('multipart/form-data')) {
    return new Promise((resolve, reject) => {
      let bb;
      try { bb = Busboy({ headers: req.headers, limits: { fileSize: 8 * 1024 * 1024, files: 60, fields: 50, fieldSize: 100_000 } }); }
      catch { return reject(new Reply(400, JSON.stringify({ error: 'Bad request' }), { 'Content-Type': 'application/json; charset=utf-8' })); }
      let total = 0;
      bb.on('file', (name, stream, info) => {
        const chunks = []; let size = 0, truncated = false;
        stream.on('data', d => { size += d.length; total += d.length; chunks.push(d); });
        stream.on('limit', () => { truncated = true; });
        stream.on('end', () => {
          const field = name.replace(/\[\]$/, '');
          (c.files[field] ||= []).push({ name: info.filename, type: info.mimeType, data: Buffer.concat(chunks), size, error: truncated ? 'too_big' : null });
        });
      });
      bb.on('field', (name, val) => { c.form[name.replace(/\[\]$/, '')] = val; });
      bb.on('close', () => (total > 64 * 1024 * 1024 ? reject(new Reply(413, JSON.stringify({ error: 'Request too large' }), { 'Content-Type': 'application/json; charset=utf-8' })) : resolve()));
      bb.on('error', reject);
      req.pipe(bb);
    });
  }
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', d => { size += d.length; if (size <= MAX_JSON) chunks.push(d); });
    req.on('end', () => {
      if (size > MAX_JSON) return reject(new Reply(413, JSON.stringify({ error: 'Request too large' }), { 'Content-Type': 'application/json; charset=utf-8' }));
      c.raw = Buffer.concat(chunks);
      resolve();
    });
    req.on('error', reject);
  });
}
function parseJson(c) {
  if (!c.raw.length || !String(c.reqHeaders['content-type'] || '').includes('json') && c.raw[0] !== 0x7b && c.raw[0] !== 0x5b) { c.json = {}; return; }
  try { c.json = JSON.parse(c.raw.toString('utf8')); } catch { fail('Bad request'); }
  if (c.json === null || typeof c.json !== 'object') fail('Bad request');
}
function parseCookies(h) {
  const o = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    const k = part.slice(0, i).trim(); if (!k || k in o) continue;
    try { o[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { o[k] = part.slice(i + 1).trim(); }
  }
  return o;
}

/* ---------------- one API / hook request ---------------- */
async function handleApi(req, res, url, routeKey, hook) {
  const c = newContext({
    method: req.method, query: Object.fromEntries(url.searchParams), reqHeaders: req.headers, ip: req.socket.remoteAddress,
    cookies: parseCookies(req.headers.cookie), https: !!req.socket.encrypted,
  });
  await withContext(c, async () => {
    let reply;
    try {
      await readBody(req, c);
      if (hook) {
        await hook();
      } else {
        if (cfg().https_only && !isHttps()) fail('Please open the app with https://', 403);
        if (!ROUTES[routeKey]) fail('Not found', 404);
        parseJson(c);
        await startSession();
        csrfCheck();
        await license.shopFromDevice();      // the device cookie decides the shop (and its tables); email login can choose it too
        await license.licenseGate(routeKey); // paused / plan ended / feature not in the plan
        await pay.tgDefer(true);             // answer first; Telegram messages + the daily check after it
        await ROUTES[routeKey]();
      }
      reply = new Reply(200, JSON.stringify({ ok: true }), { 'Content-Type': 'application/json; charset=utf-8' });
    } catch (e) {
      if (e instanceof Reply) reply = e;
      else {
        logError(`${e?.name || 'Error'}: ${e?.message} @ ${routeKey || hook?.name}\n${e?.stack || ''}`);
        reply = new Reply(500, '{"error":"Something went wrong. Please try again."}', { 'Content-Type': 'application/json; charset=utf-8' });
      }
    }
    try { if (c.session) await saveSession(); } catch (e) { logError('session save: ' + e.message); }
    const headers = { ...(hook ? {} : apiHeaders()), ...c.headers, ...reply.headers };
    if (c.setCookies.length) headers['Set-Cookie'] = c.setCookies;
    send(res, reply.status, headers, reply.body);
    for (const fn of ctx().after.splice(0)) {   // after the answer: Telegram messages, the daily check
      try { await fn(); } catch (e) { logError('after response: ' + (e?.stack || e)); }
    }
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://local');
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return plain(res, 400, 'Bad request'); }
    if (notReady) {   // no shm-config.json yet: the app shows the setup hint on the login screen
      if (p.startsWith('/api/') || p === '/api') { res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ error: notReady })); }
      return serveStatic(req, res, p);
    }
    const host = String(req.headers.host || '');
    const https = !!req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
    if (cfg().https_only && !https && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && !p.startsWith('/api/')) {   // always use https (except local testing)
      res.writeHead(301, { Location: `https://${host}${req.url}` }); return res.end();
    }
    const hook = p.match(/^\/api\/(rzp|tg|legal)\.php$/);
    if (hook) return await handleApi(req, res, url, null, HOOKS[hook[1] + '.php']);
    if (p === '/api' || p === '/api/' || p === '/api/index.php') return await handleApi(req, res, url, `${req.method} ${url.searchParams.get('r') || ''}`);
    if (p.startsWith('/api/')) return await handleApi(req, res, url, `${req.method} ${p.slice(5).replace(/\/+$/, '')}`);
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
    return serveStatic(req, res, p);
  } catch (e) {
    logError('server: ' + (e?.stack || e));
    if (!res.headersSent) plain(res, 500, 'Something went wrong.');
    else res.end();
  }
});

/**
 * Starts at once. Without a config (fresh checkout) it still listens, so the browser shows what to do: every API call
 * answers 503 "run npm run setup"; as soon as shm-config.json appears it works normally (no restart needed).
 */
let notReady = null;
function start() {
  let c = null;
  try { c = cfg(); notReady = null; } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    notReady = e.message;
  }
  if (!server.listening) {
    const port = Number(process.env.PORT || process.env.SHM_PORT || c?.port || 8090);
    const hostName = process.env.HOST || (c?.https_only ? '0.0.0.0' : '127.0.0.1');
    server.listen(port, hostName, () => console.log(`SHM Billing on http://${hostName}:${port}`));
    if (notReady) console.log(`
  SHM Billing is not set up on this computer yet.
  ${notReady}
  Looked for: ${CONFIG_PLACES().join(' · ')}
  Waiting for shm-config.json …
`);
  } else if (!notReady) console.log('  ✓ shm-config.json found: the API is ready.');
  if (notReady) setTimeout(start, 2000);
}
start();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); });
