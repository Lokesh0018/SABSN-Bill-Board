import { splitPhone } from './phone';
/** Number, money and date formatting used across the app (Indian conventions). */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** ₹1,23,456 for whole rupees, ₹1,23,456.50 with paise (always two digits, never ₹225.5) */
export const rs = (n: number | string | null | undefined) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return '₹' + v.toLocaleString('en-IN', Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** 1,23,456.50 (always two decimals, no symbol) */
export const rs2 = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1.2L · ₹45k · ₹3.4Cr: short labels for charts */
export const rsK = (n: number) => {
  const f = (v: number, u: string) => '₹' + String(+v.toFixed(v >= 10 ? 0 : 1)) + u;
  return n >= 1e7 ? f(n / 1e7, 'Cr') : n >= 1e5 ? f(n / 1e5, 'L') : n >= 1e3 ? f(n / 1e3, 'k') : '₹' + Math.round(n);
};

/** GST amounts come from the server in paise */
export const paise2 = (p: number | null | undefined) => '₹' + rs2((p || 0) / 100);
export const paise0 = (p: number | null | undefined) => '₹' + Math.round((p || 0) / 100).toLocaleString('en-IN');

/** "2026-12-08" → "08-12-2026" */
export const dmy = (ymd: string | null | undefined) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).split('-');
  return `${d}-${m}-${y}`;
};

/** Date → "2026-12-08" in local time (toISOString would shift it in India) */
export const ymdOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const today = () => ymdOf(new Date());
export const daysAgo = (n: number) => ymdOf(new Date(Date.now() - n * 864e5));

/** "2027-01-18" → "18 Jan 2027" */
export const niceDate = (ymd: string, year = true) => {
  const [y, m, d] = String(ymd).split('-');
  return `${+d} ${MONTHS[+m - 1] || m}${year ? ' ' + y : ''}`;
};

/** "2026-12-08" → "08 Dec 2026" */
export const longDate = (ymd: string | null | undefined) => {
  if (!ymd) return '—';
  return new Date(ymd + 'T00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/** "2026-11" → "Nov 2026" */
export const monthName = (ym: string) =>
  new Date(ym + '-01T00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

export const dayBefore = (ymd: string) => {
  const d = new Date(ymd + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return ymdOf(d);
};

export const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

export const pct = (n: number) => (Math.round(n * 100) / 100).toString();

export const plural = (n: number, word: string, many = word + 's') => `${n} ${n === 1 ? word : many}`;

/** "Sri Ayyappa Bala Sai" → "SA" · "Cocopeat & Coco Fibre" → "CC" (only words that start with a letter or digit count) */
export const initials = (name: string) =>
  String(name || '').split(/[\s,&/+()-]+/).filter(w => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/** Any typed phone → 10 digits (drops a leading 91) */
export const cleanPhone = (v: string) => String(v || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').slice(0, 10);

/** "98480 12345" · other countries "+971 501234567" */
export const prettyPhone = (p: string) => {
  const s = String(p || '');
  if (s.startsWith('+')) { const { country, national } = splitPhone(s); return `+${country.dial} ${national}`; }
  return s.replace(/(\d{5})(\d{5})/, '$1 $2');
};

/** Money box typing: digits + one dot + 2 decimals */
export const cleanMoney = (v: string, maxInt = 9) => {
  let s = String(v).replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return s.slice(0, maxInt + 3);
};

export const toNum = (v: string | number | null | undefined) => {
  const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Safe file-name piece: "Hari Prasad" → "Hari-Prasad" */
export const fileSafe = (v: string | null | undefined, fallback = 'Customer') =>
  String(v || '').normalize('NFKD').replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/[\s-]+/g, '-').slice(0, 40) || fallback;

/** "2026-11-11" → "11-Nov-2026" */
export const dateForFile = (ymd: string) => {
  const [y, m, d] = String(ymd).split('-');
  return `${d}-${MONTHS[+m - 1] || m}-${y}`;
};
