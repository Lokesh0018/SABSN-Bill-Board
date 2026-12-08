import type { Bill, Settings } from '@/types/api';
import { billTitle, gstRows, gstScheme, isTaxBill } from '@/lib/gst';
import { billNo, billPaidBy, isCustomBill, payLabel } from '@/lib/bill';
import { dmy, pct, rs2 } from '@/lib/format';
import { amountInWords } from '@/lib/words';
import { LOGO, LOGO_ALT } from '@/lib/logo';

/** A4 bill (Bill / Bill of Supply / Tax Invoice). Markup + classes follow the approved bill design. */
export function A4Bill({ bill: b, settings: s }: { bill: Bill; settings: Settings }) {
  const terms = String(s.terms || '').split('\n').filter(t => t.trim());
  const scheme = gstScheme(s);
  const tax = isTaxBill(b);
  const showHsn = (b.items || []).some(l => String(l.hsn || '').trim());
  const custom = isCustomBill(b);
  return (
    <div className={`a4 ${b.status === 'cancelled' ? 'cancelled' : ''}`}>
      <div className="frame">
        <div className="strip">
          <div>{s.gstin ? <>{scheme === 'composition' && !tax ? 'Composition GSTIN' : 'GSTIN'}: <b>{s.gstin}</b></> : null}</div>
          <div className="c">{s.bill_header || ''}</div>
          <div className="r">Cell: <b>{[s.phone1, s.phone2].filter(Boolean).join(' · ')}</b></div>
        </div>
        <div className="head">
          <div className="omc" style={{ border: 0, overflow: 'hidden' }}><img src={LOGO.lg} alt={LOGO_ALT} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>
          <div className="shopn">
            <div className="doc">{billTitle(b, s)}</div>
            <h1>{s.shop_name}</h1>
            <div className="tg">{s.tagline}</div>
            <div className="ad">{s.address}</div>
          </div>
          <div />
        </div>
        {tax && b.gst ? (
          <div className="comp">
            {b.gst.mode === 'incl' ? `Prices include GST ${pct(b.gst.rate)}%` : `GST ${pct(b.gst.rate)}% added to the prices below`}
            {b.gst.igst ? ' · Inter-state supply (IGST)' : ''}
          </div>
        ) : scheme === 'composition' ? <div className="comp">Composition taxable person, not eligible to collect tax on supplies</div> : null}
        <div className="meta">
          <div className="to">
            <div className="lbl">Recipient details</div>
            <div className="nm">M/s {b.customer.name}</div>
            <div className="ln">Ph: {b.customer.phone || '—'}</div>
            <div className="ln">GSTIN: {b.customer.gstin || '—'}</div>
          </div>
          <div>
            <div className="kv">
              <span>Sl. No.</span><span className="no2">{billNo(b)}</span>
              <span>Date</span><b>{dmy(b.date)}</b>
              <span>Paid by</span><b>{billPaidBy(b)}</b>
            </div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th className="c" style={{ width: 44 }}>Sl.</th><th>Particulars</th>{showHsn && <th className="c">HSN</th>}
              <th className="c">Qty</th><th className="r">Rate (₹)</th><th className="r">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            {b.items.map((l, i) => (
              <tr key={i}>
                <td className="c">{i + 1}</td>
                <td><b>{l.name}</b>{l.details ? <small>{l.details}</small> : null}</td>
                {showHsn && <td className="c">{l.hsn}</td>}
                <td className="c">{l.qty}</td><td className="r">{rs2(l.rate)}</td><td className="r">{rs2(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {b.items.length <= 12 && <div className="fill" />}
        <div className="endblk">
          <div className="bot">
            <div className="wd"><div className="lbl">Invoice value in rupees</div><p>{amountInWords(b.total)}</p></div>
            <div className="tt">
              <div><span>Items</span><span>{b.items_count} pcs</span></div>
              {gstRows(b).map(([k, v]) => <div key={k}><span>{k}</span><span>{v < 0 ? '−' : ''}₹{rs2(Math.abs(v))}</span></div>)}
              <div className="g"><span>TOTAL VALUE</span><span>₹{rs2(b.total)}</span></div>
              {custom ? (
                <>
                  {(b.advance || 0) > 0 && <div><span>Advance paid ({b.advance_by})</span><span>₹{rs2(b.advance)}</span></div>}
                  <div className="g bal"><span>BALANCE DUE</span><span>₹{rs2(b.balance)}</span></div>
                </>
              ) : <div><span>Paid by</span><span>{payLabel(b.paid_by)}</span></div>}
            </div>
          </div>
          <div className="ft">
            <div>
              <div className="lbl">Terms &amp; conditions</div>
              <ol>{terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
              {s.jurisdiction ? <b>All disputes subject to {s.jurisdiction} jurisdiction.</b> : null}
            </div>
            <div className="sg"><div>Received the above in good order and condition</div><div className="l">Customer signature</div></div>
            <div className="sg"><div style={{ fontWeight: 700, color: '#1E3A8A' }}>For {s.shop_name}</div><div className="l">Authorised signatory</div></div>
          </div>
          <div className="ty">Thank you for shopping with us! · Computer-generated bill</div>
        </div>
      </div>
    </div>
  );
}
