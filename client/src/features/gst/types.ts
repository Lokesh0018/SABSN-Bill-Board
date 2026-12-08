/** GST answers from the server. Every amount here is in PAISE. */
export type ReturnStatus = 'filed' | 'due' | 'overdue' | 'open' | 'upcoming' | 'before';
export interface Filing { filed_on: string; arn?: string; amount_paid?: number }
export interface Tax { total: number; cgst: number; sgst: number; igst: number }

export interface Quarter {
  q: number; label: string; period: string; status: ReturnStatus; due: string;
  turnover: number; payable: Tax; interest: number; filing?: Filing | null;
}

export interface GstOverview {
  fy: string; fys: string[]; limit: number;
  settings: { gst_scheme: 'composition' | 'regular'; gstin: string; shop_name: string; comp_rate: number | string };
  quarters: Quarter[];
  annual: {
    status: ReturnStatus; due: string; turnover: number; tax: number; paid: number; late_fee: number; filing?: Filing | null;
    purchases: { cgst: number; sgst: number; igst: number; total?: number };
  };
  split?: {
    months: { month: string; bills: number; paid: number; gst: number; owner: number }[];
    total: { paid: number; gst: number; cgst: number; sgst: number; igst: number; owner: number; bills: number; gst_bills: number };
  };
}

export interface Cmp08 {
  fy: string; label: string; due: string; status: ReturnStatus; period: string; bills: number; turnover: number;
  settings: GstOverview['settings'];
  tax: { cgst: number; sgst: number }; rcm: { value: number; igst: number; cgst: number; sgst: number };
  payable: Tax; interest: number; paid: number; filing?: Filing | null;
}

export interface Invoice { gstin: string; supplier: string; no: string; date: string; value: number; rate: number; taxable: number; igst: number; cgst: number; sgst: number; pos: string }
export interface TaxRow { n: number; taxable: number; igst: number; cgst: number; sgst: number }

export interface Gstr4 {
  fy: string; due: string; status: ReturnStatus; t3a: number; turnover: number; bills: number;
  settings: GstOverview['settings'];
  t4: Record<'A' | 'B' | 'C' | 'D', TaxRow>; t4_invoices: Record<'A' | 'B' | 'C', Invoice[]>;
  t5: { outward: { value: number; cgst: number; sgst: number }; inward_rcm: { value: number; igst: number; cgst: number; sgst: number }; tax: { igst: number; cgst: number; sgst: number }; interest: number };
  t5_quarters: { q: number; label: string; turnover: number; rcm: number; payable: Tax; status: ReturnStatus }[];
  t6: { type: string; rate: number; value: number; igst: number; cgst: number; sgst: number }[];
  t8: { type: string; payable: number; paid: number; balance: number; interest: number; late_fee: number }[];
  t8_total: { payable: number; paid: number; balance: number; interest: number; late_fee: number };
  purchases: { total: number }; filing?: Filing | null;
}

export interface Purchase {
  id: number; date: string; inv_no: string; supplier: string; gstin: string; taxable: number; cgst: number; sgst: number; igst: number;
  total: number; rcm: boolean | number; note: string; photo?: boolean | string;
}
export interface PurchasesResponse { label: string; rows: Purchase[]; totals: { n: number; taxable: number; cgst: number; sgst: number; igst: number; total: number } }

export interface BusinessReport {
  fy: string; label: string; from: string; to: string; generated: string; limit: number;
  settings: GstOverview['settings'];
  sales: { total: number; bills: number; cancelled_bills: number; cancelled_total: number };
  purchases: { total: number; n: number; cgst: number; sgst: number; igst: number };
  gst: { total: number; paid: number; interest: number; reverse_charge: number };
  annual: { turnover: number; due: string; status: ReturnStatus; filing?: Filing | null };
  payments: { mode: string; bills: number; total: number }[];
  quarters: Quarter[];
  months: { m: string; bills: number; sales: number; purchases: number; gst_paid_to_suppliers: number }[];
  top: { name: string; qty: number; amount: number }[]; cats: { name: string; amount: number }[];
  hsn: { hsn: string; names: string[]; qty: number; amount: number }[];
  suppliers: { name: string; gstin: string; invoices: number; gst: number; total: number }[];
}

export const STATUS: Record<ReturnStatus, [string, 'ok' | 'warn' | 'danger' | 'info' | 'off']> = {
  filed: ['Filed', 'ok'], due: ['Due now', 'warn'], overdue: ['Overdue', 'danger'], open: ['Quarter running', 'info'], upcoming: ['Upcoming', 'off'], before: ['Before the app', 'off'],
};
