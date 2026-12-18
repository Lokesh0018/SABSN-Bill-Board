import '@/styles/documents.css';   // bill / receipt styles ship with the print code (not in the first CSS file)
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MessageCircle, ShieldCheck } from 'lucide-react';
import qrcode from 'qrcode-generator';
import type { Bill, BillItem, Settings } from '@/types/api';
import { billTitle, gstRows, gstScheme, isTaxBill } from '@/lib/gst';
import { billNo, billPaidBy, hasBalance, payLabel, qtyLabel } from '@/lib/bill';
import { dmy, pct, prettyPhone, rs2 } from '@/lib/format';
import { amountInWords } from '@/lib/words';
import { BRAND, LETTERHEAD } from '@/lib/logo';
import { settingsForBill } from '@/features/gst/queries';
import { GUARANTEE, WHATSAPP } from '@/lib/billExtras';

/**
 * A4 bill (Bill / Bill of Supply / Tax Invoice) on the nursery's letterhead (public/letterhead.jpg), split into real pages.
 *
 * Every page is 794 × 1123 px (A4 at 96 dpi). The letterhead's header takes the top 330 px and its green wave the
 * bottom 72 px, so each page has 721 px for the bill. The rows are MEASURED (names wrap, details add a line), then
 * dealt onto pages:
 *  - page 1: the customer block + at most 8 products;
 *  - later pages: a short "continued" strip + as many products as fit;
 *  - the totals / terms / signatures block sits whole on the LAST page only;
 *  - spare space under the products on every page holds the plant guarantee and the "order again on WhatsApp" QR:
 *    a large side-by-side row when there is plenty of room, a normal row, or single blocks (whole blocks only).
 * The same pages are shown on screen and sent to the printer, so nothing ever runs over the letterhead.
 */
const PAGE_H = 1123;
const TOP = 330;
const BOTTOM = 72;
const ROOM = PAGE_H - TOP - BOTTOM - 12;   // 12 px spare for font / rounding differences
const FIRST_PAGE_ITEMS = 8;
const FILL_PAD = 16;   // .fill padding (top + bottom)
const FILL_GAP = 8;    // .fill gap between blocks

type Block = 'duoLg' | 'duo' | 'guarantee' | 'contact';
interface Page { idx: number[]; blocks: Block[] }

export function A4Bill({ bill: b, settings: shop }: { bill: Bill; settings: Settings }) {
  const s = settingsForBill(b, shop);   // this bill's own GST number (picked on New Bill)
  const measure = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Page[] | null>(null);

  // measure once per bill, deal the rows onto pages, then fill the spare space
  useLayoutEffect(() => {
    const m = measure.current;
    if (!m) return;
    const h = (sel: string) => (m.querySelector<HTMLElement>(sel)?.offsetHeight ?? 0);
    const rows = Array.from(m.querySelectorAll<HTMLElement>('[data-row]')).map(r => r.offsetHeight);
    const cont = h('[data-m="cont"]');   // "Continued on page n" line under the rows of every page but the last
    const first = ROOM - cont - h('[data-m="head1"]') - h('[data-m="thead"]');
    const next = ROOM - cont - h('[data-m="headn"]') - h('[data-m="thead"]');
    const end = h('[data-m="end"]') - cont;
    const split = paginate(rows, first, next, end);
    const out: Page[] = split.map(idx => ({ idx, blocks: [] }));
    const left = split.map((idx, p) =>
      (p === 0 ? first : next) - idx.reduce((t, i) => t + rows[i], 0) - (p === split.length - 1 ? end : 0) - 10);
    const cost = (p: number, px: number) => px + (out[p].blocks.length ? FILL_GAP : FILL_PAD);

    // every page with spare room gets the guarantee + WhatsApp QR, so no page ends in blank paper:
    // the large row when there is plenty of room, else the normal row, else whichever single block fits
    const fits = (p: number, blk: Block) => left[p] >= cost(p, h(`[data-m="${blk}"]`));
    const put = (p: number, blk: Block) => { left[p] -= cost(p, h(`[data-m="${blk}"]`)); out[p].blocks.push(blk); };
    out.forEach((_, p) => {
      if (fits(p, 'duoLg')) put(p, 'duoLg');
      else if (fits(p, 'duo')) put(p, 'duo');
      else {
        if (fits(p, 'guarantee')) put(p, 'guarantee');
        if (fits(p, 'contact')) put(p, 'contact');
      }
    });
    setPages(out);
  }, [b, s]);

  const items = b.items || [];
  const out = pages ?? [{ idx: items.map((_, i) => i), blocks: [] }];
  const blockOf = (blk: Block) => blk === 'guarantee' ? <Guarantee />
    : blk === 'contact' ? <Contact />
    : blk === 'duoLg' ? <div className="duo lg"><Guarantee stacked /><Contact compact /></div>
    : <div className="duo"><Guarantee stacked /><Contact compact /></div>;
  return (
    <div className="a4doc">
      {/* hidden copy used only to measure heights */}
      {!pages && (
        <div ref={measure} className="a4 a4measure" aria-hidden>
          <div className="frame">
            <div data-m="head1"><Head1 b={b} s={s} pageNo={1} pageCount={9} /></div>
            <div data-m="headn"><HeadN b={b} s={s} pageNo={2} pageCount={9} brought={b.total} /></div>
            <ItemsTable b={b} idx={items.map((_, i) => i)} measureRows theadMark />
            <div data-m="end"><EndBlock b={b} s={s} /></div>
            <div data-m="cont"><ContLine pageNo={1} count={99} pageTotal={b.total} carried={b.total} /></div>
            <div className="fill">
              {(['duoLg', 'duo', 'guarantee', 'contact'] as Block[]).map(blk => <div key={blk} data-m={blk}>{blockOf(blk)}</div>)}
            </div>
          </div>
        </div>
      )}
      {out.map((pg, p) => {
        const last = p === out.length - 1;
        const amt = (list: number[]) => Math.round(list.reduce((t, i) => t + (items[i]?.amount || 0), 0) * 100) / 100;
        const before = amt(out.slice(0, p).flatMap(x => x.idx));   // products on the earlier pages
        const pageTotal = amt(pg.idx);
        return (
          <div key={p} className={`a4 lh ${b.status === 'cancelled' ? 'cancelled' : ''}`}>
            <img className="lhimg" src={LETTERHEAD} alt="" />
            <div className="lhdate">{dmy(b.date)}</div>
            {/* covers the GSTIN printed in the letterhead picture with this bill's own (blank for No GST) */}
            <div className="lhgst">{s.gstin ? `GSTIN : ${s.gstin}` : ''}</div>
            {s.address ? <div className="lhaddr"><div>Address: {s.address}</div><div>Email: {BRAND.email}</div></div> : null}
            <div className="lhbody">
              <div className="frame">
                {p === 0 ? <Head1 b={b} s={s} pageNo={1} pageCount={out.length} /> : <HeadN b={b} s={s} pageNo={p + 1} pageCount={out.length} brought={before} />}
                {pg.idx.length > 0 && <ItemsTable b={b} idx={pg.idx} />}
                <div className="grow">
                  {pg.blocks.length > 0 && (
                    <div className="fill">
                      {pg.blocks.map(blk => <div key={blk}>{blockOf(blk)}</div>)}
                    </div>
                  )}
                </div>
                {last ? <EndBlock b={b} s={s} /> : <ContLine pageNo={p + 1} count={pg.idx.length} pageTotal={pageTotal} carried={before + pageTotal} />}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Rows → pages. Page 1 has `first` px for rows (and holds at most 8 products), later pages `next` px; the last page
 * also needs `end` px for the totals block. If the totals don't fit under the last rows, the last row moves to a new
 * page with them, so a page never holds the totals alone (unless one row is taller than a page can share).
 */
function paginate(rows: number[], first: number, next: number, end: number): number[][] {
  const pages: number[][] = [[]];
  let room = first;
  rows.forEach((h, i) => {
    const cur = pages[pages.length - 1];
    const full = pages.length === 1 && cur.length >= FIRST_PAGE_ITEMS;
    if ((h > room || full) && cur.length) { pages.push([]); room = next; }
    pages[pages.length - 1].push(i);
    room -= h;
  });
  if (room >= end) return pages;
  // the last product goes over with the totals (a page with the totals alone only if a single row is too tall)
  const cur = pages[pages.length - 1];
  pages.push(cur.length > 1 && next - rows[cur[cur.length - 1]] >= end ? [cur.pop()!] : []);
  return pages;
}

/* ---------------- what fills the spare space ---------------- */

function Guarantee({ stacked }: { stacked?: boolean }) {
  return (
    <div className={`xb gtee${stacked ? ' st' : ''}`}>
      <span className="gteei"><ShieldCheck aria-hidden /></span>
      <div><b>{GUARANTEE.title}</b><p>{GUARANTEE.text}</p></div>
    </div>
  );
}

function Contact({ compact }: { compact?: boolean }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(`https://wa.me/${WHATSAPP.number}`);
    qr.make();
    return qr.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
  }, []);
  return (
    <div className={`xb wa${compact ? ' cp' : ''}`}>
      <span className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="wat">
        <b><MessageCircle aria-hidden />{WHATSAPP.title}</b>
        <p>{WHATSAPP.text}</p>
        <span className="wan">{WHATSAPP.display}</span>
      </div>
    </div>
  );
}

function Head1({ b, s, pageNo, pageCount }: { b: Bill; s: Settings; pageNo: number; pageCount: number }) {
  const scheme = gstScheme(s);
  const tax = isTaxBill(b);
  return (
    <>
      <TitleBar b={b} s={s} pageNo={pageNo} pageCount={pageCount} />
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
          <div className="ln">Ph: {b.customer.phone || '—'}{b.customer.gstin ? <> · GSTIN: {b.customer.gstin}</> : null}</div>
        </div>
        <div>
          <div className="kv">
            <span>Date</span><b>{dmy(b.date)}</b>
            <span>Paid by</span><b>{billPaidBy(b)}</b>
            {s.gstin ? <><span>GSTIN</span><b className="tnum">{s.gstin}</b></> : null}
          </div>
        </div>
      </div>
    </>
  );
}

/** Later pages: title bar + who the bill is for + the amount brought forward from the earlier pages */
function HeadN({ b, s, pageNo, pageCount, brought }: { b: Bill; s: Settings; pageNo: number; pageCount: number; brought: number }) {
  return (
    <>
      <TitleBar b={b} s={s} pageNo={pageNo} pageCount={pageCount} />
      <div className="contbar">
        <span className="who"><span className="lbl2">Continued for</span><b>M/s {b.customer.name}</b>{b.customer.phone ? <i>{prettyPhone(b.customer.phone)}</i> : null}</span>
        <span className="bf"><span className="lbl2">Brought forward</span><b>₹{rs2(brought)}</b></span>
      </div>
    </>
  );
}

/** Foot of every page but the last: this page's total and the running total carried to the next page */
function ContLine({ pageNo, count, pageTotal, carried }: { pageNo: number; count: number; pageTotal: number; carried: number }) {
  return (
    <div className="cont">
      <span>Page {pageNo} total <small>({count} {count === 1 ? 'item' : 'items'})</small> <b>₹{rs2(pageTotal)}</b></span>
      <span className="cf">Carried forward <b>₹{rs2(carried)}</b></span>
      <span className="nx">Continued on page {pageNo + 1} →</span>
    </div>
  );
}

function TitleBar({ b, s, pageNo, pageCount }: { b: Bill; s: Settings; pageNo: number; pageCount: number }) {
  return (
    <div className="ttl">
      <div className="doc">{billTitle(b, s)}</div>
      {pageCount > 1 && <div className="pg"><b>{pageNo}</b> / {pageCount}<span>pages</span></div>}
      <div className="kv1"><span>Sl. No.</span> <b className="no2">{billNo(b)}</b></div>
    </div>
  );
}

function ItemsTable({ b, idx, measureRows, theadMark }: { b: Bill; idx: number[]; measureRows?: boolean; theadMark?: boolean }) {
  const showHsn = (b.items || []).some(l => String(l.hsn || '').trim());
  return (
    <table>
      <thead data-m={theadMark ? 'thead' : undefined}>
        <tr>
          <th className="c" style={{ width: 44 }}>Sl.</th><th>Particulars</th>{showHsn && <th className="c">HSN</th>}
          <th className="c" style={{ width: 56 }}>Qty</th><th className="r" style={{ width: 96 }}>Rate (₹)</th><th className="r" style={{ width: 108 }}>Total (₹)</th>
        </tr>
      </thead>
      <tbody>
        {idx.map(i => <Row key={i} l={b.items[i]} n={i + 1} showHsn={showHsn} measure={measureRows} />)}
      </tbody>
    </table>
  );
}

function Row({ l, n, showHsn, measure }: { l: BillItem; n: number; showHsn: boolean; measure?: boolean }) {
  return (
    <tr data-row={measure || undefined}>
      <td className="c">{n}</td>
      <td><b>{l.name}</b>{l.details ? <small>{l.details}</small> : null}</td>
      {showHsn && <td className="c">{l.hsn}</td>}
      <td className="c">{qtyLabel(l)}</td><td className="r">{rs2(l.rate)}</td><td className="r">{rs2(l.amount)}</td>
    </tr>
  );
}

function EndBlock({ b, s }: { b: Bill; s: Settings }): ReactNode {
  const terms = String(s.terms || '').split('\n').filter(t => t.trim());
  const custom = hasBalance(b);
  return (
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
          {terms.length > 0 && <><div className="lbl">Terms &amp; conditions</div><ol>{terms.map((t, i) => <li key={i}>{t}</li>)}</ol></>}
          {s.jurisdiction ? <b>All disputes subject to {s.jurisdiction} jurisdiction.</b> : null}
        </div>
        <div className="sg"><div>Received the above in good order and condition</div><div className="l">Customer signature</div></div>
        <div className="sg"><div className="for">For {s.shop_name}</div><div className="l">Authorised signatory</div></div>
      </div>
      <div className="ty">Thank you for choosing us! · Computer-generated bill</div>
    </div>
  );
}
