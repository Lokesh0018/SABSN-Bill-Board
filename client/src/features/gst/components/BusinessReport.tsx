import { useState } from 'react';
import { FileText, Info } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Chips, FormError, Modal, Notice, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { dmy, monthName, paise0, today } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { printElement } from '@/features/print/printDocument';
import type { BusinessReport as Report } from '../types';
import { PERIODS, statusText } from './FormParts';

const R0 = paise0;

function Head({ d, title }: { d: Report; title: string }) {
  return (
    <div className="rph"><div><b>{d.settings.shop_name}</b><span>GSTIN {d.settings.gstin || '—'} · Composition scheme</span></div><div className="rpr"><b>{title}</b><span>{d.label} · {dmy(d.from)} to {dmy(d.to)}</span></div></div>
  );
}

function Foot({ d, p }: { d: Report; p: number }) {
  return <div className="rpf">Prepared by SABSN Billing on {d.generated} from your own bills and purchase entries · Page {p} of 4 · Please check with your CA before filing.</div>;
}

/** 4-page "Business & GST report" in simple words, for the owner and the CA. */
function BusinessReportDoc({ d }: { d: Report }) {
  const st = d.settings, s = d.sales, pu = d.purchases, g = d.gst;
  const nowYm = today().slice(0, 7);
  const months = d.months.filter(m => m.m <= nowYm);   // no empty future months
  const gstSup = pu.cgst + pu.sgst + pu.igst;
  const profit = s.total - pu.total - g.total, loss = profit < 0;
  const toPay = Math.max(0, g.total - g.paid);
  const limPct = Math.min(100, (d.annual.turnover * 100) / d.limit);
  const cash = d.payments.find(p => p.mode === 'Cash') || { bills: 0, total: 0 };
  const upi = d.payments.find(p => p.mode === 'UPI') || { bills: 0, total: 0 };
  const mx = Math.max(1, ...months.map(m => Math.max(m.sales, m.purchases)));
  const W = 700, H = 210, L = 56, B = 28, T = 10, n = months.length, bw = (W - L - 10) / Math.max(1, n);
  const salesMinusPurchases = s.total - pu.total;

  return (
    <div className="rpdoc">
      <section className="rpg">
        <Head d={d} title="Business & GST report" />
        <h1 className="rpt">Your business in {d.label}</h1>
        <div className="rpk">
          <div><small>Sales</small><b>{R0(s.total)}</b><span>{s.bills} bills</span></div>
          <div><small>Purchases</small><b>{R0(pu.total)}</b><span>{pu.n} supplier bills</span></div>
          <div><small>GST for this period</small><b>{R0(g.total)}</b><span>{toPay ? 'Still to pay ' + R0(toPay) : 'Fully paid'}</span></div>
          <div className={loss ? 'neg' : 'pos'}><small>{loss ? 'Loss on paper' : 'Rough profit'}</small><b>{loss ? '−' : ''}{R0(Math.abs(profit))}</b><span>Sales − purchases − GST</span></div>
        </div>
        <h2>In simple words</h2>
        <ul className="rpl">
          <li>You made <b>{s.bills} bills</b> and sold goods worth <b>{R0(s.total)}</b>.{s.cancelled_bills ? ` ${s.cancelled_bills} bill${s.cancelled_bills > 1 ? 's were' : ' was'} cancelled (${R0(s.cancelled_total)}); cancelled bills are not counted anywhere.` : ''}</li>
          <li>Customers paid <b>{R0(cash.total)}</b> in cash ({cash.bills} bills) and <b>{R0(upi.total)}</b> by UPI ({upi.bills} bills).</li>
          <li>You bought goods and services worth <b>{R0(pu.total)}</b> from suppliers. This includes <b>{R0(gstSup)}</b> GST that you paid to them. A composition shop cannot take this GST back, so it is part of your cost.</li>
          <li>Your GST for this period is <b>{R0(g.total)}</b>: {st.comp_rate}% of your sales{g.reverse_charge ? `, plus ${R0(g.reverse_charge)} reverse-charge tax on some purchases` : ''}. You pay this from your own money. You did not collect it from customers, so your bills show no GST.</li>
          <li>{g.paid ? <>You already paid <b>{R0(g.paid)}</b> (returns marked as filed). </> : null}{toPay ? <>Still to pay: <b>{R0(toPay)}</b>.</> : 'Nothing more to pay for this period.'}{g.interest ? <> Interest for paying late is about <b>{R0(g.interest)}</b>.</> : null}</li>
          <li>{loss ? <><b>Loss on paper: −{R0(-profit)}.</b> This often happens when you buy stock that is not sold yet. It is not always a real loss.</> : <><b>Rough profit: {R0(profit)}.</b></>} This simple figure does not count stock still in the shop, rent, salaries or electricity bills.</li>
          <li>Composition limit: you used <b>{R0(d.annual.turnover)}</b> of ₹1.5 crore this year ({limPct.toFixed(limPct < 10 ? 1 : 0)}%). {limPct >= 80 ? 'This is getting close. Talk to your CA.' : 'You are well inside the limit.'}</li>
        </ul>
        <h2>Your GST returns</h2>
        <table className="rtb">
          <thead><tr><th>Return</th><th>Period</th><th className="r">Sales</th><th className="r">GST</th><th>Due date</th><th>Status</th></tr></thead>
          <tbody>
            {d.quarters.map(x => (
              <tr key={x.q}><td>CMP-08 Q{x.q}</td><td>{x.label}</td><td className="r">{R0(x.turnover)}</td><td className="r">{R0(x.payable.total)}</td><td>{dmy(x.due)}</td>
                <td>{x.filing ? <>Filed {dmy(x.filing.filed_on)}{x.filing.arn ? <><br /><small>ARN {x.filing.arn}</small></> : null}</> : statusText(x.status)}</td></tr>
            ))}
            <tr><td>GSTR-4</td><td>FY {d.fy}</td><td className="r">{R0(d.annual.turnover)}</td><td className="r">—</td><td>{dmy(d.annual.due)}</td>
              <td>{d.annual.filing ? 'Filed ' + dmy(d.annual.filing.filed_on) : statusText(d.annual.status, true)}</td></tr>
          </tbody>
        </table>
        <Foot d={d} p={1} />
      </section>

      <section className="rpg">
        <Head d={d} title="Month by month" />
        <h2>Sales and purchases every month</h2>
        <svg viewBox={`0 0 ${W} ${H}`} className="rpc">
          {[0, 0.5, 1].map(f => (
            <g key={f}>
              <line x1={L} x2={W - 6} y1={H - B - (H - B - T) * f} y2={H - B - (H - B - T) * f} stroke="#E7E1DA" />
              <text x={L - 6} y={H - B - (H - B - T) * f + 4} textAnchor="end" className="ax">{R0(mx * f)}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const x = L + i * bw, h1 = ((H - B - T) * m.sales) / mx, h2 = ((H - B - T) * m.purchases) / mx, w = Math.min(26, bw * 0.34);
            return (
              <g key={m.m}>
                <rect x={x + bw / 2 - w - 1} y={H - B - h1} width={w} height={h1} rx={3} fill="#88BB55" />
                <rect x={x + bw / 2 + 1} y={H - B - h2} width={w} height={h2} rx={3} fill="#6A4734" />
                <text x={x + bw / 2} y={H - 9} textAnchor="middle" className="ax">{monthName(m.m).replace(' 20', " '")}</text>
              </g>
            );
          })}
        </svg>
        <div className="rlg"><i style={{ background: '#88BB55' }} />Sales <i style={{ background: '#6A4734' }} />Purchases</div>
        <table className="rtb">
          <thead><tr><th>Month</th><th className="r">Bills</th><th className="r">Sales</th><th className="r">Purchases</th><th className="r">GST paid to suppliers</th><th className="r">Sales − purchases</th></tr></thead>
          <tbody>
            {months.map(m => {
              const df = m.sales - m.purchases;
              return <tr key={m.m}><td>{monthName(m.m)}</td><td className="r">{m.bills}</td><td className="r">{R0(m.sales)}</td><td className="r">{R0(m.purchases)}</td><td className="r">{R0(m.gst_paid_to_suppliers)}</td><td className={`r ${df < 0 ? 'neg' : ''}`}>{df < 0 ? '−' : ''}{R0(Math.abs(df))}</td></tr>;
            })}
            <tr className="rtot"><td>Total</td><td className="r">{s.bills}</td><td className="r">{R0(s.total)}</td><td className="r">{R0(pu.total)}</td><td className="r">{R0(gstSup)}</td>
              <td className={`r ${salesMinusPurchases < 0 ? 'neg' : ''}`}>{salesMinusPurchases < 0 ? '−' : ''}{R0(Math.abs(salesMinusPurchases))}</td></tr>
          </tbody>
        </table>
        <p className="rpn">A month in red means you bought more than you sold that month, usually because you filled up stock.</p>
        <Foot d={d} p={2} />
      </section>

      <section className="rpg">
        <Head d={d} title="What sold and what you bought" />
        <div className="rp2">
          <div><h2>Top products</h2>
            <table className="rtb"><thead><tr><th>Product</th><th className="r">Pieces</th><th className="r">Sales</th></tr></thead>
              <tbody>{d.top.length ? d.top.map(t => <tr key={t.name}><td>{t.name}</td><td className="r">{t.qty}</td><td className="r">{R0(t.amount)}</td></tr>) : <tr><td colSpan={3}>No sales</td></tr>}</tbody></table></div>
          <div><h2>By category</h2>
            <table className="rtb"><thead><tr><th>Category</th><th className="r">Sales</th><th className="r">Share</th></tr></thead>
              <tbody>{d.cats.length ? d.cats.map(c => <tr key={c.name}><td>{c.name}</td><td className="r">{R0(c.amount)}</td><td className="r">{s.total ? Math.round((c.amount * 100) / s.total) : 0}%</td></tr>) : <tr><td colSpan={3}>No sales</td></tr>}</tbody></table></div>
        </div>
        <h2>Sales by HSN code <small>(the product code GST uses)</small></h2>
        <table className="rtb"><thead><tr><th>HSN</th><th>Main products</th><th className="r">Pieces</th><th className="r">Sales</th></tr></thead>
          <tbody>{d.hsn.length ? d.hsn.map(h => <tr key={h.hsn}><td>{h.hsn}</td><td>{h.names.join(', ')}</td><td className="r">{h.qty}</td><td className="r">{R0(h.amount)}</td></tr>) : <tr><td colSpan={4}>No sales</td></tr>}</tbody></table>
        <h2>Your suppliers</h2>
        <table className="rtb"><thead><tr><th>Supplier</th><th>GSTIN</th><th className="r">Bills</th><th className="r">GST paid</th><th className="r">Total</th></tr></thead>
          <tbody>{d.suppliers.length ? d.suppliers.map(x => <tr key={x.name + x.gstin}><td>{x.name}</td><td>{x.gstin || 'Unregistered'}</td><td className="r">{x.invoices}</td><td className="r">{R0(x.gst)}</td><td className="r">{R0(x.total)}</td></tr>) : <tr><td colSpan={5}>No purchases entered</td></tr>}</tbody></table>
        <Foot d={d} p={3} />
      </section>

      <section className="rpg">
        <Head d={d} title="GST words explained" />
        <h2>What these words mean</h2>
        <dl className="rpd">
          <dt>GSTIN</dt><dd>Your 15-character GST number. {st.gstin || ''}</dd>
          <dt>Composition scheme</dt><dd>A simple GST scheme for small shops (sales up to ₹1.5 crore a year). You pay a small fixed % of your sales ({st.comp_rate}%) instead of charging GST on every bill.</dd>
          <dt>Bill of Supply</dt><dd>The bill a composition shop gives to customers. It shows no GST, because you are not allowed to collect GST.</dd>
          <dt>CMP-08</dt><dd>A short statement you file every 3 months to pay your composition tax. Due on the 18th after the quarter (18 July, 18 October, 18 January, 18 April).</dd>
          <dt>GSTR-4</dt><dd>The once-a-year return with your yearly sales, purchases and tax paid. Due 30 June after the year ends.</dd>
          <dt>Challan (PMT-06)</dt><dd>The payment slip you create on gst.gov.in to pay the tax through net banking or UPI.</dd>
          <dt>ARN</dt><dd>The acknowledgement number the GST portal gives after you file. Type it in the app with "Mark as filed".</dd>
          <dt>HSN code</dt><dd>A product code used by GST (for example 1006 rice, 8517 mobile phones, 9403 furniture).</dd>
          <dt>Reverse charge</dt><dd>A few purchases (like goods transport by a transport company) where you, the buyer, pay the GST instead of the seller.</dd>
          <dt>Interest and late fee</dt><dd>Paying CMP-08 late costs 18% a year interest on the tax. Filing GSTR-4 late costs ₹50 a day (up to ₹2,000, or ₹500 if there was no tax).</dd>
        </dl>
        <h2>Checklist to give your CA</h2>
        <ul className="rck">
          <li>CA pack Excel from this app (GST section → Send to CA)</li><li>This report (PDF)</li><li>Supplier purchase bills (photos are fine)</li>
          <li>Bank statement for the same period</li><li>Challan receipts (PMT-06) for tax you paid</li><li>ARN numbers of returns already filed (shown on page 1)</li>
        </ul>
        <p className="rpn">These numbers are prepared automatically from your bills and the purchases you entered. If a purchase bill is missing in the app, the purchases and profit figures will be off. Please check with your CA before filing.</p>
        <Foot d={d} p={4} />
      </section>
    </div>
  );
}

export function BusinessReportDialog({ fy, runningQuarter }: { fy: string; runningQuarter?: number }) {
  const [period, setPeriod] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiGet<Report>('gst/report', { fy, q: period });
      closeDialog();
      toast('Choose "Save as PDF" in the print window');
      await printElement(<BusinessReportDoc d={d} />, { kind: 'doc', page: 'size:A4;margin:11mm', title: `${d.settings.shop_name} - Business report - ${d.label}` });
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Business report (PDF)" subtitle="A simple report anyone can read: what you sold, what you bought, profit or loss, and your GST." onClose={() => closeDialog()}
      footer={<><Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" className="h-11 md:h-10" icon={<FileText className="size-4" />} loading={busy} onClick={go}>Create PDF</Button></>}>
      <div role="group" aria-labelledby="br-period"><span id="br-period" className="label">Period</span><Chips options={PERIODS} value={period} onChange={setPeriod} /></div>
      <Notice tone="info" icon={<Info className="size-4" />}>{runningQuarter ? `Tip: Q${runningQuarter} is the quarter running now. ` : ''}In the print window choose <b>Save as PDF</b>.</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}
