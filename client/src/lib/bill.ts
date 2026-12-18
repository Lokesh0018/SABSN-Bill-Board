import type { Bill, BillItem, PayMode } from '@/types/api';
import { dateForFile, fileSafe, fmtQty } from './format';

/** "2.5 kg", "3" (no unit = pieces) */
export const qtyLabel = (l: Pick<BillItem, 'qty' | 'unit'>) => fmtQty(l.qty) + (l.unit ? ` ${l.unit}` : '');

/** Pieces on a bill, like the server: whole quantities added up, a line sold by weight / length counts 1 */
export const piecesOf = (items: Pick<BillItem, 'qty'>[]) => items.reduce((t, l) => t + (Number.isInteger(Math.round(l.qty * 1000) / 1000) ? l.qty : 1), 0);

/**
 * Line amount in rupees, exactly like the server: price in paise × quantity in thousandths, rounded half up to a paisa.
 * (Plain rate × qty in floating point can land a paisa off: 333.33 × 0.75.)
 */
export const lineAmount = (rate: number, qty: number) =>
  Math.round((Math.round(rate * 100) * Math.round(qty * 1000)) / 1000) / 100;

/** The shop's Sl. No. is the bill number (old bills: their old number) */
export const billNo = (b: Pick<Bill, 'sl_no' | 'bill_no'> | null | undefined) =>
  (b && b.sl_no) || String(b && b.bill_no != null ? b.bill_no : '');

export const billFileName = (b: Bill) =>
  `Bill-${fileSafe(billNo(b))}-${fileSafe(b.customer?.name)}-${dateForFile(b.date)}`;

export const payLabel = (m: PayMode | string) => (m === 'Later' ? 'Pay later' : m);

export const isCustomBill = (b: Pick<Bill, 'kind'>) => b.kind === 'custom';

/** Custom bill on Pay later: prints Advance paid + BALANCE DUE instead of "Paid by" */
export const hasBalance = (b: Pick<Bill, 'kind' | 'paid_by'>) => isCustomBill(b) && b.paid_by === 'Later';

export const billPaidBy = (b: Bill) =>
  hasBalance(b) ? ((b.advance || 0) > 0 ? `Advance · ${b.advance_by}` : 'Pay later') : payLabel(b.paid_by);

/** 32 random hex chars: makes saving a bill safe to retry (the server never saves the same ref twice) */
export const newRef = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

/** "Phone app · RMX3771 · Android 15" → "RMX3771" */
export const shortDevice = (n: string) =>
  String(n).replace(/^Phone app\s*·\s*/, '').replace(/\s*·\s*Android.*$/, '').replace(/^Device\s*·\s*/, '');
