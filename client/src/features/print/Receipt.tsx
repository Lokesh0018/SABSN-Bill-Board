import '@/styles/documents.css';   // bill / receipt styles ship with the print code (not in the first CSS file)
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import type { Bill, Settings } from '@/types/api';
import { billTitle, gstRows, gstScheme, isTaxBill } from '@/lib/gst';
import { billNo, hasBalance, payLabel, piecesOf, qtyLabel } from '@/lib/bill';
import { dmy, pct, prettyPhone, rs2 } from '@/lib/format';
import { amountInWords } from '@/lib/words';
import { LOGO, LOGO_ALT } from '@/lib/logo';
import { GUARANTEE, WHATSAPP } from '@/lib/billExtras';
import { settingsForBill } from '@/features/gst/queries';

/**
 * 3-inch (80 mm) receipt for the browser print window. Thermal paper prints black only, so the design uses
 * black text, rules and solid black bars (no greys): shop header → bill details → numbered products →
 * boxed total → payment → guarantee + WhatsApp QR → thank-you.
 */
export function Receipt({ bill: b, settings: shop }: { bill: Bill; settings: Settings }) {
  const s = settingsForBill(b, shop);   // this bill's own GST number
  const tax = isTaxBill(b);
  const scheme = gstScheme(s);
  const pieces = piecesOf(b.items);
  const phones = [s.phone1, s.phone2].filter(Boolean).join(' · ');
  const qr = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(`https://wa.me/${WHATSAPP.number}`);
    q.make();
    return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
  }, []);

  return (
    <div className="rcpt">
      {/* shop */}
      <div className="c">
        {s.bill_header ? <div className="sm b">{s.bill_header}</div> : null}
        <img className="logo" src={LOGO.sm} alt={LOGO_ALT} />
        <h4>{s.shop_name}</h4>
        {s.tagline ? <div className="sm">{s.tagline}</div> : null}
        <div className="sm">{s.address}</div>
        {phones ? <div className="sm">Cell: <b>{phones}</b></div> : null}
        {s.gstin ? <div className="sm">{scheme === 'composition' && !tax ? 'Composition GSTIN: ' : 'GSTIN: '}<b>{s.gstin}</b></div> : null}
      </div>

      <div className="doc"><span>{billTitle(b, s)}</span></div>
      {tax && b.gst ? <div className="c sm">{b.gst.mode === 'incl' ? `Prices include GST ${pct(b.gst.rate)}%` : `GST ${pct(b.gst.rate)}% added to prices`}</div>
        : scheme === 'composition' ? <div className="c sm">Composition taxable person, not eligible to collect tax on supplies</div> : null}

      {/* bill details */}
      <div className="meta">
        <span>Sl. No.</span><b className="big">{billNo(b)}</b>
        <span>Date</span><b>{dmy(b.date)} · {b.time}</b>
        <span>Customer</span><b>{b.customer.name}</b>
        {b.customer.phone ? <><span>Phone</span><b>{prettyPhone(b.customer.phone)}</b></> : null}
        {b.customer.gstin ? <><span>GSTIN</span><b>{b.customer.gstin}</b></> : null}
      </div>
      {b.status === 'cancelled' && <div className="cancel">CANCELLED{b.cancel_reason ? ` · ${b.cancel_reason}` : ''}</div>}

      {/* products */}
      <div className="th"><span>#  Item</span><span>Amount</span></div>
      <ol className="items">
        {b.items.map((l, i) => (
          <li key={i}>
            <div className="nm"><span className="n">{i + 1}.</span><span>{l.name}</span></div>
            <div className="rw sub">
              <span>{qtyLabel(l)} × {rs2(l.rate)}{l.hsn ? ` · HSN ${l.hsn}` : ''}</span>
              <b>{rs2(l.amount)}</b>
            </div>
          </li>
        ))}
      </ol>
      <div className="rw sm cnt"><span>{b.items.length} {b.items.length === 1 ? 'item' : 'items'} · {pieces} pcs</span></div>

      {/* totals */}
      {gstRows(b).length > 0 && (
        <div className="sums">
          {gstRows(b).map(([k, v]) => <div className="rw" key={k}><span>{k}</span><span>{v < 0 ? '−' : ''}{rs2(Math.abs(v))}</span></div>)}
        </div>
      )}
      <div className="total"><span>TOTAL</span><span>₹{rs2(b.total)}</span></div>
      <div className="words">{amountInWords(b.total)}</div>

      {/* payment */}
      <div className="pay">
        {hasBalance(b) ? (
          <>
            {(b.advance || 0) > 0 && <div className="rw"><span>Advance paid ({b.advance_by})</span><b>₹{rs2(b.advance)}</b></div>}
            <div className="rw due"><span>BALANCE DUE</span><span>₹{rs2(b.balance)}</span></div>
            <div className="sm c">Balance added to Pay later</div>
          </>
        ) : <div className="rw"><span>Paid by</span><b>{payLabel(b.paid_by)}</b></div>}
      </div>

      {/* guarantee + reorder */}
      <div className="gtee"><b>{GUARANTEE.title.toUpperCase()}</b><span>{GUARANTEE.text}</span></div>
      <div className="wa">
        <span className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <div><b>{WHATSAPP.title}</b><span>{WHATSAPP.text}</span><b className="num">{WHATSAPP.display}</b></div>
      </div>

      <div className="thanks">Thank you! Visit again.</div>
    </div>
  );
}
