import type { Bill, Settings } from '@/types/api';
import { billFileName, billNo, hasBalance, payLabel, piecesOf, qtyLabel } from '@/lib/bill';
import { gstRows } from '@/lib/gst';
import { dmy, rs2 } from '@/lib/format';
import { waNumber } from '@/lib/phone';
import { GUARANTEE, WHATSAPP } from '@/lib/billExtras';
import { billGstin } from '@/features/gst/queries';
import { notifyError, toast } from '@/lib/notify';
import { apiGet } from '@/api/client';
import { useSession } from '@/stores/session';
import { printElement } from './printDocument';
import { A4Bill } from './A4Bill';
import { Receipt } from './Receipt';

export type BillView = 'a4' | 'rc';

const MAX_LINES = 30;   // longer bills list the first 30 products and "+n more"

/**
 * The bill as a WhatsApp message (WhatsApp formatting: *bold*, _italic_). Everything the receipt shows that matters
 * to the customer: shop, Sl. No., date, products, GST, total, how it was paid / balance, guarantee, our number.
 */
export function billWhatsAppText(b: Bill, s: Settings) {
  const L: string[] = [];
  L.push(`*${s.shop_name}*`);
  L.push(`Dear ${b.customer.name}, thank you for your purchase. Here is your bill:`);
  L.push('');
  L.push(`*Bill:* ${billNo(b)}`);
  L.push(`*Date:* ${dmy(b.date)}${b.time ? ` · ${b.time}` : ''}`);
  const gst = billGstin(b, s);
  if (gst) L.push(`*GSTIN:* ${gst}`);
  if (b.status === 'cancelled') L.push('*Status: CANCELLED*');
  L.push('');
  b.items.slice(0, MAX_LINES).forEach((l, i) => L.push(`${i + 1}. ${l.name}\n    ${qtyLabel(l)} × ₹${rs2(l.rate)} = *₹${rs2(l.amount)}*`));
  if (b.items.length > MAX_LINES) L.push(`… +${b.items.length - MAX_LINES} more products`);
  L.push('');
  L.push(`Items: ${b.items.length} · ${piecesOf(b.items)} pcs`);
  for (const [k, v] of gstRows(b)) L.push(`${k}: ₹${rs2(v)}`);
  L.push(`*TOTAL: ₹${rs2(b.total)}*`);
  if (hasBalance(b)) {
    if ((b.advance || 0) > 0) L.push(`Advance paid (${b.advance_by}): ₹${rs2(b.advance)}`);
    L.push(`*Balance due: ₹${rs2(b.balance)}*`);
  } else L.push(`Paid by: ${payLabel(b.paid_by)}`);
  L.push('');
  L.push(`_${GUARANTEE.title}: ${GUARANTEE.text}_`);
  L.push('');
  L.push(`To order again, message us here or call ${WHATSAPP.display}.`);
  L.push('Thank you! Visit again.');
  return L.join('\n');
}

/** WhatsApp button: opens the chat with the customer's number and the bill typed in, ready to send. */
export function shareBillOnWhatsApp(b: Bill, s: Settings) {
  const to = waNumber(b.customer.phone);
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(billWhatsAppText(b, s))}`, '_blank', 'noopener');
}

export function printBill(bill: Bill, settings: Settings, kind: BillView) {
  return kind === 'a4'
    ? printElement(<A4Bill bill={bill} settings={settings} />, { kind: 'a4', page: 'size:A4;margin:0', title: billFileName(bill) })   // letterhead runs to the paper edge
    : printElement(<Receipt bill={bill} settings={settings} />, { kind: 'rc', title: billFileName(bill) });
}

/** 3-inch receipt through the print window */
export async function printReceipt(bill: Bill, settings: Settings) {
  await printBill(bill, settings, 'rc');
}

/** Print a saved bill straight from a list (no need to open it first): the A4 bill, or the given kind. */
export async function printBillById(id: number, kind?: BillView) {
  try {
    const { bill } = await apiGet<{ bill: Bill }>('bills/get', { id });
    const settings = useSession.getState().settings;
    toast(`Printing Sl. No. ${billNo(bill)}…`);
    if (kind === 'rc') await printReceipt(bill, settings);
    else await printBill(bill, settings, 'a4');
  } catch (e) { notifyError(e); }
}
