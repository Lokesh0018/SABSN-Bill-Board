/**
 * Thin fetch wrapper for the Node.js API (api/<route>, e.g. api/bills/get?id=7).
 * - same-origin session cookie + X-CSRF-Token on every write
 * - retries a write once when the CSRF token went stale
 * - licence / session answers (401, 403 + code) are routed to the app through `apiEvents`
 */

const BASE = import.meta.env.BASE_URL || '/';

export type LicenseCode = 'license' | 'blocked' | 'newshop' | 'readonly' | 'feature';

export interface ApiEvents {
  /** session ended (logged out elsewhere, password changed …) */
  onUnauthorized?: (message: string) => void;
  /** a licence answer: no key on this device, shop paused, plan ended, feature not in the plan */
  onLicense?: (code: LicenseCode, data: { error: string; feature?: string }) => void;
  /** any successful write (used to refresh menu badges) */
  onMutated?: (route: string) => void;
}
export const apiEvents: ApiEvents = {};

export class ApiError extends Error {
  status: number;
  code?: string;
  /** the app already showed this answer on screen; callers should not toast it again */
  handled: boolean;
  constructor(message: string, status = 0, code?: string, handled = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.handled = handled;
  }
}

let csrfToken = '';
export const setCsrf = (t: string | undefined) => { if (t) csrfToken = t; };

type Params = Record<string, string | number | boolean | null | undefined>;

export function apiUrl(route: string, params: Params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) qs.set(k, String(v));
  const s = qs.toString();
  return `${BASE}api/${route.split('/').map(encodeURIComponent).join('/')}${s ? '?' + s : ''}`;
}

/** Server paths like "uploads/products/s1/abc.jpg" → URL that works on every route */
export const assetUrl = (path: string | null | undefined) => (path ? `${BASE}${path.replace(/^\//, '')}` : '');

export const legalUrl = (hash = '') => `${BASE}api/legal.php${hash ? '#' + hash : ''}`;

interface Options {
  method?: 'GET' | 'POST';
  body?: unknown;
  form?: FormData;
  params?: Params;
}

export async function api<T = Record<string, unknown>>(route: string, opts: Options = {}, retried = false): Promise<T> {
  const { method = 'GET', body, form, params } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  let payload: BodyInit | undefined;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  if (form) payload = form;

  let res: Response;
  try {
    res = await fetch(apiUrl(route, params), { method, credentials: 'same-origin', headers, body: payload });
  } catch {
    throw new ApiError('No internet connection. Please try again.', 0, 'offline');
  }
  let data: { error?: string; code?: string; feature?: string; csrf?: string } & Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* not JSON */ }

  // A write that was still running when the session rotated can hand out a new token: fetch it and try once more.
  if (res.status === 403 && method !== 'GET' && !form && !retried && /^Security check failed/.test(data.error || '')) {
    try {
      const me = await (await fetch(apiUrl('auth/me'), { credentials: 'same-origin' })).json();
      if (me.csrf) { csrfToken = me.csrf; return api<T>(route, opts, true); }
    } catch { /* fall through */ }
  }

  if (res.status === 401 && route !== 'auth/login') {
    const msg = data.error || 'Please log in again.';
    apiEvents.onUnauthorized?.(msg);
    throw new ApiError(msg, 401, 'auth', true);
  }

  if (res.status === 403 && data.code && route !== 'license/activate') {
    const code = data.code as LicenseCode;
    if (['license', 'blocked', 'newshop', 'readonly', 'feature'].includes(code)) {
      apiEvents.onLicense?.(code, { error: data.error || '', feature: data.feature });
      throw new ApiError(data.error || 'Not available on this plan.', 403, code, true);
    }
  }

  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', res.status, data.code);
  if (data.csrf) csrfToken = data.csrf;
  if (method !== 'GET' && route !== 'badges') apiEvents.onMutated?.(route);
  return data as T;
}

export const apiGet = <T>(route: string, params?: Params) => api<T>(route, { params });
export const apiPost = <T>(route: string, body: unknown = {}) => api<T>(route, { method: 'POST', body });
export const apiUpload = <T>(route: string, form: FormData) => api<T>(route, { method: 'POST', form });

/** Downloads (Excel, backup, CSV template): the browser handles the file. */
export function download(route: string, params?: Params) {
  const a = document.createElement('a');
  a.href = apiUrl(route, params);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function fetchBlob(route: string, params?: Params) {
  const res = await fetch(apiUrl(route, params), { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError('Could not prepare the file. Please try again.', res.status);
  return res.blob();
}
