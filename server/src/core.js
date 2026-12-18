/**
 * SABSN Billing — shared core (the Node.js version of the old bootstrap.php): config, database, request context,
 * JSON replies, session, login helpers, CSRF, input validation, audit log, CSV, dates.
 *
 * How a request works: index.js creates a context (AsyncLocalStorage), so every helper here — q(), body(), out(),
 * shopId(), me() — works without passing the request around, the same way the PHP globals did.
 * out()/fail() THROW a Reply; index.js catches it and sends it. Each request gets ONE database connection of its own,
 * so transactions, SELECT … FOR UPDATE and GET_LOCK behave exactly as they did in PHP (released when the request ends).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { currentDevice } from './modules/devices.js';

process.env.TZ = 'Asia/Kolkata';

const SESSION_MAX = 400 * 86400;    // stays logged in until "Log out" (the phone's login token brings the login back anyway)
const SESSION_IDLE = 400 * 86400;
export const DEVICE_COOKIE = 'shm_dev';
export const MAX_JSON = 1_000_000;         // 1 MB JSON body
export const SERVER_DIR = path.resolve(import.meta.dirname, '..');
export const ROOT = path.resolve(SERVER_DIR, '..');
/** server/uploads — product photos (served at /uploads/products/…) */
export const UPLOADS_DIR = path.join(SERVER_DIR, 'uploads');

/* ---------------- config ----------------
   shm-config.json is looked for ABOVE the app first (Hostinger home folder, outside the website), then in the project
   folder (gitignored). Every value can also come from an environment variable: SHM_DB_PASS, SHM_RZP_KEY_ID, … */
let CFG = null;
/** Where shm-config.json may be (first found wins). The last one is the project folder. */
/**
 * A .env file in the project folder (see .env.example) is read once at start. Only SHM_… , PORT and HOST lines are used,
 * and a variable that is already set (e.g. in the hosting panel) always wins over the file.
 */
(function loadDotEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(SHM_[A-Z0-9_]+|PORT|HOST)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);       // "quoted" or 'quoted'
    else v = v.replace(/\s+#.*$/, '');                 // value  # comment
    process.env[m[1]] = v;
  }
})();

export const CONFIG_PLACES = () => [process.env.SHM_CONFIG, path.join(ROOT, '..', 'shm-config.json'), path.join(ROOT, '..', '..', 'shm-config.json'), path.join(ROOT, 'shm-config.json')].filter(Boolean);
export class ConfigError extends Error {}
export function cfg() {
  if (CFG) return CFG;
  let c = null, dir = ROOT;
  for (const f of CONFIG_PLACES()) {
    if (!fs.existsSync(f)) continue;
    try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw new ConfigError(`${f} is not valid JSON: ${e.message}`); }
    dir = path.dirname(f); break;
  }
  c ??= {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('SHM_') || k === 'SHM_CONFIG' || k === 'SHM_PORT') continue;
    const key = k.slice(4).toLowerCase();
    let val = v;
    if (v === 'true' || v === 'false') val = v === 'true';
    else if (/^[[{]/.test(v)) { try { val = JSON.parse(v); } catch { /* keep text */ } }      // SHM_TG_ADMIN_CHATS=[688777422]
    else if (/^\d{1,9}$/.test(v) && key.endsWith('port')) val = Number(v);
    c[key] = val;
  }
  if (!c.db_name) throw new ConfigError('The server is not set up on this computer yet. In the project folder run: npm run setup');
  c = { db_port: 3306, https_only: true, log_dir: path.join(dir, 'shm-logs'), data_dir: path.join(dir, 'shm-data'), setup_key: '', trust_proxy_header: '', ...c };
  const k = String(c.setup_key || '');
  if (k.toUpperCase().includes('PUT-') || k.toUpperCase().includes('CHANGE')) c.setup_key = '';
  else if (k !== '' && k.length < 24 && c.https_only) c.setup_key = '';
  for (const [n, v] of Object.entries(c)) if (typeof v === 'string' && v.includes('PUT-')) c[n] = '';   // a sample value left in the config = not set
  for (const [n, v] of Object.entries(c)) if (n.endsWith('_dir') && typeof v === 'string' && !path.isAbsolute(v)) c[n] = path.resolve(dir, v);
  return (CFG = c);
}

/* ---------------- logging ---------------- */
export function logError(msg) {
  try {
    const d = cfg().log_dir;
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    fs.appendFileSync(path.join(d, `app-${date('Y-m')}.log`), `[${new Date().toISOString()}] ${msg}\n`);
  } catch { console.error(msg); }
}

/* ---------------- replies ---------------- */
/** Thrown by out()/fail()/send*(); index.js turns it into the HTTP response. */
export class Reply {
  constructor(status, body, headers = {}) { this.status = status; this.body = body; this.headers = headers; }
}
export function out(data, code = 200) {
  throw new Reply(code, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8' });
}
export function fail(msg, code = 400, extra = undefined) { out({ error: msg, ...(extra || {}) }, code); }
/** Any other answer: a file download, a picture, an HTML page. */
export function sendRaw(body, contentType, { filename, status = 200, headers = {} } = {}) {
  const h = { 'Content-Type': contentType, ...headers };
  if (filename) h['Content-Disposition'] = `attachment; filename="${String(filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`;
  throw new Reply(status, body, h);
}

/* ---------------- request context ---------------- */
const als = new AsyncLocalStorage();
/** The current request (or script) context. */
export function ctx() {
  const c = als.getStore();
  if (!c) throw new Error('No request context');
  return c;
}
export function newContext(extra = {}) {
  return { method: 'GET', query: {}, reqHeaders: {}, ip: '127.0.0.1', cookies: {}, setCookies: [], headers: {},
    json: {}, form: Object.create(null), files: Object.create(null), raw: Buffer.alloc(0), session: null, sid: null, sidNew: false, sessionStart: '',
    conn: null, inTx: false, cache: new Map(), after: [], ...extra };
}
/** Runs fn inside a context with its own database connection (used by index.js, cron, migrations, scripts). */
export async function withContext(c, fn) {
  return als.run(c, async () => {
    try { return await fn(); }
    finally { await releaseConn(c); }
  });
}
/** Per-request cache: the PHP `static $x` values. */
export async function cached(key, make, fresh = false) {
  const m = ctx().cache;
  if (!fresh && m.has(key)) return m.get(key);
  const v = await make();
  m.set(key, v);
  return v;
}

/** ?name= from the URL ($_GET). Always a string or undefined. */
export const qs = name => { const v = ctx().query[name]; return v === undefined ? undefined : String(v); };
/** JSON body (php://input). Empty object when there is none. */
export const body = () => ctx().json || {};
/** Fields of a multipart form ($_POST). */
export const form = () => ctx().form || {};
/** Uploaded files of a multipart field ($_FILES): [{ name, type, data: Buffer, size }] */
export const files = field => ctx().files[field] || [];

/* ---------------- cookies ---------------- */
export const getCookie = name => ctx().cookies[name];
export function setCookie(name, value, { expires = 0, path: p = '/', secure = isHttps(), httpOnly = true, sameSite = 'Strict' } = {}) {
  let s = `${name}=${encodeURIComponent(value)}; Path=${p}`;
  if (expires) s += `; Expires=${new Date(expires * 1000).toUTCString()}`;
  if (secure) s += '; Secure';
  if (httpOnly) s += '; HttpOnly';
  if (sameSite) s += `; SameSite=${sameSite}`;
  ctx().setCookies.push(s);
}

/* ---------------- database ---------------- */
/**
 * MySQL 8 logs users in with caching_sha2_password: without TLS the driver must fetch the server's RSA key.
 * That is safe when the database is on THIS machine (localhost / 127.0.0.1 / ::1, as on Hostinger and the laptop);
 * for a database elsewhere use TLS ("db_ssl": true) or set "db_allow_public_key": true deliberately.
 */
export function dbAuthOptions(host, c = {}) {
  const local = /^(localhost|127\.\d+\.\d+\.\d+|::1)$/i.test(String(host || ''));
  return {
    allowPublicKeyRetrieval: local || c.db_allow_public_key === true,
    ...(c.db_ssl ? { ssl: c.db_ssl === true ? {} : c.db_ssl } : {}),
  };
}
let POOL = null, READ_POOL = null;
function makePool(limit) {
  const c = cfg();
  const p = mysql.createPool({
    host: c.db_host, port: Number(c.db_port), user: c.db_user, password: c.db_pass, database: c.db_name, charset: 'utf8mb4',
    decimalNumbers: true, dateStrings: true, supportBigNumbers: true, connectionLimit: limit,
    connectTimeout: 10_000,
    flags: ['-FOUND_ROWS'],       // UPDATE … tells the rows really CHANGED (same as PHP PDO)
    timezone: '+05:30',
    ...dbAuthOptions(c.db_host, c),
  });
  // every pooled connection works in shop time; GROUP_CONCAT (bill item lists) is not cut at MySQL's 1024-byte default
  p.pool.on('connection', cn => { cn.query("SET time_zone = '+05:30', SESSION group_concat_max_len = 1000000"); cn.__tz = true; });
  return p;
}
/** Request connections: one per request, held until the request ends (transactions, FOR UPDATE, GET_LOCK). */
function pool() { return (POOL ??= makePool(Number(cfg().db_pool || 20))); }
/**
 * Read connections for qr(): a SEPARATE pool. A read connection is only ever held for one query and never waits for
 * anything else, so requests that hold a request connection and fan out reads can never starve each other (with one
 * shared pool, 20 requests each holding a connection and waiting for a second one would wait forever).
 */
function readPool() { return (READ_POOL ??= makePool(Number(cfg().db_read_pool || 8))); }
export async function closePool() {
  const ps = [POOL, READ_POOL].filter(Boolean); POOL = null; READ_POOL = null;
  await Promise.all(ps.map(p => p.end().catch(() => {})));
}
async function conn() {
  const c = ctx();
  if (!c.conn) {
    c.conn = await pool().getConnection();
    if (!c.conn.__tz) { await c.conn.query("SET time_zone = '+05:30', SESSION group_concat_max_len = 1000000"); c.conn.__tz = true; }
  }
  return c.conn;
}
async function releaseConn(c) {
  if (!c.conn) return;
  const cn = c.conn; c.conn = null;
  try {
    if (c.inTx) await cn.query('ROLLBACK');
    await cn.query('SELECT RELEASE_ALL_LOCKS()');
    cn.release();
  } catch { try { cn.destroy(); } catch { /* gone */ } }
  c.inTx = false;
}

/* One shop (SABSN), one set of tables. Queries may still name tables as {bills}: q() checks the name is a known table,
   which catches typos early. shopId() is always 1 (used in folder names such as uploads/products/s1/). */
const TABLES = ['settings', 'users', 'devices', 'login_attempts', 'sessions', 'kv', 'categories', 'products', 'customers', 'bills', 'bill_items', 'gst_numbers', 'dues_payments', 'plan_payments', 'admin_notifications', 'password_reset_requests', 'audit_log', 'bill_revisions'];
const SHOP_ID = 1;
export const shopId = () => SHOP_ID;
function shopSql(sql) {
  if (!sql.includes('{')) return sql;
  return sql.replace(/\{([a-z_]+)\}/g, (_, t) => {
    if (!TABLES.includes(t)) throw new Error(`Unknown table {${t}}`);
    return '`' + t + '`';
  });
}

/** One query result — the PDOStatement fetch styles. */
class Result {
  constructor(rows) { this.rows = Array.isArray(rows) ? rows : []; this.header = Array.isArray(rows) ? null : rows; }
  /** fetch(): first row or null */
  get row() { return this.rows[0] ?? null; }
  /** fetchColumn(): first column of the first row, or null */
  get col() { const r = this.rows[0]; return r ? Object.values(r)[0] ?? null : null; }
  /** fetchAll(PDO::FETCH_COLUMN): first column of every row */
  get cols() { return this.rows.map(r => Object.values(r)[0]); }
  /** rowCount() */
  get affected() { return this.header ? this.header.affectedRows : this.rows.length; }
  /** lastInsertId() */
  get insertId() { return this.header ? this.header.insertId : 0; }
}
/** Runs SQL with ? placeholders. {table} names become this shop's tables. */
const sqlArgs = args => args.map(a => (a === undefined ? null : typeof a === 'bigint' ? String(a) : a));
export async function q(sql, args = []) {
  const cn = await conn();
  const [rows] = await cn.query(shopSql(sql), sqlArgs(args));
  return new Result(rows);
}
/**
 * Read-only query on its own pooled connection, so several run at the same time (Promise.all) instead of
 * one after another on the request's connection. Only for SELECTs outside a transaction (reports, dashboard).
 */
export async function qr(sql, args = []) {
  if (ctx().inTx) return q(sql, args);
  const [rows] = await readPool().query(shopSql(sql), sqlArgs(args));
  return new Result(rows);
}
/** MySQL deadlock (1213) / lock wait timeout (1205): the whole transaction may simply be tried again. */
export const isRetryable = e => e?.errno === 1213 || e?.errno === 1205;
/** Named MySQL lock for this request (released when the request ends). Gives up with "busy" instead of going on unlocked. */
export async function getLock(name, seconds = 10) {
  const r = (await q('SELECT GET_LOCK(?, ?)', [name, seconds])).col;
  if (Number(r) !== 1) fail('The server is busy. Please try again in a moment.', 503);
}
/** Like PDO: starting a transaction while one is open is a bug (MySQL would silently COMMIT the open one). */
export async function begin() {
  if (ctx().inTx) throw new Error('A transaction is already open');
  await q('START TRANSACTION'); ctx().inTx = true;
}
/** A read-only transaction that sees the whole database at one moment (consistent backup). */
export async function beginSnapshot() {
  if (ctx().inTx) throw new Error('A transaction is already open');
  await q('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY'); ctx().inTx = true;
}
export async function commit() { await q('COMMIT'); ctx().inTx = false; }
export async function rollback() { if (ctx().inTx) { await q('ROLLBACK'); ctx().inTx = false; } }

/* ---------------- request basics ---------------- */
/** The connection comes from this machine or a private network (a reverse proxy in front of the app). */
export const fromPrivateNet = ip => /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(ip || '')) || ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(String(ip || ''));
/**
 * X-Forwarded-Proto is only believed from a proxy: when a proxy header is configured (trust_proxy_header, as on the
 * live server) or the request comes from this machine / a private network. Anyone else could simply send the header.
 */
export function proxyTrusted(c = ctx()) {
  let trust = false;
  try { trust = !!cfg().trust_proxy_header; } catch { /* no config yet */ }
  return trust || fromPrivateNet(c.ip);
}
export function isHttps() {
  const c = ctx();
  return c.https === true || (c.reqHeaders['x-forwarded-proto'] === 'https' && proxyTrusted(c));
}
export function clientIp() {
  const h = cfg().trust_proxy_header;
  const c = ctx();
  if (h) {
    const v = c.reqHeaders[String(h).toLowerCase().replace(/^http_/, '').replace(/_/g, '-')];
    if (v) { const ip = String(v).split(',').pop().trim(); if (isIp(ip)) return ip; }
  }
  return String(c.ip || '0.0.0.0').replace(/^::ffff:/, '');
}
const isIp = s => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) || (s.includes(':') && /^[0-9a-f:.]+$/i.test(s));

/** Security headers for every API answer. */
export function apiHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store', ...(isHttps() ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
}

/* ---------------- session (MySQL table `sessions`, the id is stored hashed) ---------------- */
const sessCookie = () => (isHttps() ? '__Host-shm_sid' : 'shm_sid');
const sidHash = sid => sha256(`sess|${sid}`);
export async function startSession() {
  const c = ctx();
  const sid = c.cookies[sessCookie()];
  let data = null;
  if (sid && /^[A-Za-z0-9_-]{40,128}$/.test(sid)) {
    const r = (await q('SELECT data FROM sessions WHERE id = ? AND expires > ?', [sidHash(sid), now()])).row;
    if (r) { try { data = JSON.parse(r.data); c.sid = sid; } catch { data = null; } }
  }
  if (!data) { data = {}; c.sid = randomToken(36); c.sidNew = true; }   // strict mode: an unknown id is never taken over
  c.session = data;
  if (data.uid || data.admin_uid) {
    if (now() - Number(data.last || 0) > SESSION_IDLE || now() - Number(data.born || 0) > SESSION_MAX) { c.session = {}; await sessionRegenerate(); }
    else if (now() - Number(c.session.last || 0) >= 60) c.session.last = now();   // idle clock to the minute: no session write on every request
  }
  if (!c.session.csrf) c.session.csrf = randomHex(32);
  c.sessionStart = JSON.stringify(c.session);
}
/** session_regenerate_id(true): a new id; the old one stops working. */
export async function sessionRegenerate() {
  const c = ctx();
  if (c.sid && !c.sidNew) await q('DELETE FROM sessions WHERE id = ?', [sidHash(c.sid)]);
  c.sid = randomToken(36); c.sidNew = true;
}
/** $_SESSION = [...] */
export function sessionSet(obj) { ctx().session = obj; }
/** Saves the session (called by index.js after the handler). */
export async function saveSession() {
  const c = ctx();
  if (!c.session || !c.sid) return;
  const s = JSON.stringify(c.session);
  if (c.sidNew || s !== c.sessionStart || Math.random() < 0.02) {
    await q('INSERT INTO sessions (id, data, expires) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), expires = VALUES(expires)', [sidHash(c.sid), s, now() + SESSION_IDLE]);
    if (Math.random() < 0.01) await q('DELETE FROM sessions WHERE expires < ?', [now()]);
  }
  if (c.sidNew) setCookie(sessCookie(), c.sid, { expires: 0 });
}
export const session = () => ctx().session;

/* ---------------- login ---------------- */
export async function me() {
  return cached('me', async () => {
    const s = session();
    if (!s.uid) await rememberLogin();   // app / phone restarted: this phone's login token logs it back in
    const ss = session();
    if (!ss.uid) return null;
    const out_ = () => {
      const next = { csrf: ss.csrf || randomHex(32) };
      if (ss.admin_uid) { next.admin_uid = ss.admin_uid; next.admin_ver = ss.admin_ver; next.last = ss.last; next.born = ss.born; }
      sessionSet(next);
      return null;
    };
    // device + user in ONE query (was two): the device cookie must still be a live device, the user active, the login version current
    const t = String(getCookie(DEVICE_COOKIE) || '');
    if (!/^[a-f0-9]{64}$/.test(t)) return out_();
    const row = (await q(`SELECT u.id, u.name, u.role, u.billing_allowed, u.login_ver, d.id dev, d.last_used
                            FROM {users} u JOIN {devices} d ON d.token_hash = ? AND d.revoked = 0
                           WHERE u.id = ? AND u.active = 1 AND u.role IN ('owner','staff')`, [sha256(t), Number(ss.uid)])).row;
    if (!row || Number(row.dev) !== Number(ss.dev || 0)) return out_();          // a login belongs to one device
    if (Number(row.login_ver) !== Number(ss.ver ?? -1)) return out_();          // password changed / login reset
    ctx().cache.set('device', { id: Number(row.dev), last_used: row.last_used }); // currentDevice() needs no query now
    const last = row.last_used ? Number(strtotime(String(row.last_used))) || 0 : 0;
    if (last < now() - 3600) await q('UPDATE devices SET last_used = NOW() WHERE id = ?', [Number(row.dev)]);   // at most one write an hour
    return { id: Number(row.id), name: row.name, role: row.role, billing_allowed: Number(row.billing_allowed ?? 1) === 1 };
  });
}
const loginCookie = () => (isHttps() ? '__Host-shm_login' : 'shm_login');
/** After login: a random token saved (hashed) on this phone's device row + an httponly cookie for 400 days. */
export async function rememberSet(dev, uid, ver) {
  const t = randomHex(32);
  await q('UPDATE devices SET login_hash = ?, login_uid = ?, login_ver = ? WHERE id = ?', [sha256(t), uid, ver, dev]);
  setCookie(loginCookie(), t, { expires: now() + 400 * 86400 });
}
export async function rememberClear(dev) {
  if (dev) await q('UPDATE devices SET login_hash = NULL, login_uid = NULL, login_ver = NULL WHERE id = ?', [dev]);
  setCookie(loginCookie(), '', { expires: now() - 3600 });
}
/** The token only works on the same phone (device not removed), for the same shop, and only while the password is unchanged. */
async function rememberLogin() {
  const t = String(getCookie(loginCookie()) || '');
  if (!/^[a-f0-9]{64}$/.test(t)) return;
  const d = await currentDevice(); if (!d) return;
  const r = (await q('SELECT login_uid, login_ver FROM devices WHERE id = ? AND revoked = 0 AND login_hash = ?', [d.id, sha256(t)])).row;
  if (!r || !r.login_uid) return;
  const cur = session();
  const csrf = cur.csrf || randomHex(32);
  await sessionRegenerate();
  sessionSet({
    ...(cur.admin_uid ? { admin_uid: cur.admin_uid, admin_ver: cur.admin_ver } : {}),
    uid: Number(r.login_uid), dev: Number(d.id), ver: Number(r.login_ver), last: now(), born: now(), csrf,
  });
}

/** Admin session identity (separate from shop owner session, never gated by shop plan). */
export async function adminMe() {
  return cached('adminMe', async () => {
    const ss = session();
    if (!ss.admin_uid) return null;
    const row = (await q("SELECT id, name, email, role, login_ver FROM {users} WHERE id = ? AND active = 1 AND role = 'admin'", [Number(ss.admin_uid)])).row;
    if (!row || Number(row.login_ver) !== Number(ss.admin_ver ?? -1)) {
      const next = { ...ss };
      delete next.admin_uid; delete next.admin_ver;
      sessionSet(next);
      return null;
    }
    return { id: Number(row.id), name: row.name, email: row.email, role: 'admin' };
  });
}
export async function needAdmin() {
  const a = await adminMe();
  if (!a) fail('Admin login required.', 401);
  return a;
}
/** Wrong password inside a logged-in session (cancel bill, change password): 5 in 15 minutes ends the session. */
export async function pinGuardFail(why) {
  const s = session();
  const f = (s.pin_fails || []).filter(t => t > now() - 900); f.push(now());
  if (f.length >= 5) {
    await audit(Number(s.uid || 0) || null, 'pin_lockout', why);
    await rememberClear(Number(s.dev || 0));
    sessionSet({}); await sessionRegenerate(); session().csrf = randomHex(32);
    fail('Too many wrong passwords. Please log in again.', 401);
  }
  s.pin_fails = f; await sleep(400); fail('Wrong password.', 403);
}
/** Subscription lock: set by index.js (true = this request may go on). Kept as a hook so core.js does not import the module. */
let planGate = null;
let lockFreeFn = () => false;
export const setPlanGate = fn => { planGate = fn; };
export const setLockFreeCheck = fn => { lockFreeFn = fn; };
export async function needAuth() {
  const u = await me(); if (!u) fail('Please log in again.', 401);
  if (lockFreeFn()) return u;
  if (planGate && !(await planGate(u))) fail('Your SABSN Billing plan is not active. Choose a plan to continue.', 402, { code: 'plan_required' });
  if (!u.billing_allowed) fail('Billing access is disabled for your user account. Contact the administrator.', 403, { code: 'billing_disallowed' });
  return u;
}
export async function needOwner() { const u = await needAuth(); if (u.role !== 'owner') fail('Only the owner can do this.', 403); return u; }

export function csrfCheck() {
  const c = ctx();
  if (c.method === 'GET') return;
  const t = String(c.reqHeaders['x-csrf-token'] || '');
  if (t === '' || !session().csrf || !hashEquals(session().csrf, t)) fail('Security check failed. Please reload the page.', 403);
  const origin = String(c.reqHeaders.origin || '');
  if (origin !== '') {
    let host = '';
    try { host = new URL(origin).host; } catch { /* bad origin */ }
    if (host.toLowerCase() !== String(c.reqHeaders.host || '').toLowerCase()) fail('Request blocked.', 403);
  }
}
/** bcrypt (async: the hashing runs in small slices, so one login does not stop every other request for ~100 ms) */
export const passwordHash = p => bcrypt.hash(p, 10);
export const passwordVerify = async (p, h) => { try { return !!h && await bcrypt.compare(p, h); } catch { return false; } };

/* ---------------- validation (same messages as before) ---------------- */
/** Scalar → string; arrays/objects are refused. */
export function strOf(v, field = 'Value') {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  fail(`${field}: invalid value`);
}
export const clean = v => String(v).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
export function vStr(v, field, max, req = false) {
  if (v === null || v === undefined) v = '';
  if (typeof v !== 'string' && typeof v !== 'number') fail(`${field}: invalid value`);
  v = clean(String(v)).replace(/\s+/gu, ' ');
  if (!isWellFormed(v)) fail(`${field}: invalid text`);
  if (req && v === '') fail(`${field} is required`);
  if (mbLen(v) > max) fail(`${field} is too long (max ${max} letters)`);
  return v;
}
export function vText(v, field, max) {
  if (typeof v !== 'string') v = '';
  v = clean(v.replace(/\r/g, ''));
  if (!isWellFormed(v)) fail(`${field}: invalid text`);
  if (mbLen(v) > max) fail(`${field} is too long`);
  return v;
}
export function vInt(v, field, min, max) {
  if (typeof v === 'string' && /^-?\d{1,10}$/.test(v)) v = parseInt(v, 10);
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) fail(`${field}: please enter a number from ${min} to ${max}`);
  return v;
}
/** Money → paise (int). Accepts 1234, 1234.5, "1,234.50". */
export function vMoney(v, field) {
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string') fail(`${field}: enter a valid amount`);
  v = v.trim().replace(/[, ₹]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) fail(`${field}: enter a valid amount`);
  const p = Math.round(parseFloat(v) * 100);
  if (p <= 0) fail(`${field} must be more than zero`);
  return p;
}
export function vPhone(v) {
  v = strOf(v).replace(/\D/g, '');
  if (v === '') return '';
  if (v.length === 12 && v.startsWith('91')) v = v.slice(2);
  if (!/^[6-9]\d{9}$/.test(v)) fail('Phone must be a 10-digit mobile number');
  return v;
}
/**
 * Customer phone with a country code. India (no code, +91, 91…) → 10 digits as before;
 * other countries → "+<code><number>" (6–15 digits in all, E.164).
 */
export function vCustPhone(v) {
  const raw = strOf(v).trim();
  if (raw === '') return '';
  const intl = /^(\+|00)/.test(raw);
  const d = raw.replace(/^00/, '').replace(/\D/g, '');
  if (!intl || d.startsWith('91')) return vPhone(intl ? d.slice(2) : raw);
  if (d.length < 6 || d.length > 15 || d.startsWith('0')) fail('Phone: type the number with its country code.');
  return '+' + d;
}
/** Login email: trimmed + lower case. '' when empty (callers decide if it is required). */
export function vEmail(v) {
  v = strOf(v, 'Email').trim().toLowerCase();
  if (v === '') return '';
  if (v.length > 120 || !EMAIL_RE.test(v)) fail('Please type a valid email address, like name@gmail.com');
  return v;
}
export const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
export function vGstin(v) {
  v = strOf(v).replace(/\s/g, '').toUpperCase();
  if (v === '') return '';
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v)) fail('GSTIN looks wrong. It has 15 letters/numbers, e.g. 37ABCDE1234F1Z5');
  return v;
}
export function vHsn(v) {
  v = strOf(v).replace(/\s/g, '');
  if (v !== '' && !/^\d{4,8}$/.test(v)) fail('HSN must be 4 to 8 digits');
  return v;
}
export function vBarcode(v) {
  v = strOf(v).replace(/\s/g, '');
  if (v === '') return null;
  if (!/^[0-9A-Za-z-]{3,40}$/.test(v)) fail('Barcode can only have letters, numbers and -');
  return v;
}
export function vDate(v, field) {
  v = strOf(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(`${field}: invalid date`);
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) fail(`${field}: invalid date`);
  return v;
}
/** paise → "1234.50" */
export const money = paise => (paise / 100).toFixed(2);
/** DECIMAL → paise */
export const toPaise = dec => Math.round(Number(dec || 0) * 100);

/* ---------------- audit + small saved values ---------------- */
export async function audit(uid, action, detail = '') {
  await q('INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, ?, ?, ?, NOW())', [uid, action, mbSubstr(detail, 0, 500), clientIp()]);
}
export async function kvRead(k) { const v = (await q('SELECT v FROM kv WHERE k = ?', [k])).col; return v === null ? null : String(v); }
export async function kvPut(k, v) { await q('INSERT INTO kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v)]); }

/* ---------------- CSV (safe against Excel formula injection) ---------------- */
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (s !== '' && ['=', '+', '-', '@', '\t', '\r'].includes(s[0]) && !isNumeric(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
/** SABSN: the shop name as a file-name part (CA and owner see whose file it is). */
export async function shopFileName() {
  const n = String((await q('SELECT shop_name FROM {settings} WHERE id = 1')).col || 'Shop').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase();
  return (n !== '' ? n : 'SHOP').slice(0, 40);
}
export function sendCsv(filename, rows) {
  const text = '﻿' + rows.map(r => r.map(csvCell).join(',') + '\r\n').join('');
  sendRaw(Buffer.from(text, 'utf8'), 'text/csv; charset=utf-8', { filename });
}

/* ---------------- small PHP-like helpers ---------------- */
export const now = () => Math.floor(Date.now() / 1000);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** random_int(min, max), both included */
export const randomInt = (min, max) => crypto.randomInt(min, max + 1);
export const randomHex = bytes => crypto.randomBytes(bytes).toString('hex');
const randomToken = bytes => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s, raw = false) => crypto.createHash('sha256').update(s).digest(raw ? undefined : 'hex');
function hashEquals(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export const mbLen = s => [...String(s)].length;
export const mbSubstr = (s, start, len = undefined) => [...String(s)].slice(start, len === undefined ? undefined : start + len).join('');
const isNumeric = s => typeof s === 'number' ? Number.isFinite(s) : /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(String(s));
const isWellFormed = s => (typeof s.isWellFormed === 'function' ? s.isWellFormed() : !/[\uD800-\uDFFF]/.test(s));
/** number_format($n, $dec, '.', $thousands) */
export function numberFormat(n, dec = 0, point = '.', thousands = ',') {
  const [i, f] = Math.abs(Number(n)).toFixed(dec).split('.');
  return (Number(n) < 0 && Number(Math.abs(Number(n)).toFixed(dec)) !== 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, thousands) + (f ? point + f : '');
}
/** PHP round($n, $dec): halves go AWAY from zero (JS Math.round sends -2.5 to -2). */
export function phpRound(n, dec = 0) {
  const f = 10 ** dec, x = Number(n) * f;
  const r = Math.sign(x) * Math.round(Math.abs(x) + 1e-9);
  return r / f;
}

/* ---------------- dates (India time, like PHP with date_default_timezone_set('Asia/Kolkata')) ---------------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const p2 = n => String(n).padStart(2, '0');
/** PHP date(format, unixSeconds). Supports d D j l N w F m M n t Y y a A g G h H i s c U and \\escapes. */
export function date(fmt, ts = now()) {
  const d = new Date(ts * 1000);
  let o = '';
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '\\') { o += fmt[++i] ?? ''; continue; }
    const H = d.getHours();
    o += ({
      d: () => p2(d.getDate()), D: () => DAY[d.getDay()], j: () => String(d.getDate()), l: () => DAYL[d.getDay()],
      N: () => String(d.getDay() || 7), w: () => String(d.getDay()), F: () => MONTH[d.getMonth()], m: () => p2(d.getMonth() + 1),
      M: () => MON[d.getMonth()], n: () => String(d.getMonth() + 1), t: () => String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()),
      Y: () => String(d.getFullYear()), y: () => p2(d.getFullYear() % 100), a: () => (H < 12 ? 'am' : 'pm'), A: () => (H < 12 ? 'AM' : 'PM'),
      g: () => String(H % 12 || 12), G: () => String(H), h: () => p2(H % 12 || 12), H: () => p2(H), i: () => p2(d.getMinutes()), s: () => p2(d.getSeconds()),
      c: () => date('Y-m-d\\TH:i:s', ts) + '+05:30', U: () => String(ts),
    }[ch] || (() => ch))();
  }
  return o;
}
/**
 * PHP strtotime() for the forms this app uses: "YYYY-MM-DD", "YYYY-MM-DD HH:MM[:SS]", "now", "today", "tomorrow", "yesterday",
 * relative parts "+1 day", "-3 days", "+1 month", "-1 year", "+2 weeks", and "first day of next month" / "last day of last month" / "first day of this month".
 * Returns unix seconds (or false). base = unix seconds the relative parts start from.
 */
export function strtotime(str, base = now()) {
  let s = String(str).trim().toLowerCase();
  let d = new Date(base * 1000);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ t](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (Number.isNaN(d.getTime())) return false;
    s = s.slice(m[0].length).trim();
  }
  const mid = () => d.setHours(0, 0, 0, 0);
  if (/^(now)?$/.test(s)) return Math.floor(d.getTime() / 1000);
  let firstLast = null;
  s = s.replace(/^(first|last) day of\s*/, (_, w) => { firstLast = w; return ''; });
  for (const w of [['today', 0], ['midnight', 0], ['tomorrow', 1], ['yesterday', -1]]) {
    if (s.startsWith(w[0])) { mid(); d.setDate(d.getDate() + w[1]); s = s.slice(w[0].length).trim(); }
  }
  const named = s.match(/^(next|last|this) month/);
  if (named) { d.setDate(1); d.setMonth(d.getMonth() + (named[1] === 'next' ? 1 : named[1] === 'last' ? -1 : 0)); s = s.slice(named[0].length).trim(); }
  const re = /([+-]?\s*\d+)\s*(sec|second|min|minute|hour|day|week|month|year)s?/g;
  let r, any = !!named || !!firstLast || s === '';
  while ((r = re.exec(s))) {
    any = true;
    const n = parseInt(r[1].replace(/\s/g, ''), 10);
    const u = r[2];
    if (u === 'day') d.setDate(d.getDate() + n);
    else if (u === 'week') d.setDate(d.getDate() + 7 * n);
    else if (u === 'month') d.setMonth(d.getMonth() + n);
    else if (u === 'year') d.setFullYear(d.getFullYear() + n);
    else if (u === 'hour') d.setHours(d.getHours() + n);
    else if (u === 'min' || u === 'minute') d.setMinutes(d.getMinutes() + n);
    else d.setSeconds(d.getSeconds() + n);
  }
  if (firstLast === 'first') { d.setDate(1); mid(); }
  if (firstLast === 'last') { d.setMonth(d.getMonth() + 1, 0); mid(); }
  if (!any) return false;
  return Math.floor(d.getTime() / 1000);
}
/** "today" as YYYY-MM-DD */
export const today = () => date('Y-m-d');
/** YYYY-MM-DD + n days */
export const addDays = (ymd, n) => date('Y-m-d', strtotime(`${ymd} ${n >= 0 ? '+' : ''}${n} day`));
