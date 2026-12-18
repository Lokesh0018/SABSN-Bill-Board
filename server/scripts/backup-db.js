/**
 * Full database backup to a .sql.gz file (every table: structure + rows), no mysqldump needed.
 *   npm run backup:db                       → <data_dir>/backups/backup-<date>.sql.gz  (data_dir: next to shm-config.json)
 *   npm run backup:db -- --out=FILE         → that file (.sql = plain text, .sql.gz = compressed)
 *   npm run backup:db -- --keep=30          → also deletes all but the newest 30 backups in that folder
 * Every table is read inside ONE consistent snapshot, so a bill saved while the backup runs is either fully in it or not
 * at all. Rows are streamed to the file, so memory stays small however big the shop gets.
 * Daily on the server (cron): 30 2 * * *  cd <app folder> && npm run backup:db -- --keep=30
 * Restore: gunzip -c FILE | mysql <database>   (or: mysql <database> < FILE.sql, or phpMyAdmin → Import)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import mysql from 'mysql2';
import { beginSnapshot, cfg, closePool, commit, date, newContext, q, withContext } from '../src/core.js';

const { values } = parseArgs({ options: { out: { type: 'string' }, keep: { type: 'string' } } });
const dir = values.out ? path.dirname(path.resolve(values.out)) : path.join(cfg().data_dir, 'backups');
const out = values.out ? path.resolve(values.out) : path.join(dir, `backup-${date('Ymd-His')}.sql.gz`);
const keep = values.keep ? Math.max(1, Number.parseInt(values.keep, 10) || 0) : 0;

fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const tmp = out + '.part';   // written under another name first: a half-written backup never looks like a good one
const file = fs.createWriteStream(tmp, { mode: 0o600 });
const sink = out.endsWith('.gz') ? zlib.createGzip({ level: 6 }) : null;
if (sink) sink.pipe(file);
const stream = sink || file;
const write = async text => { if (!stream.write(text)) await once(stream, 'drain'); };

let tables = [], total = 0;
try {
  await withContext(newContext(), async () => {
    await write(`-- SABSN Billing full backup ${date('c')} (database ${cfg().db_name})\n-- Restore: mysql <database> < this file\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n`);
    tables = (await q("SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME")).rows.map(r => r.t);
    const creates = [];
    for (const t of tables) creates.push((await q(`SHOW CREATE TABLE \`${t}\``)).row['Create Table']);   // DDL before the snapshot (it would end it)
    await beginSnapshot();
    try {
      for (let k = 0; k < tables.length; k++) {
        const t = tables[k];
        await write(`\nDROP TABLE IF EXISTS \`${t}\`;\n${creates[k]};\n`);
        // page through the primary key order so a big table is never fully in memory
        const pk = (await q(`SELECT COLUMN_NAME c FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY ORDINAL_POSITION`, [t])).rows.map(r => r.c);
        const order = pk.length ? ` ORDER BY ${pk.map(c => `\`${c}\``).join(', ')}` : '';
        for (let off = 0; ; off += 1000) {
          const rows = (await q(`SELECT * FROM \`${t}\`${order} LIMIT 1000 OFFSET ${off}`)).rows;
          if (!rows.length) break;
          total += rows.length;
          const cols = Object.keys(rows[0]).map(c => `\`${c}\``).join(', ');
          await write(`INSERT INTO \`${t}\` (${cols}) VALUES\n` + rows.map(r => '(' + Object.values(r).map(v => mysql.escape(v)).join(', ') + ')').join(',\n') + ';\n');
          if (rows.length < 1000) break;
        }
      }
    } finally { await commit(); }
    await write('\nSET FOREIGN_KEY_CHECKS=1;\n-- end of backup\n');
  });
  stream.end();
  await once(file, 'close');
  fs.renameSync(tmp, out);
  console.log(`backup: ${tables.length} tables, ${total} rows → ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
  if (keep) {
    const old = fs.readdirSync(dir).filter(f => /^backup-\d{8}-\d{6}\.sql(\.gz)?$/.test(f)).sort().reverse().slice(keep);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
    if (old.length) console.log(`removed ${old.length} older backup(s), kept the newest ${keep}`);
  }
} catch (e) {
  stream.destroy(); file.destroy();
  fs.rmSync(tmp, { force: true });
  console.error('✗ backup failed: ' + (e?.message || e));
  process.exitCode = 1;
}
await closePool();
