/**
 * First-time setup on THIS computer (local development):  npm run setup
 *   1. asks for the MySQL / MariaDB details and checks they work (creates the database if it is missing)
 *   2. writes shm-config.json in the project folder (gitignored; https_only off, Telegram + Razorpay off)
 *   3. creates / upgrades the tables (npm run migrate)
 *   4. optionally loads the demo nursery data (npm run seed:demo)
 * For the live server use environment variables instead (deploy/DEPLOY-GUIDE.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FILE = path.join(ROOT, 'shm-config.json');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let hidden = false;
const write = rl._writeToOutput.bind(rl);
rl._writeToOutput = s => { if (!hidden) write(s); };   // while a password is typed nothing is echoed
const ask = (q, def = '') => new Promise(r => rl.question(`${q}${def !== '' ? ` [${def}]` : ''}: `, a => r(a.trim() === '' ? def : a.trim())));
const askSecret = q => new Promise(r => { process.stdout.write(`${q}: `); hidden = true; rl.question('', a => { hidden = false; process.stdout.write('\n'); r(a); }); });
const yes = async (q, def = 'n') => /^y/i.test(await ask(`${q} (y/n)`, def));
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' }).status === 0;

console.log('\n  SHM Billing · local setup\n');
let old = {};
if (fs.existsSync(FILE)) {
  try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { old = {}; }
  if (!(await yes('shm-config.json already exists. Change the database details in it?', 'n'))) {
    old.__keep = true;
  }
}

let db = { host: old.db_host || '127.0.0.1', port: Number(old.db_port || 3306), name: old.db_name || 'shm_billing', user: old.db_user || 'root', pass: old.db_pass || '' };
if (!old.__keep) {
  for (;;) {
    db.host = await ask('MySQL host', db.host);
    db.port = Number(await ask('MySQL port', String(db.port)));
    db.user = await ask('MySQL user', db.user);
    db.pass = await askSecret('MySQL password (hidden)');
    db.name = await ask('Database name', db.name);
    try {
      const c = await mysql.createConnection({ host: db.host, port: db.port, user: db.user, password: db.pass });
      const [rows] = await c.query('SHOW DATABASES LIKE ?', [db.name]);
      if (!rows.length) {
        if (!(await yes(`Database "${db.name}" does not exist. Create it?`, 'y'))) { await c.end(); continue; }
        await c.query(`CREATE DATABASE \`${db.name.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        console.log(`  ✓ database ${db.name} created`);
      }
      await c.end();
      console.log('  ✓ connected to MySQL');
      break;
    } catch (e) {
      console.log(`  ✗ could not connect: ${e.message}\n    Check the details and try again (Ctrl+C to stop).\n`);
    }
  }
  const { __keep, ...keep } = old;
  const conf = {
    db_host: db.host, db_port: db.port, db_name: db.name, db_user: db.user, db_pass: db.pass,
    site_url: 'http://127.0.0.1:5173/', https_only: false,
    key_secret: keep.key_secret || crypto.randomBytes(32).toString('hex'),
    log_dir: '.dev/logs', data_dir: '.dev/data',
    tg_dry: true, tg_token: '', tg_secret: '', tg_admin_chats: [],
    rzp_key_id: '', rzp_key_secret: '', rzp_webhook_secret: '',
    seller_name: 'SHM Technologies', seller_address: '', seller_email: '', seller_gstin: '', support_phone: '',
    ...keep,
    ...{ db_host: db.host, db_port: db.port, db_name: db.name, db_user: db.user, db_pass: db.pass },
  };
  fs.writeFileSync(FILE, JSON.stringify(conf, null, 2) + '\n', { mode: 0o600 });
  console.log(`  ✓ wrote ${path.relative(ROOT, FILE)} (gitignored)\n`);
}
rl.pause();

console.log('  Creating / upgrading the tables …\n');
if (!run(['server/sql/migrate.js'])) { console.log('\n  ✗ npm run migrate failed (see above).'); process.exit(1); }

rl.resume();
if (await yes('\nLoad the demo nursery data (products + a month of bills) into one shop? It REPLACES that shop\'s bills and products', 'n')) {
  const shop = await ask('Shop number', '3');
  rl.close();
  run(['server/scripts/seed-demo.js', `--shop=${shop}`]);
} else rl.close();

console.log('\n  Done. Start everything with:  npm run dev   → http://127.0.0.1:5173\n');
