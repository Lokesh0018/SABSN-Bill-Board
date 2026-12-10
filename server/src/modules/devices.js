/**
 * The phones and computers that use the shop. A device gets a random cookie (stored hashed) the first time it logs in;
 * the owner sees every device in Settings → Devices and can remove a lost one (its login stops at once).
 */
import { DEVICE_COOKIE, begin, cached, commit, getCookie, isHttps, now, q, rollback, setCookie, sha256, randomHex, strtotime } from '../core.js';
import { deviceName } from './auth.js';

/** This request's device (from its cookie), or null. Cached per request. */
export async function currentDevice() {
  return cached('device', async () => {
    const t = String(getCookie(DEVICE_COOKIE) || '');
    if (!/^[a-f0-9]{64}$/.test(t)) return null;
    const d = (await q('SELECT id, last_used FROM devices WHERE token_hash = ? AND revoked = 0', [sha256(t)])).row;
    if (!d) return null;
    const last = d.last_used ? Number(strtotime(String(d.last_used))) || 0 : 0;
    if (last < now() - 3600) await q('UPDATE devices SET last_used = NOW() WHERE id = ?', [d.id]);   // "used" = really used (at most one write an hour)
    return { id: Number(d.id), last_used: d.last_used };
  });
}

/**
 * Gives this phone / computer its place (cookie for 400 days). The same browser or phone app coming back
 * (same install id) keeps its old place and the name the owner gave it.
 * @returns {Promise<[number, boolean]>} [device id, was it the same install again]
 */
export async function deviceAdd(installRaw) {
  const install = /^[A-Za-z0-9_-]{8,80}$/.test(String(installRaw || '')) ? sha256('inst|' + installRaw) : '';
  const t = randomHex(32);
  let dev, same = false;
  await begin();
  try {
    const old = install ? (await q('SELECT id FROM devices WHERE install_id = ? AND revoked = 0 LIMIT 1 FOR UPDATE', [install])).col : null;
    if (old) {
      await q('UPDATE devices SET token_hash = ?, last_used = NOW() WHERE id = ?', [sha256(t), old]);
      dev = Number(old); same = true;
    } else {
      dev = (await q('INSERT INTO devices (token_hash, install_id, name, last_used) VALUES (?, ?, ?, NOW())', [sha256(t), install, deviceName()])).insertId;
    }
    await commit();
  } catch (e) { await rollback(); throw e; }
  setCookie(DEVICE_COOKIE, t, { expires: now() + 400 * 86400, secure: isHttps() });
  return [dev, same];
}
