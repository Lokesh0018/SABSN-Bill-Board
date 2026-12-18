/**
 * SABSN Billing — the Node.js server (replaces api/index.php, .htaccess and dev/router.php).
 *   /api/<route>  (also the old /api/index.php?r=<route>)   JSON API
 *   /uploads/products/…                                       product photos
 *   /pricing /terms /privacy /refund /shipping /contact      public pages (src/pages.js)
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
  CONFIG_PLACES, ConfigError, MAX_JSON, ROOT, SERVER_DIR, UPLOADS_DIR, Reply, adminMe, apiHeaders, cfg, closePool, csrfCheck, ctx, fail, fromPrivateNet, isHttps, logError, me, newContext,
  q, saveSession, setLockFreeCheck, setPlanGate, startSession, withContext,
} from './core.js';
import * as auth from './modules/auth.js';
import * as settings from './modules/settings.js';
import * as products from './modules/products.js';
import * as bills from './modules/bills.js';
import * as gstnumbers from './modules/gstnumbers.js';
import * as subscription from './modules/subscription.js';
import * as admin from './modules/admin.js';
import { attachSse, closeAllSse } from './modules/events.js';
import { publicPage } from './pages.js';
import { runMigrations } from '../sql/migrate.js';

/* ---------------- API routes ---------------- */
const ROUTES = {
  'GET auth/me': auth.rAuthMe,
  'POST auth/setup': auth.rAuthSetup,
  'POST auth/login': auth.rAuthLogin,
  'POST auth/forgot-password': auth.rAuthForgotPassword,
  'POST auth/logout': auth.rAuthLogout,
  'POST auth/password': auth.rAuthPassword,
  'POST auth/phone': auth.rAuthPhone,
  'POST auth/email': auth.rAuthEmail,
  'GET auth/account': auth.rAuthAccount,
  'GET dashboard': settings.rDashboard,
  'POST settings': settings.rSettingsSave,
  'GET products': products.rProductsList,
  'POST products/save': products.rProductsSave,
  'POST products/hide': products.rProductsHide,
  'POST products/photo': products.rProductsPhoto,
  'POST products/photos': products.rProductsPhotos,
  'POST products/import': products.rProductsImport,
  'GET products/template': products.rProductsTemplate,
  'GET customers/lookup': bills.rCustomersLookup,
  'GET dues': bills.rDuesList,
  'POST products/delete': products.rProductsDelete,
  'GET badges': settings.rBadges,
  'GET dues/customer': bills.rDuesCustomer,
  'POST dues/pay': bills.rDuesPay,
  'POST bills/custom': bills.rBillsCustom,
  'GET bills': bills.rBillsList,
  'GET bills/get': bills.rBillsGet,
  'GET bills/next-slno': bills.rBillsNextSlno,
  'POST bills/cancel': bills.rBillsCancel,
  'POST bills/update': bills.rBillsUpdate,
  'POST bills/delete': bills.rBillsDelete,
  'GET bills/export': bills.rBillsExport,
  'GET reports': settings.rReports,
  'GET backup': settings.rBackup,
  'GET subscription': subscription.rSubscription,
  'POST subscription/pay-notify': subscription.rSubscriptionPayNotify,
  'POST subscription/cancel-request': subscription.rSubscriptionCancelRequest,
  'GET admin/me': admin.rAdminMe,
  'POST admin/setup': admin.rAdminSetup,
  'POST admin/login': admin.rAdminLogin,
  'POST admin/logout': admin.rAdminLogout,
  'POST admin/password': admin.rAdminPassword,
  'POST admin/email': admin.rAdminEmail,
  'GET admin/overview': admin.rAdminOverview,
  'GET admin/config': admin.rAdminConfigGet,
  'POST admin/upi': admin.rAdminUpiSave,
  'POST admin/plans': admin.rAdminPlansSave,
  'GET admin/payments': admin.rAdminPaymentsList,
  'GET admin/payments/export': admin.rAdminPaymentsExport,
  'POST admin/payments/approve': admin.rAdminPaymentApprove,
  'POST admin/payments/reject': admin.rAdminPaymentReject,
  'POST admin/payments/cancel-verification': admin.rAdminPaymentCancelVerification,
  'POST admin/payments/reverify': admin.rAdminPaymentReverify,
  'GET admin/notifications': admin.rAdminNotificationsList,
  'POST admin/notifications/read': admin.rAdminNotificationsRead,
  'POST admin/access/grant': admin.rAdminAccessGrant,
  'POST admin/access/revoke': admin.rAdminAccessRevoke,
  'GET admin/devices': admin.rAdminDevicesList,
  'POST admin/devices/revoke': admin.rAdminDeviceRevoke,
  'GET admin/audit': admin.rAdminAuditList,
  'GET admin/users': admin.rAdminUsersList,
  'POST admin/users/create': admin.rAdminUserCreate,
  'POST admin/users/update': admin.rAdminUserUpdate,
  'POST admin/users/toggle-billing': admin.rAdminUserToggleBilling,
  'POST admin/users/delete': admin.rAdminUserDelete,
  'GET admin/reset-requests': admin.rAdminResetRequestsList,
  'POST admin/reset-requests/resolve': admin.rAdminResetRequestResolve,
  'GET gstins': gstnumbers.rGstinsList,
  'POST gstins/save': gstnumbers.rGstinsSave,
  'POST gstins/delete': gstnumbers.rGstinsDelete,
  'GET products/sales': products.rProductsSales,
};
for (const [k, fn] of Object.entries(ROUTES)) if (typeof fn !== 'function') throw new Error(`Route ${k}: handler missing`);
// no active plan = only login / logout, the plan itself and the data backup work (everything else answers 402)
setLockFreeCheck(() => subscription.LOCK_FREE.has(ctx().routeKey));
setPlanGate(async u => await subscription.planActive(u));

/* ---------------- web server rules (were .htaccess) ---------------- */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const SITE_HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()',
  'Content-Security-Policy': CSP, 'X-Robots-Tag': 'noindex, nofollow, noarchive',
};
const DENY = [/(^|\/)\./, /^\/(sql|tests|src|scripts|node_modules|api\/lib)(\/|$)/i, /\.(sql|md|log|ini|bak|sh|py|php|dist|lock|env|yml|yaml|zip|tar|gz|7z|rar|json)$/i];
const ALLOW_JSON = /^\/(manifest\.webmanifest)$/;
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', pdf: 'application/pdf' };
const WEB = path.join(ROOT, 'client', 'dist');

function send(res, status, headers, bodyBuf) {
  res.writeHead(status, headers);
  res.end(bodyBuf);
}
function inside(base, p) {
  const f = path.resolve(base, '.' + p);
  return f.startsWith(base + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}
/**
 * Static files from memory: each file is read once (again only when it changes on disk), compressed once
 * (Brotli and gzip), and answered with an ETag so a browser that already has it gets a 304 with no body.
 */
const fileCache = new Map();   // path → { mtimeMs, size, data, etag, br?, gz? }
const FILE_CACHE_MAX = 400, FILE_CACHE_BYTES = 4 * 1024 * 1024;   // up to 400 entries; files over 4 MB are not kept
const COMPRESSIBLE = /^(html|css|js|json|webmanifest|svg|txt)$/;
function cachedFile(file) {
  const st = fs.statSync(file);
  let e = fileCache.get(file);
  if (!e || e.mtimeMs !== st.mtimeMs || e.size !== st.size) {
    e = { mtimeMs: st.mtimeMs, size: st.size, data: fs.readFileSync(file), etag: `"${st.size.toString(36)}-${Math.trunc(st.mtimeMs).toString(36)}"` };
    if (st.size <= FILE_CACHE_BYTES) {
      if (fileCache.size >= FILE_CACHE_MAX) fileCache.delete(fileCache.keys().next().value);   // oldest out (old builds after a deploy)
      fileCache.set(file, e);
    }
  }
  return e;
}
/** HSTS once the site is on https (browsers then never try http:// again) */
const hsts = req => (req.socket.encrypted || (req.headers['x-forwarded-proto'] === 'https' && proxyOk(req)) ? { 'Strict-Transport-Security': 'max-age=31536000' } : {});
/** X-Forwarded-Proto is believed only from a proxy (configured, or on this machine / a private network) */
function proxyOk(req) {
  let trust = false;
  try { trust = !!cfg().trust_proxy_header; } catch { /* no config yet */ }
  return trust || fromPrivateNet(req.socket.remoteAddress);
}
function sendFile(req, res, file, extra = {}) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const rel = path.relative(WEB, file).replace(/\\/g, '/');
  const cache = ext === 'html' || ext === 'webmanifest' ? 'no-cache'
    : rel.startsWith('assets/') || file.startsWith(UPLOADS_DIR) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';
  const f = cachedFile(file);
  const h = { ...SITE_HEADERS, ...hsts(req), 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache, ETag: f.etag, ...extra };
  const zip = COMPRESSIBLE.test(ext);
  if (zip) h.Vary = 'Accept-Encoding';
  // the browser already has this exact version: 304, no body
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(f.etag)) return send(res, 304, h, undefined);
  let data = f.data;
  if (zip && f.size > 512) {
    const ae = String(req.headers['accept-encoding'] || '');
    if (/\bbr\b/.test(ae)) {
      f.br ??= zlib.brotliCompressSync(f.data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: f.size } });
      data = f.br; h['Content-Encoding'] = 'br';
    } else if (/\bgzip\b/.test(ae)) {
      f.gz ??= zlib.gzipSync(f.data, { level: 9 });
      data = f.gz; h['Content-Encoding'] = 'gzip';
    }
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
  const page = publicPage(p);   // pricing, terms, privacy, refund, shipping, contact: open to everyone
  if (page) return send(res, 200, { ...SITE_HEADERS, 'Content-Type': TYPES.html, 'Cache-Control': 'no-cache' }, req.method === 'HEAD' ? undefined : page);
  if (p !== '/') { const f = inside(WEB, p); if (f) return sendFile(req, res, f); }
  if (/^\/(api|uploads)\//.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) return plain(res, 404, 'Not found');
  const index = path.join(WEB, 'index.html');
  if (!fs.existsSync(index)) return plain(res, 503, 'Web app not built yet: run `npm run build` (or `npm --prefix client run dev` while working on the screens).');
  return sendFile(req, res, index);   // every screen URL → the web app
}

/* ---------------- request body ---------------- */
/** Routes that take file uploads (multipart); every other route takes JSON only. */
const UPLOAD_ROUTES = new Set(['POST products/photo', 'POST products/photos', 'POST products/import']);
const MAX_UPLOAD = 64 * 1024 * 1024;
const FIELD_NAME = /^[A-Za-z0-9_]{1,40}(\[\])?$/;   // plain field names only
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const FIELD_RE = { test: n => FIELD_NAME.test(n) && !RESERVED.has(n.replace(/\[\]$/, '')) };   // …and never __proto__ / constructor
const tooLarge = () => new Reply(413, JSON.stringify({ error: 'Request too large' }), { 'Content-Type': 'application/json; charset=utf-8' });

function readBody(req, c, routeKey) {
  const type = String(req.headers['content-type'] || '');
  if (req.method !== 'POST') return Promise.resolve();
  if (type.startsWith('multipart/form-data')) {
    if (!UPLOAD_ROUTES.has(routeKey)) return Promise.reject(new Reply(415, JSON.stringify({ error: 'Unsupported request' }), { 'Content-Type': 'application/json; charset=utf-8' }));
    if (!c.session?.uid) return Promise.reject(new Reply(401, JSON.stringify({ error: 'Please log in again.' }), { 'Content-Type': 'application/json; charset=utf-8' }));
    if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) return Promise.reject(tooLarge());
    // every upload route is for the owner: check that BEFORE buffering up to 64 MB of photos
    return me().then(u => u?.role === 'owner' ? undefined : Promise.reject(new Reply(403, JSON.stringify({ error: 'Only the owner can do this.' }), { 'Content-Type': 'application/json; charset=utf-8' })))
      .then(() => new Promise((resolve, reject) => {
      let bb;
      try { bb = Busboy({ headers: req.headers, limits: { fileSize: 8 * 1024 * 1024, files: 61, fields: 50, fieldSize: 100_000 }   /* 61: one more than allowed, so "up to 60 photos" can be told */ }); }
      catch { return reject(new Reply(400, JSON.stringify({ error: 'Bad request' }), { 'Content-Type': 'application/json; charset=utf-8' })); }
      let total = 0, over = false;
      const stop = () => { if (over) return; over = true; req.unpipe(bb); req.resume(); reject(tooLarge()); };   // stop buffering at once
      bb.on('file', (name, stream, info) => {
        if (!FIELD_RE.test(name)) { stream.resume(); return; }
        const chunks = []; let size = 0, truncated = false;
        stream.on('data', d => { size += d.length; total += d.length; if (total > MAX_UPLOAD) return stop(); chunks.push(d); });
        stream.on('limit', () => { truncated = true; });
        stream.on('end', () => {
          const field = name.replace(/\[\]$/, '');
          (c.files[field] ||= []).push({ name: info.filename, type: info.mimeType, data: Buffer.concat(chunks), size, error: truncated ? 'too_big' : null });
        });
      });
      bb.on('field', (name, val) => { if (FIELD_RE.test(name)) c.form[name.replace(/\[\]$/, '')] = val; });
      bb.on('close', () => (over ? undefined : resolve()));
      bb.on('error', reject);
      req.pipe(bb);
    }));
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
const BAD_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function parseJson(c) {
  if (!c.raw.length || !String(c.reqHeaders['content-type'] || '').includes('json') && c.raw[0] !== 0x7b && c.raw[0] !== 0x5b) { c.json = {}; return; }
  try {
    c.json = JSON.parse(c.raw.toString('utf8'), (k, v) => (BAD_JSON_KEYS.has(k) ? undefined : v));
  } catch { fail('Bad request'); }
  if (c.json === null || typeof c.json !== 'object' || Array.isArray(c.json)) fail('Bad request');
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

async function handleSse(req, res, url, kind) {
  const c = newContext({
    method: 'GET', query: Object.fromEntries(url.searchParams), reqHeaders: req.headers, ip: req.socket.remoteAddress,
    cookies: parseCookies(req.headers.cookie), https: !!req.socket.encrypted,
  });
  let ok = false;
  let headers = {};
  let reply = null;
  await withContext(c, async () => {
    headers = apiHeaders();
    try {
      if (cfg().https_only && !isHttps()) fail('Please open the app with https://', 403);
      await startSession();
      if (kind === 'admin') {
        const a = await adminMe();
        if (!a) fail('Admin login required.', 401);
      } else {
        const u = await me();
        if (!u || !['owner', 'staff'].includes(u.role)) fail('Please log in again.', 401);
      }
      await saveSession();
      if (c.setCookies.length) headers['Set-Cookie'] = c.setCookies;
      ok = true;
    } catch (e) {
      reply = e instanceof Reply ? e : new Reply(500, '{"error":"Stream failed"}', { 'Content-Type': 'application/json; charset=utf-8' });
    }
  });
  if (!ok) { send(res, reply.status, { ...headers, ...reply.headers }, reply.body); return; }
  attachSse(kind, req, res, headers);
}

/* ---------------- one API request ---------------- */
async function handleApi(req, res, url, routeKey) {
  const c = newContext({
    method: req.method, query: Object.fromEntries(url.searchParams), reqHeaders: req.headers, ip: req.socket.remoteAddress,
    cookies: parseCookies(req.headers.cookie), https: !!req.socket.encrypted,
  });
  await withContext(c, async () => {
    let reply;
    try {
      if (cfg().https_only && !isHttps()) fail('Please open the app with https://', 403);
      if (!ROUTES[routeKey]) fail('Not found', 404);
      // session + CSRF come from cookies and headers only: check them BEFORE reading any body, so nobody can make
      // the server buffer a large upload without a valid session token
      c.routeKey = routeKey;
      await startSession(); csrfCheck();
      await readBody(req, c, routeKey);
      parseJson(c);
      await ROUTES[routeKey]();
      reply = new Reply(200, JSON.stringify({ ok: true }), { 'Content-Type': 'application/json; charset=utf-8' });
    } catch (e) {
      if (e instanceof Reply) reply = e;
      else {
        logError(`${e?.name || 'Error'}: ${e?.message} @ ${routeKey}\n${e?.stack || ''}`);
        reply = new Reply(500, '{"error":"Something went wrong. Please try again."}', { 'Content-Type': 'application/json; charset=utf-8' });
      }
    }
    try { if (c.session) await saveSession(); } catch (e) { logError('session save: ' + e.message); }
    const headers = { ...apiHeaders(), ...c.headers, ...reply.headers };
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
    // A cold start (the host stops the app when idle) runs the database check first: hold the request until it is
    // done (normally well under a second) rather than greeting the first visitor with an error. A long upgrade still
    // answers "updating" after HOLD_MS.
    if (updating && migrating) await Promise.race([migrating, new Promise(r => setTimeout(r, HOLD_MS))]);
    if (notReady || updating) {   // no shm-config.json yet (the login screen shows the setup hint) / database upgrade running
      if (p.startsWith('/api/') || p === '/api') { res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '5' }); return res.end(JSON.stringify({ error: notReady || updating })); }
      return serveStatic(req, res, p);
    }
    const host = String(req.headers.host || '');
    const https = !!req.socket.encrypted || (req.headers['x-forwarded-proto'] === 'https' && proxyOk(req));
    const pubHost = String(cfg().public_host || '').trim();
    if (cfg().https_only && pubHost && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) && host.toLowerCase() !== pubHost.toLowerCase()) {
      if (!https && !p.startsWith('/api/')) {
        res.writeHead(301, { Location: `https://${pubHost}${url.pathname}${url.search}`, 'Cache-Control': 'no-store' });
        return res.end();
      }
      return plain(res, 400, 'Bad request');
    }
    if (cfg().https_only && !https && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && !p.startsWith('/api/')) {   // always use https (except local testing)
      const target = pubHost || host;
      if (!/^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/.test(target)) return plain(res, 400, 'Bad request');
      res.writeHead(301, { Location: `https://${target}${url.pathname}${url.search}`, 'Cache-Control': 'no-store' }); return res.end();
    }
    if (p === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) return await health(res);
    if (p === '/api' || p === '/api/' || p === '/api/index.php') return await handleApi(req, res, url, `${req.method} ${url.searchParams.get('r') || ''}`);
    if (req.method === 'GET' && p === '/api/subscription/events') return await handleSse(req, res, url, 'subscription');
    if (req.method === 'GET' && p === '/api/admin/events') return await handleSse(req, res, url, 'admin');
    if (p.startsWith('/api/')) return await handleApi(req, res, url, `${req.method} ${p.slice(5).replace(/\/+$/, '')}`);
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
    return serveStatic(req, res, p);
  } catch (e) {
    logError('server: ' + (e?.stack || e));
    if (!res.headersSent) plain(res, 500, 'Something went wrong.');
    else res.end();
  }
});

/** For uptime monitors: 200 when the app and its database answer, 503 when the database does not. No details leak. */
async function health(res) {
  let db = false;
  try { await withContext(newContext(), async () => { await q('SELECT 1'); db = true; }); } catch { /* down */ }
  send(res, db ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify({ ok: db }));
}

/**
 * Starts at once. Without a config (fresh checkout) it still listens, so the browser shows what to do: every API call
 * answers 503 "run npm run setup"; as soon as shm-config.json appears it works normally (no restart needed).
 */
let notReady = null;
let migrated = false;
let updating = null;   // set while the database is being upgraded at start
let migrating = null;  // the running migrateOnStart() promise, so requests can wait for it
const HOLD_MS = 25000;
/**
 * Brings the database up to date before the API answers (a deploy needs no manual `npm run migrate`). While it runs,
 * requests wait for it (up to HOLD_MS, then 503 "updating"); if it fails the error is logged and the app still starts (the old tables keep working).
 */
async function migrateOnStart() {
  if (migrated || cfg().auto_migrate === false) { migrated = true; return; }
  updating = 'The app is updating. Please try again in a few seconds.';
  try {
    await withContext(newContext(), async () => {
      await q("SELECT GET_LOCK('sabsn_migrate', 120)");   // two app processes never alter the tables at the same time
      await runMigrations();
    });
    console.log('  ✓ database up to date');
  } catch (e) {
    logError('auto-migrate failed: ' + (e?.stack || e));
    console.error('✗ auto-migrate failed (see the log): ' + (e?.message || e));
  }
  migrated = true;
  updating = null;
}
function start() {
  let c = null;
  try { c = cfg(); notReady = null; } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    notReady = e.message;
  }
  if (c && !migrated && !migrating) migrating = migrateOnStart().finally(() => { migrating = null; });
  if (!server.listening) {
    const port = Number(process.env.PORT || process.env.SHM_PORT || c?.port || 8090);
    const hostName = process.env.HOST || (c?.https_only ? '0.0.0.0' : '127.0.0.1');
    server.listen(port, hostName, () => {
      console.log(`SABSN Billing on http://${hostName}:${port}`);
    });
    if (notReady) console.log(`
  SABSN Billing is not set up on this computer yet.
  ${notReady}
  Looked for: ${CONFIG_PLACES().join(' · ')}
  Waiting for shm-config.json …
`);
  } else if (!notReady) console.log('  ✓ shm-config.json found: the API is ready.');
  if (notReady) setTimeout(start, 2000);
}
start();
// stop: no new requests, let the running ones finish (max 10 s), then close the database connections
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  if (stopping) return; stopping = true;
  closeAllSse();
  server.close(() => closePool().finally(() => process.exit(0)));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(0), 10_000).unref();
});
// a bug in one request must not take the whole shop down silently: log it (the request itself already answered 500)
process.on('unhandledRejection', e => logError('unhandledRejection: ' + (e?.stack || e)));
process.on('uncaughtException', e => { logError('uncaughtException: ' + (e?.stack || e)); process.exit(1); });   // state unknown: exit, the host restarts the app
