/**
 * Full database backup to a .sql file (every table: structure + rows), no mysqldump needed.
 *   npm run backup:db            → .dev/backup-<date>.sql
 *   npm run backup:db -- --out=FILE
 * Restore: mysql <database> < FILE  (or phpMyAdmin → Import)
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import mysql from 'mysql2';
import { ROOT, cfg, closePool, date, newContext, q, withContext } from '../src/core.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out = values.out || path.join(ROOT, '.dev', `backup-${date('Ymd-His')}.sql`);

await withContext(newContext(), async () => {
  const parts = [`-- SABSN Billing full backup ${date('c')} (database ${cfg().db_name})\n-- Restore: mysql <database> < this file\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n`];
  const tables = (await q("SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME")).rows.map(r => r.t);
  let total = 0;
  for (const t of tables) {
    const create = (await q(`SHOW CREATE TABLE \`${t}\``)).row['Create Table'];
    parts.push(`\nDROP TABLE IF EXISTS \`${t}\`;\n${create};\n`);
    const rows = (await q(`SELECT * FROM \`${t}\``)).rows;
    total += rows.length;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const cols = Object.keys(chunk[0]).map(c => `\`${c}\``).join(', ');
      parts.push(`INSERT INTO \`${t}\` (${cols}) VALUES\n` + chunk.map(r => '(' + Object.values(r).map(v => mysql.escape(v)).join(', ') + ')').join(',\n') + ';\n');
    }
  }
  parts.push('\nSET FOREIGN_KEY_CHECKS=1;\n');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, parts.join(''));
  console.log(`backup: ${tables.length} tables, ${total} rows → ${out}`);
});
await closePool();
