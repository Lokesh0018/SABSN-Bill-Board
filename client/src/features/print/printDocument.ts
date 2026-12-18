import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

export type PrintKind = 'a4' | 'rc' | 'doc';

interface PrintOptions {
  kind: PrintKind;
  /** @page rule, e.g. "size:A4;margin:8mm". Receipts are measured to fit exactly. */
  page?: string;
  /** becomes the default file name for "Save as PDF" */
  title?: string;
}

/** Prints run one after another: each call is chained after the previous one (two taps never share #print-root). */
let queue: Promise<void> = Promise.resolve();

/** Wait (max 3 s) until every image in the document has loaded or failed. */
function imagesReady(host: HTMLElement) {
  const pending = Array.from(host.querySelectorAll('img')).filter(i => !i.complete);
  if (!pending.length) return Promise.resolve();
  return Promise.race([
    Promise.all(pending.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))),
    new Promise(r => setTimeout(r, 3000)),
  ]).then(() => undefined);
}

/**
 * Renders a document into #print-root, opens the browser print window and cleans up afterwards.
 * One print at a time: a second call waits for the first window to close.
 */
export function printElement(el: ReactElement, opts: PrintOptions): Promise<void> {
  const job = queue.then(() => printNow(el, opts));
  queue = job.catch(() => undefined);
  return job;
}

async function printNow(el: ReactElement, { kind, page, title }: PrintOptions): Promise<void> {
  const host = document.getElementById('print-root')!;
  // Render laid out (off-screen), not display:none: the A4 bill measures its rows to split pages and the receipt
  // measures its length. Hidden elements measure 0 px, which made the print differ from the on-screen preview.
  host.className = `${kind} measure`;
  const root = createRoot(host);
  flushSync(() => root.render(el));
  await new Promise(r => setTimeout(r, 30));   // the A4 pages are re-dealt right after mount (timer, not rAF: works in a background tab too)
  await imagesReady(host);   // the logo must be on paper, also on the very first print
  const run = new Promise<void>(resolve => {

    let pageRule = page || (kind === 'a4' ? 'size:A4;margin:8mm' : 'size:A4;margin:12mm');
    if (kind === 'rc') {
      // 80 mm wide and exactly as long as the receipt, so 3-inch printers don't shrink it (+6 mm spare)
      const mm = Math.ceil(host.scrollHeight / 3.78) + 14;
      pageRule = `size:80mm ${mm}mm;margin:4mm`;
    }
    host.classList.remove('measure');
    const style = document.createElement('style');
    style.textContent = `@page{${pageRule}}`;
    document.head.appendChild(style);
    const oldTitle = document.title;
    if (title) document.title = title;

    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('afterprint', done);
      window.removeEventListener('focus', later);
      clearTimeout(safety);
      root.unmount();
      host.className = '';
      style.remove();
      document.title = oldTitle;
      resolve();
    };
    // some phone browsers / WebViews never fire "afterprint": the app getting focus back (or 2 minutes) also ends it,
    // so one missed event can never block every later print
    const later = () => setTimeout(done, 1000);
    const safety = setTimeout(done, 120_000);
    window.addEventListener('afterprint', done);
    setTimeout(() => {
      window.print();
      window.addEventListener('focus', later);
    }, 60);
  });
  await run;
}
