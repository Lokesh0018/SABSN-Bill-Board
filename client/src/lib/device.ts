/**
 * A stable id for this browser. Typing the license key again on the same browser
 * keeps its device slot instead of using a new one.
 */
export function installId(): string {
  try {
    let id = localStorage.getItem('shm_inst');
    if (!/^[a-f0-9]{32}$/.test(id || '')) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('shm_inst', id);
    }
    return 'w' + id;
  } catch {
    return '';
  }
}

/** The login email, remembered on this device after a successful login. */
export const savedEmail = {
  get: () => { try { return localStorage.getItem('shm_email') || ''; } catch { return ''; } },
  set: (e: string) => { try { localStorage.setItem('shm_email', e); } catch { /* private mode */ } },
};
