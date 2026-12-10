/** Shapes returned by the PHP API (server/api). Amounts in rupees unless the name says paise. */

export type Role = 'owner' | 'staff';
export type PayMode = 'Cash' | 'UPI' | 'Later';
export type GstMode = 'none' | 'add' | 'incl';
export type GstScheme = 'composition' | 'regular';

export interface User {
  id: number;
  name: string;
  role: Role;
}

export interface Settings {
  shop_name: string;
  tagline: string;
  bill_header: string;
  address: string;
  phone1: string;
  phone2: string;
  gstin: string;
  gst_scheme: GstScheme;
  terms: string;
  jurisdiction: string;
  next_bill_no: number | string;
  bill_gst_on: boolean | number;
  bill_gst_rate: number | string;
  bill_gst_mode: 'add' | 'incl';
  comp_rate?: number | string;
  [key: string]: unknown;
}

export interface AuthPayload {
  csrf: string;
  user?: User | null;
  settings?: Settings;
  /** true only on a fresh install (no owner login yet) */
  setup?: boolean;
}

export interface Product {
  id: number;
  name: string;
  details: string;
  category: string;
  price: number;
  hsn: string;
  barcode: string | null;
  photo: string | null;
  photo_name: string | null;
  active: boolean;
}

export interface BillGst {
  mode: GstMode;
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  round_off: number;
}

export interface BillItem {
  name: string;
  details?: string;
  hsn?: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface Bill {
  id: number;
  bill_no: number | string;
  sl_no?: string;
  date: string;
  time: string;
  customer: { name: string; phone: string; gstin: string };
  /** the shop GSTIN picked on this bill: '' = No GST, null/undefined = older bill (the Settings GSTIN) */
  gstin?: string | null;
  total: number;
  gst?: BillGst;
  items_count: number;
  paid_by: PayMode;
  kind?: 'normal' | 'custom';
  advance?: number;
  advance_by?: string;
  balance?: number;
  status: 'ok' | 'cancelled';
  cancel_reason?: string | null;
  device?: string;
  items: BillItem[];
}

export interface BillRow {
  id: number;
  bill_no: number;
  sl_no: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  total: number;
  pieces: number;
  paid_by: PayMode;
  kind: string;
  advance: number;
  status: 'ok' | 'cancelled';
  /** product lines ("Rose ×2"), separated by U+001F (names can contain commas) */
  items: string;
  device: string;
}

export interface BillsResponse {
  bills: BillRow[];
  summary: { bills: number; total: number | null; cash: number; upi: number; later?: number; cancelled?: number };
  customer?: { name: string; phone: string; bills: number; since: string; total: number } | null;
}

export interface CustomerHit {
  id: number;
  name: string;
  phone: string;
  gstin?: string;
  due: number;
}

export interface Badges {
  dues: number;
  gst: number;
  phones: number;
}

export interface Device {
  id: number;
  name: string;
  last_used: string;
  current: boolean;
}

export interface DuesResponse {
  total: number;
  shop?: string;
  customers: { id: number; name: string; phone: string; bills: number; since: string; due: number }[];
}

export interface DueCustomerResponse {
  customer: { id: number; name: string; phone: string; due: number };
  bills: { id: number; bill_no: number; sl_no?: string; date: string; total: number; advance: number; kind: string; status: string }[];
  payments: { at: string; method: string; note?: string; amount: number }[];
}

/** One of the shop's GST numbers (GST page) */
export interface GstNumber { id: number; gstin: string; name: string; /** GST % added on bills made with this number (0 = printed only) */ rate: number; bills: number }
