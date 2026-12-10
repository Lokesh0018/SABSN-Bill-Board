import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Bill, Settings } from '@/types/api';
import { billFileName } from '@/lib/bill';
import { A4Bill } from './A4Bill';
import { Receipt } from './Receipt';
import type { BillView } from './billActions';

/** Wait (max 3 s) until every image inside has loaded or failed. */
function imagesReady(host: HTMLElement) {
  const pending = Array.from(host.querySelectorAll('img')).filter(i => !i.complete);
  if (!pending.length) return Promise.resolve();
  return Promise.race([
    Promise.all(pending.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))),
    new Promise(r => setTimeout(r, 3000)),
  ]).then(() => undefined);
}

const PX_PER_MM = 96 / 25.4;

/**
 * Makes the bill as a real PDF file and downloads it ("Bill-12-Hari-Prasad-10-Dec-2026.pdf"): the same pages the
 * preview shows (A4 pages on the letterhead, or the 3-inch receipt), drawn as images at 2× for sharp print.
 * The PDF libraries load only when this runs.
 */
export async function makeBillPdf(bill: Bill, settings: Settings, view: BillView): Promise<{ blob: Blob; name: string }> {
  const [{ toCanvas, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);

  // draw the bill off-screen, laid out (so the A4 pages are measured and split exactly as in the preview)
  const host = document.createElement('div');
  host.className = 'pdf-root';
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;';
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(view === 'a4'
      ? <A4Bill bill={bill} settings={settings} />
      : <div style={{ padding: '4mm', background: '#fff', display: 'inline-block' }}><Receipt bill={bill} settings={settings} /></div>));
    await new Promise(r => setTimeout(r, 30));   // the A4 pages are re-dealt right after mount (timer, not rAF: works in a background tab too)
    await imagesReady(host);
    await document.fonts?.ready;

    // the app's fonts are embedded once and reused for every page (the slow part)
    const fontEmbedCSS = await getFontEmbedCSS(host);
    const shot = (el: HTMLElement) => toCanvas(el, { pixelRatio: 2, backgroundColor: '#ffffff', fontEmbedCSS });
    const name = `${billFileName(bill)}.pdf`;

    if (view === 'a4') {
      const pages = Array.from(host.querySelectorAll<HTMLElement>('.a4doc > .a4:not(.a4measure)'));
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      for (let i = 0; i < pages.length; i++) {
        const canvas = await shot(pages[i]);
        if (i > 0) pdf.addPage('a4', 'portrait');
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }
      return { blob: pdf.output('blob'), name };
    } else {
      const el = host.firstElementChild as HTMLElement;
      const canvas = await shot(el);
      const w = el.offsetWidth / PX_PER_MM;
      const h = el.offsetHeight / PX_PER_MM;
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [w, h], compress: true });
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, w, h, undefined, 'FAST');
      return { blob: pdf.output('blob'), name };
    }
  } finally {
    root.unmount();
    host.remove();
  }
}

/** Make the PDF and save it to the device (Downloads) */
export async function downloadBillPdf(bill: Bill, settings: Settings, view: BillView) {
  const { blob, name } = await makeBillPdf(bill, settings, view);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
