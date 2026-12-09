/**
 * First-time setup on THIS computer (local development):  npm run setup
 *   1. asks for the MySQL / MariaDB details and checks they work (creates the database if it is missing)
 *   2. writes shm-config.json in the project folder (gitignored; https_only off, Telegram + Razorpay off)
 *   3. creates / upgrades the tables (npm run migrate)
 *   4. optionally loads the demo nursery data (npm run seed:demo)
 *
 * One line, no questions:   npm run setup -- --password=YOUR_MYSQL_PASSWORD --demo
 *   (also --host --port --user --db; --demo[=SHOP] loads the demo nursery data, default shop 3)
 * For the live server use environment variables instead (deploy/DEPLOY-GUIDE.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import mysql from 'mysql2/promise';
import { dbAuthOptions } from '../src/core.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FILE = path.join(ROOT, 'shm-config.json');
const { values: opt } = parseArgs({
  strict: false,
  options: { host: { type: 'string' }, port: { type: 'string' }, user: { type: 'string' }, password: { type: 'string' }, db: { type: 'string' }, demo: { type: 'string' } },
});
const quiet = typeof opt.password === 'string';   // everything came on the command line: ask nothing

let rl = null, hidden = false;
function io() {
  if (rl) return rl;
  rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const write = rl._writeToOutput.bind(rl);
  rl._writeToOutput = s => { if (!hidden) write(s); };   // while a password is typed nothing is echoed
  return rl;
}
const ask = (q, def = '') => (quiet ? Promise.resolve(def)
  : new Promise(r => io().question(`${q}${def !== '' ? ` [${def}]` : ''}: `, a => r(a.trim() === '' ? def : a.trim()))));
const askSecret = q => new Promise(r => { process.stdout.write(`${q}: `); hidden = true; io().question('', a => { hidden = false; process.stdout.write('\n'); r(a); }); });
const yes = async (q, def = 'n') => /^y/i.test(await ask(`${q} (y/n)`, def));
const run = args => spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;

console.log('\n  SHM Billing · local setup\n');
let old = {}, keepOld = false;
if (fs.existsSync(FILE)) {
  try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { old = {}; }
  keepOld = !quiet && !(await yes('shm-config.json already exists. Change the database details in it?', 'n'));
}

// defaults = the MySQL Workbench connection on this computer
const db = { host: opt.host || old.db_host || 'localhost', port: Number(opt.port || old.db_port || 3306), name: opt.db || old.db_name || 'sabsn_billing', user: opt.user || old.db_user || 'root', pass: old.db_pass || '' };
if (!keepOld) {
  for (;;) {
    db.host = await ask('MySQL host', db.host);
    db.port = Number(await ask('MySQL port', String(db.port)));
    db.user = await ask('MySQL user', db.user);
    db.pass = quiet ? opt.password : await askSecret('MySQL password (hidden)');
    db.name = await ask('Database name', db.name);
    try {
      const c = await mysql.createConnection({ host: db.host, port: db.port, user: db.user, password: db.pass, ...dbAuthOptions(db.host) });
      const [rows] = await c.query('SHOW DATABASES LIKE ?', [db.name]);
      if (!rows.length) {
        if (!(await yes(`Database "${db.name}" does not exist. Create it?`, 'y'))) { await c.end(); continue; }
        await c.query(`CREATE DATABASE \`${db.name.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        console.log(`  ✓ database ${db.name} created`);
      }
      await c.end();
      console.log(`  ✓ connected to MySQL as ${db.user}@${db.host}:${db.port}, database ${db.name}`);
      break;
    } catch (e) {
      console.log(`  ✗ could not connect as ${db.user}@${db.host}:${db.port}: ${e.message}`);
      if (quiet) { console.log('    Check the password (the one MySQL Workbench uses) and run it again.\n'); process.exit(1); }
      console.log('    Check the details and try again (Ctrl+C to stop).\n');
    }
  }
  const conf = {
    site_url: 'http://127.0.0.1:5173/', https_only: false,
    key_secret: old.key_secret || crypto.randomBytes(32).toString('hex'),
    log_dir: '.dev/logs', data_dir: '.dev/data',
    tg_dry: true, tg_token: '', tg_secret: '', tg_admin_chats: [],
    rzp_key_id: '', rzp_key_secret: '', rzp_webhook_secret: '',
    seller_name: 'SHM Technologies', seller_address: '', seller_email: '', seller_gstin: '', support_phone: '',
    ...old,
    db_host: db.host, db_port: db.port, db_name: db.name, db_user: db.user, db_pass: db.pass,
  };
  fs.writeFileSync(FILE, JSON.stringify(conf, null, 2) + '\n', { mode: 0o600 });
  console.log(`  ✓ wrote ${path.relative(ROOT, FILE)} (gitignored)\n`);
}
rl?.pause();

console.log('  Creating / upgrading the tables …\n');
if (!run(['server/sql/migrate.js'])) { console.log('\n  ✗ npm run migrate failed (see above).'); process.exit(1); }

let shop = null;
if (quiet) shop = opt.demo !== undefined ? (/^\d+$/.test(String(opt.demo)) ? String(opt.demo) : '3') : null;
else {
  rl?.resume();
  if (await yes('\nLoad the demo nursery data (products + a month of bills) into one shop? It REPLACES that shop\'s bills and products', 'n')) shop = await ask('Shop number', '3');
}
rl?.close();
if (shop) run(['server/scripts/seed-demo.js', `--shop=${shop}`]);

console.log('\n  Done. Start everything with:  npm run dev   → http://127.0.0.1:5173\n');
