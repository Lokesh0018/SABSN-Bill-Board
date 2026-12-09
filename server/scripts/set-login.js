/**
 * Changes a shop's owner login (email and/or password) from the command line — for the shop owner or the admin.
 *   npm run set-login -- --shop=1 --email=sabsnnursery@gmail.com --password=sabsn@123
 * A new password logs every phone and computer out (they log in again with the new one), the same as
 * Settings → Change password. The email must not belong to another shop.
 */
import { parseArgs } from 'node:util';
import { closePool, newContext, passwordHash, q, shopUse, vEmail, withContext, Reply } from '../src/core.js';

const { values: opt } = parseArgs({ strict: false, options: { shop: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' } } });
if (!/^\d+$/.test(String(opt.shop ?? '')) || (!opt.email && !opt.password)) {
  console.log('Usage: npm run set-login -- --shop=ID [--email=name@gmail.com] [--password=newpassword]');
  process.exit(1);
}
const SHOP = Number(opt.shop);
let code = 0;
try {
  await withContext(newContext(), async () => {
    const shop = (await q('SELECT id, name, owner_email FROM shops WHERE id = ?', [SHOP])).row;
    if (!shop) throw new Error(`Shop #${SHOP} not found`);
    shopUse(SHOP);
    const owner = (await q("SELECT id FROM {users} WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")).row;
    if (!owner) throw new Error(`Shop #${SHOP} has no owner login yet: run npm run seed:demo, or set it up in the app`);
    if (opt.email) {
      let email;
      try { email = vEmail(opt.email); } catch (e) { throw new Error(e instanceof Reply ? JSON.parse(e.body).error : e.message); }
      if ((await q('SELECT id FROM shops WHERE owner_email = ? AND id <> ?', [email, SHOP])).col) throw new Error(`${email} is already the login of another shop`);
      await q('UPDATE shops SET owner_email = ? WHERE id = ?', [email, SHOP]);
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'email_change', ?, 'cli', NOW())", [owner.id, `${shop.owner_email || ''} -> ${email}`]);
      console.log(`✓ shop #${SHOP} ${shop.name}: login email ${email}`);
    }
    if (opt.password) {
      const p = String(opt.password);
      if ([...p].length < 6 || [...p].length > 64) throw new Error('The password needs 6 to 64 letters or numbers');
      await q('UPDATE {users} SET pin_hash = ?, login_ver = login_ver + 1 WHERE id = ?', [passwordHash(p), owner.id]);   // every device logs in again
      await q("INSERT INTO {audit_log} (user_id, action, detail, ip, at) VALUES (?, 'password_change', 'set from the command line', 'cli', NOW())", [owner.id]);
      console.log(`✓ shop #${SHOP} ${shop.name}: new password set (every device logs in again)`);
    }
  });
} catch (e) { console.error('✗ ' + e.message); code = 1; }
await closePool();
process.exit(code);
