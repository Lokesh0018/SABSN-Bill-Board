import { useLayoutEffect, useRef, useState } from 'react';
import type { Bill, Settings } from '@/types/api';
import { A4Bill } from '@/features/print/A4Bill';
import { Receipt } from '@/features/print/Receipt';

/**
 * On-screen preview. A4: the real pages (one under another) scaled down to the dialog width, re-fitted when the
 * bill is split into more pages. Receipt: the 3-inch roll at real size.
 */
export function BillPreview({ bill, settings, view }: { bill: Bill; settings: Settings; view: 'a4' | 'rc' }) {
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    if (view !== 'a4' || !box.current) return;
    const fit = () => {
      const w = box.current?.clientWidth || innerWidth - 40;
      const sc = Math.max(0.25, Math.min(1, (w - 32) / 794));
      setScale(sc);
      setHeight(page.current ? page.current.offsetHeight * sc : undefined);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    if (page.current) ro.observe(page.current);   // pages appear after the rows are measured
    return () => ro.disconnect();
  }, [view, bill]);

  return (
    <div ref={box} className="relative flex justify-center overflow-hidden rounded-2xl border border-line bg-[radial-gradient(circle_at_1px_1px,rgba(20,48,31,.07)_1px,transparent_0)] bg-[length:14px_14px] bg-soft px-4 py-5">
      {view === 'a4' ? (
        <div style={{ height }}>
          <div ref={page} style={{ transform: `scale(${scale})`, transformOrigin: 'top center' }}>
            <A4Bill bill={bill} settings={settings} />
          </div>
        </div>
      ) : (
        <div className="rounded-sm bg-white px-[4mm] py-[4mm] shadow-[0_6px_22px_rgba(20,48,31,.16)]"><Receipt bill={bill} settings={settings} /></div>
      )}
    </div>
  );
}
