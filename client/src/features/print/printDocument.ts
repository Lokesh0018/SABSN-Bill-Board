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

let busy: Promise<void> | null = null;

/**
 * Renders a document into #print-root, opens the browser print window and cleans up afterwards.
 * One print at a time: a second call waits for the first window to close.
 */
export async function printElement(el: ReactElement, { kind, page, title }: PrintOptions): Promise<void> {
  if (busy) await busy;
  const run = new Promise<void>(resolve => {
    const host = document.getElementById('print-root')!;
    host.className = kind;
    const root = createRoot(host);
    flushSync(() => root.render(el));

    let pageRule = page || (kind === 'a4' ? 'size:A4;margin:8mm' : 'size:A4;margin:12mm');
    if (kind === 'rc') {
      // 80 mm wide and exactly as long as the receipt, so 3-inch printers don't shrink it (+6 mm spare)
      host.classList.add('measure');
      const mm = Math.ceil(host.scrollHeight / 3.78) + 14;
      host.classList.remove('measure');
      pageRule = `size:80mm ${mm}mm;margin:4mm`;
    }
    const style = document.createElement('style');
    style.textContent = `@page{${pageRule}}`;
    document.head.appendChild(style);
    const oldTitle = document.title;
    if (title) document.title = title;

    const done = () => {
      window.removeEventListener('afterprint', done);
      root.unmount();
      host.className = '';
      style.remove();
      document.title = oldTitle;
      resolve();
    };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 60);
  });
  busy = run;
  await run;
  busy = null;
}
