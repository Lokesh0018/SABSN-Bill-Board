/**
 * Changes the owner login (email and/or password) from the command line — e.g. when the password is forgotten.
 *   npm run set-login -- --email=sabsnnursery@gmail.com --password=sabsn@123
 * A new password logs every phone and computer out (they log in again with the new one), like Settings → Change password.
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, passwordHash, q, vEmail, withContext, Reply } from '../src/core.js';

const { values: opt } = parseArgs({ strict: false, options: { email: { type: 'string' }, password: { type: 'string' } } });
if (!opt.email && !opt.password) { console.log('Usage: npm run set-login -- [--email=name@gmail.com] [--password=newpassword]'); process.exit(1); }
let code = 0;
try {
  await withContext(newContext(), async () => {
    const owner = (await q("SELECT id, email FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row;
    if (!owner) throw new Error('There is no owner login yet: open the app to set it up (or run npm run seed:demo)');
    if (opt.email) {
      let email;
      try { email = vEmail(opt.email); } catch (e) { throw new Error(e instanceof Reply ? JSON.parse(e.body).error : e.message); }
      if ((await q('SELECT id FROM {users} WHERE email = ? AND id <> ?', [email, owner.id])).col) throw new Error(`${email} is already used by another login`);
      await q('UPDATE {users} SET email = ? WHERE id = ?', [email, owner.id]);
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'email_change', ?, 'cli', NOW())", [owner.id, `${owner.email || ''} -> ${email}`]);
      console.log(`✓ login email: ${email}`);
    }
    if (opt.password) {
      const p = String(opt.password);
      if ([...p].length < 8 || [...p].length > 64 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new Error('The password needs 8 to 64 characters, with letters and numbers');
      await q('UPDATE {users} SET password_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [await passwordHash(p), owner.id]);   // every device logs in again
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'password_change', 'set from the command line', 'cli', NOW())", [owner.id]);
      console.log('✓ new password set (every device logs in again)');
    }
  });
} catch (e) { console.error('✗ ' + e.message); code = 1; }
await closePool();
process.exit(code);
