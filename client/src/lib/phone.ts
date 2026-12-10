/**
 * Customer phone numbers with a country code.
 * Stored as: India → 10 digits ("9848012345", like every older bill); other countries → "+<code><number>" ("+971501234567").
 */
export interface Country { iso: string; name: string; dial: string; min: number; max: number }

/** min / max = digits after the country code (no leading 0). India first = the default. */
export const COUNTRIES: Country[] = [
  { iso: 'IN', name: 'India', dial: '91', min: 10, max: 10 },
  { iso: 'AE', name: 'UAE', dial: '971', min: 9, max: 9 },
  { iso: 'SA', name: 'Saudi Arabia', dial: '966', min: 9, max: 9 },
  { iso: 'QA', name: 'Qatar', dial: '974', min: 8, max: 8 },
  { iso: 'KW', name: 'Kuwait', dial: '965', min: 8, max: 8 },
  { iso: 'OM', name: 'Oman', dial: '968', min: 8, max: 8 },
  { iso: 'BH', name: 'Bahrain', dial: '973', min: 8, max: 8 },
  { iso: 'US', name: 'USA', dial: '1', min: 10, max: 10 },
  { iso: 'CA', name: 'Canada', dial: '1', min: 10, max: 10 },
  { iso: 'GB', name: 'UK', dial: '44', min: 10, max: 10 },
  { iso: 'AU', name: 'Australia', dial: '61', min: 9, max: 9 },
  { iso: 'NZ', name: 'New Zealand', dial: '64', min: 8, max: 10 },
  { iso: 'SG', name: 'Singapore', dial: '65', min: 8, max: 8 },
  { iso: 'MY', name: 'Malaysia', dial: '60', min: 9, max: 10 },
  { iso: 'NP', name: 'Nepal', dial: '977', min: 10, max: 10 },
  { iso: 'BD', name: 'Bangladesh', dial: '880', min: 10, max: 10 },
  { iso: 'LK', name: 'Sri Lanka', dial: '94', min: 9, max: 9 },
  { iso: 'PK', name: 'Pakistan', dial: '92', min: 10, max: 10 },
  { iso: 'DE', name: 'Germany', dial: '49', min: 10, max: 11 },
  { iso: 'FR', name: 'France', dial: '33', min: 9, max: 9 },
  { iso: 'IT', name: 'Italy', dial: '39', min: 9, max: 10 },
  { iso: 'NL', name: 'Netherlands', dial: '31', min: 9, max: 9 },
  { iso: 'IE', name: 'Ireland', dial: '353', min: 9, max: 9 },
  { iso: 'ZA', name: 'South Africa', dial: '27', min: 9, max: 9 },
  { iso: 'KE', name: 'Kenya', dial: '254', min: 9, max: 9 },
  { iso: 'NG', name: 'Nigeria', dial: '234', min: 10, max: 10 },
  { iso: 'JP', name: 'Japan', dial: '81', min: 10, max: 10 },
  { iso: 'CN', name: 'China', dial: '86', min: 11, max: 11 },
  { iso: 'HK', name: 'Hong Kong', dial: '852', min: 8, max: 8 },
  { iso: 'TH', name: 'Thailand', dial: '66', min: 9, max: 9 },
  { iso: 'ID', name: 'Indonesia', dial: '62', min: 9, max: 12 },
  { iso: 'PH', name: 'Philippines', dial: '63', min: 10, max: 10 },
];
export const DEFAULT_COUNTRY = COUNTRIES[0];
export const countryOf = (iso: string) => COUNTRIES.find(c => c.iso === iso) || DEFAULT_COUNTRY;

/** "+971501234567" → UAE + "501234567"; "9848012345" → India + "9848012345". Longest code wins. */
export function splitPhone(stored: string): { country: Country; national: string } {
  const s = String(stored || '');
  if (!s.startsWith('+')) return { country: DEFAULT_COUNTRY, national: s.replace(/\D/g, '') };
  const d = s.replace(/\D/g, '');
  const hit = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find(c => d.startsWith(c.dial));
  return hit ? { country: hit, national: d.slice(hit.dial.length) } : { country: DEFAULT_COUNTRY, national: d.slice(-10) };
}

/** What the server stores */
export const joinPhone = (c: Country, national: string) => (!national ? '' : c.iso === 'IN' ? national : `+${c.dial}${national}`);

/** Typed / pasted text → digits for this country (drops a typed country code or a leading 0, stops at the max). */
export function cleanNational(c: Country, raw: string) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length > c.max && d.startsWith(c.dial)) d = d.slice(c.dial.length);
  if (d.length > c.max && d.startsWith('0')) d = d.replace(/^0+/, '');
  if (c.iso !== 'IN' && d.startsWith('0')) d = d.replace(/^0+/, '');
  return d.slice(0, c.max);
}

/** Pasted "+971 50 123 4567" / "00971…" → that country */
export function countryFromPaste(raw: string): Country | null {
  const t = String(raw || '').trim();
  if (!/^(\+|00)/.test(t)) return null;
  return splitPhone('+' + t.replace(/^00/, '').replace(/\D/g, '')).country;
}

export function phoneError(c: Country, national: string): string {
  if (!national) return 'Type the customer phone number.';
  if (c.iso === 'IN') return /^[6-9]\d{9}$/.test(national) ? '' : 'Type the 10-digit mobile number (starts with 6, 7, 8 or 9).';
  if (national.length < c.min || national.length > c.max)
    return `A ${c.name} number has ${c.min === c.max ? c.min : `${c.min}–${c.max}`} digits after +${c.dial}.`;
  return '';
}

/** Number for wa.me links (digits only, with the country code) */
export const waNumber = (stored: string) => {
  const s = String(stored || '');
  return !s ? '' : s.startsWith('+') ? s.replace(/\D/g, '') : '91' + s;
};
