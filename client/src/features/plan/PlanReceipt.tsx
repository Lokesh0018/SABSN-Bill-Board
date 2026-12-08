import type { License, PlanPayment } from '@/types/api';
import { longDate, rs2 } from '@/lib/format';
import { amountInWords } from '@/lib/words';
import { printElement } from '@/features/print/printDocument';

const METHOD: Record<string, string> = { razorpay: 'Online (Razorpay)', cash: 'Cash / direct', autopay: 'AutoPay (Razorpay)', free: 'Free month' };

/** Receipt / GST tax invoice from SHM Technologies for one plan payment. */
function PlanReceipt({ p, L, shopGstin }: { p: PlanPayment; L: License; shopGstin: string }) {
  const sl = L.seller || { name: 'SHM Technologies' };
  const sellerLine = [sl.address, L.support_phone && 'Ph ' + L.support_phone, sl.email].filter(Boolean).join(' · ');
  const gst = Number(p.gst) || 0;
  const taxable = Math.round((p.amount - gst) * 100) / 100;
  const rate = L.gst_rate || 18;
  const inter = /^\d{2}/.test(shopGstin) && /^\d{2}/.test(sl.gstin || '') && shopGstin.slice(0, 2) !== String(sl.gstin).slice(0, 2);
  const half = Math.round(gst * 50) / 100, other = Math.round((gst - half) * 100) / 100;
  return (
    <div className="prc">
      <div className="prh">
        <div><b>{sl.name}</b><span>Billing software · monthly plan</span>{sellerLine && <span>{sellerLine}</span>}{sl.gstin && <span>GSTIN <b>{sl.gstin}</b></span>}</div>
        <div className="r"><b>{gst ? 'TAX INVOICE' : 'PAYMENT RECEIPT'}</b><span>{p.receipt}</span></div>
      </div>
      <div className="prg">
        <div><small>Billed to</small><b>{L.shop}</b>{shopGstin && <small>GSTIN {shopGstin}</small>}</div>
        <div><small>Date</small><b>{longDate(p.paid_at.slice(0, 10))}</b></div>
        <div><small>Paid by</small><b>{METHOD[p.method] || p.method}</b></div>
        <div><small>Reference</small><b>{p.ref || '—'}</b></div>
      </div>
      <table>
        <thead><tr><th>Description</th><th>Period</th><th className="r">Amount</th></tr></thead>
        <tbody><tr><td>Billing software · {p.plan} plan (1 month)</td><td>{longDate(p.from)} to {longDate(p.to)}</td><td className="r">₹{rs2(gst ? taxable : p.amount)}</td></tr></tbody>
        <tfoot>
          {gst ? (
            <>
              <tr><td colSpan={2}>Taxable value</td><td className="r">₹{rs2(taxable)}</td></tr>
              {inter ? <tr><td colSpan={2}>IGST {rate}%</td><td className="r">₹{rs2(gst)}</td></tr>
                : <><tr><td colSpan={2}>CGST {rate / 2}%</td><td className="r">₹{rs2(half)}</td></tr><tr><td colSpan={2}>SGST {rate / 2}%</td><td className="r">₹{rs2(other)}</td></tr></>}
            </>
          ) : null}
          <tr><td colSpan={2}>Total paid</td><td className="r">₹{rs2(p.amount)}</td></tr>
        </tfoot>
      </table>
      <p className="prw">{amountInWords(p.amount)}</p>
      <p className="prf">Computer-generated {gst ? 'tax invoice' : 'receipt'} · no signature needed · Thank you!</p>
    </div>
  );
}

export const printPlanReceipt = (p: PlanPayment, L: License, shopGstin: string) =>
  printElement(<PlanReceipt p={p} L={L} shopGstin={shopGstin} />, { kind: 'doc', page: 'size:A4;margin:14mm', title: `Receipt-${p.receipt}` });
