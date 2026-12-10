/** Shop logo (public/logo-*.png, made from docs/reference/brand/SABSN-logo-original.png) + the A4 letterhead (public/letterhead.jpg). */
const BASE = import.meta.env.BASE_URL || '/';
export const LOGO = { sm: `${BASE}logo-64.png`, md: `${BASE}logo-192.png`, lg: `${BASE}logo-512.png` };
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
  email: 'uppadakumaraswamy@gmail.com',
};
