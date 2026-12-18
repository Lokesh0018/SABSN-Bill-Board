/**
 * Creates or updates the Admin login (/admin) from the command line.
 *   npm run set-admin -- --email=admin@sabsn.com --password=AdminPass123 [--name="Platform Admin"]
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, passwordHash, q, vEmail, withContext, Reply } from '../src/core.js';

const { values: opt } = parseArgs({ strict: false, options: { email: { type: 'string' }, password: { type: 'string' }, name: { type: 'string' } } });
if (!opt.email && !opt.password) {
  console.log('Usage: npm run set-admin -- [--email=admin@example.com] [--password=newpassword] [--name="Admin"]');
  process.exit(1);
}

let code = 0;
try {
  await withContext(newContext(), async () => {
    const existing = (await q("SELECT id, email FROM {users} WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1")).row;
    let email = existing?.email || '';
    if (opt.email) {
      try { email = vEmail(opt.email); } catch (e) { throw new Error(e instanceof Reply ? JSON.parse(e.body).error : e.message); }
      if (!email) throw new Error('Invalid email');
      const dup = (await q('SELECT id FROM {users} WHERE email = ? AND id <> ?', [email, existing?.id || 0])).col;
      if (dup) throw new Error(`${email} is already used by another login`);
    }
    if (opt.password) {
      const p = String(opt.password);
      if ([...p].length < 8 || [...p].length > 64 || !/\p{L}/u.test(p) || !/\d/.test(p)) throw new Error('The password needs 8 to 64 characters, with letters and numbers');
    }

    if (!existing) {
      if (!email || !opt.password) throw new Error('Creating a new admin requires both --email and --password');
      const name = String(opt.name || 'Admin').trim().slice(0, 60) || 'Admin';
      const r = await q("INSERT INTO {users} (name, role, email, phone, password_hash) VALUES (?, 'admin', ?, '', ?)", [name, email, await passwordHash(String(opt.password))]);
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'admin_setup', ?, 'cli', NOW())", [Number(r.insertId), email]);
      console.log(`✓ admin created: ${email}`);
    } else {
      if (opt.email) {
        await q('UPDATE {users} SET email = ? WHERE id = ?', [email, existing.id]);
        console.log(`✓ admin email: ${email}`);
      }
      if (opt.name) {
        await q('UPDATE {users} SET name = ? WHERE id = ?', [String(opt.name).trim().slice(0, 60) || 'Admin', existing.id]);
        console.log('✓ admin name updated');
      }
      if (opt.password) {
        await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [await passwordHash(String(opt.password)), existing.id]);
        console.log('✓ admin password updated');
      }
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'admin_cli_update', ?, 'cli', NOW())", [existing.id, email]);
    }
  });
} catch (e) { console.error('✗ ' + e.message); code = 1; }
await closePool();
process.exit(code);
