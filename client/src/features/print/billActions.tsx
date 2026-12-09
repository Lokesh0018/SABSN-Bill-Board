import type { Bill, Settings } from '@/types/api';
import { billFileName, billNo } from '@/lib/bill';
import { rs } from '@/lib/format';
import { getPrinter, printReceiptDirect } from '@/lib/receiptPrinter';
import { toast } from '@/lib/notify';
import { printElement } from './printDocument';
import { A4Bill } from './A4Bill';
import { Receipt } from './Receipt';

export type BillView = 'a4' | 'rc';

export function printBill(bill: Bill, settings: Settings, kind: BillView) {
  return kind === 'a4'
    ? printElement(<A4Bill bill={bill} settings={settings} />, { kind: 'a4', page: 'size:A4;margin:0', title: billFileName(bill) })   // letterhead runs to the paper edge
    : printElement(<Receipt bill={bill} settings={settings} />, { kind: 'rc', title: billFileName(bill) });
}

/** Receipt: the connected receipt printer when there is one, otherwise the print window. */
export async function printReceipt(bill: Bill, settings: Settings) {
  const p = getPrinter();
  if (p) {
    try { await printReceiptDirect(bill, settings); toast.success(`Receipt sent to ${p.name}`); return; }
    catch (e) { toast.error('Receipt printer: ' + (e as Error).message); }
  }
  await printBill(bill, settings, 'rc');
}

/** After saving: print what Settings → Printers says (A4, receipt or both). */
export async function autoPrint(bill: Bill, settings: Settings) {
  const m = settings.print_mode || 'a4';
  if (m === 'a4' || m === 'both') await printBill(bill, settings, 'a4');
  if (m === 'rc' || m === 'both') await printReceipt(bill, settings);
}

export function shareOnWhatsApp(bill: Bill, settings: Settings) {
  const text = `Sl. No. ${billNo(bill)} from ${settings.shop_name} · ${rs(bill.total)} · Thank you!`;
  const phone = bill.customer.phone ? '91' + bill.customer.phone : '';
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
