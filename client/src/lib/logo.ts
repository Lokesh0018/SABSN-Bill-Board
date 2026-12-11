/** Shop logo (made from docs/reference/brand/SABSN-logo-original.png) + the A4 letterhead (public/letterhead.jpg). */
import logo96 from '@/assets/brand/logo-96.webp';
import logo192 from '@/assets/brand/logo-192.webp';

const BASE = import.meta.env.BASE_URL || '/';
/** PNG for the printed receipt; the app screens use LOGO_IMG (WebP, hashed file names: cached for a year) */
export const LOGO = { sm: `${BASE}logo-64.png` };
/** On-screen logo: the browser picks 96 or 192 px from the shown size (sharp on HD screens, 5–12 KB instead of 45–230 KB) */
export const LOGO_IMG = { src: logo192, srcSet: `${logo96} 96w, ${logo192} 192w` };
export const LOGO_ALT = 'Sri Ayyappa Bala Sai Nursery logo';
/** Full A4 letterhead (1131 × 1600 px, same shape as A4). A4 bills are printed on it. */
export const LETTERHEAD = `${BASE}letterhead.jpg`;

/** The nursery, as printed on its letterhead (login screen). */
export const BRAND = {
  name: 'Sri Ayyappa Bala Sai Nursery',
  short: 'SABSN',
  lines: ['Growers of hybrid flowers & fruit plants', 'Lawn work · natural plants · all supplies'],
  place: 'Madhurawada, Visakhapatnam · A.P. – 530 048',
  /** the email printed on the letterhead */
  email: 'sabsnnursery@gmail.com',
};
