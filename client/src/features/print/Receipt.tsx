import type { Bill, Settings } from '@/types/api';
import { billTitle, gstRows, gstScheme, isTaxBill } from '@/lib/gst';
import { billNo, isCustomBill, payLabel } from '@/lib/bill';
import { dmy, pct, rs2 } from '@/lib/format';
import { amountInWords } from '@/lib/words';

/** 3-inch (80 mm) receipt for the browser print window. */
export function Receipt({ bill: b, settings: s }: { bill: Bill; settings: Settings }) {
  const tax = isTaxBill(b);
  const scheme = gstScheme(s);
  return (
    <div className="rcpt">
      <div className="c">
        {s.bill_header ? <div>{s.bill_header}</div> : null}
        <h4>{s.shop_name}</h4>
        <div className="sm">
          {s.address}<br />Cell: {[s.phone1, s.phone2].filter(Boolean).join(', ')}
          {s.gstin ? <><br />{scheme === 'composition' && !tax ? 'Composition GSTIN: ' : 'GSTIN: '}{s.gstin}</> : null}
        </div>
        <div className="doc">{billTitle(b, s)}</div>
        {tax && b.gst ? <div className="sm">{b.gst.mode === 'incl' ? `Prices include GST ${pct(b.gst.rate)}%` : `GST ${pct(b.gst.rate)}% added`}</div>
          : scheme === 'composition' ? <div className="sm">Composition taxable person, not eligible to collect tax on supplies</div> : null}
      </div>
      <div className="hr" />
      <div className="rw"><span>Sl. No: <b>{billNo(b)}</b></span><span>{dmy(b.date)} {b.time}</span></div>
      <div>M/s: <b>{b.customer.name}</b> {b.customer.phone || ''}</div>
      {b.status === 'cancelled' && <div className="c" style={{ fontWeight: 800 }}>*** CANCELLED ***</div>}
      <div className="hr" />
      {b.items.map((l, i) => (
        <div className="rw" key={i}>
          <span>{l.name} × {l.qty}<br /><span className="sm">{l.hsn ? `HSN ${l.hsn} · ` : ''}@{rs2(l.rate)}</span></span>
          <span>{rs2(l.amount)}</span>
        </div>
      ))}
      <div className="hr" />
      {gstRows(b).map(([k, v]) => <div className="rw" key={k}><span>{k}</span><span>{v < 0 ? '−' : ''}{rs2(Math.abs(v))}</span></div>)}
      <div className="rw bg"><span>TOTAL</span><span>₹{rs2(b.total)}</span></div>
      {isCustomBill(b) ? (
        <>
          {(b.advance || 0) > 0 && <div className="rw"><span>Advance paid ({b.advance_by})</span><b>{rs2(b.advance)}</b></div>}
          <div className="rw bg"><span>BALANCE DUE</span><span>₹{rs2(b.balance)}</span></div>
        </>
      ) : <div className="rw"><span>Paid by</span><b>{payLabel(b.paid_by)}</b></div>}
      <div className="sm" style={{ marginTop: 4 }}>{amountInWords(b.total)}</div>
      <div className="hr" />
      <div className="c sm"><b>Thank you! Visit again.</b></div>
    </div>
  );
}
