import { useLayoutEffect, useRef, useState } from 'react';
import type { Bill, Settings } from '@/types/api';
import { A4Bill } from '@/features/print/A4Bill';
import { Receipt } from '@/features/print/Receipt';

/** On-screen preview: the A4 page is scaled down to fit the dialog width. */
export function BillPreview({ bill, settings, view }: { bill: Bill; settings: Settings; view: 'a4' | 'rc' }) {
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number>();

  useLayoutEffect(() => {
    if (view !== 'a4' || !box.current) return;
    const fit = () => {
      const w = box.current?.clientWidth || innerWidth - 40;
      const sc = Math.max(0.25, Math.min(1, (w - 24) / 794));
      setScale(sc);
      setHeight(page.current ? page.current.offsetHeight * sc : undefined);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [view, bill]);

  return (
    <div ref={box} className="flex justify-center overflow-hidden rounded-2xl bg-line-soft p-3">
      {view === 'a4' ? (
        <div style={{ height }}>
          <div ref={page} style={{ transform: `scale(${scale})`, transformOrigin: 'top center', boxShadow: '0 4px 18px rgba(30,23,21,.14)' }}>
            <A4Bill bill={bill} settings={settings} />
          </div>
        </div>
      ) : <div style={{ boxShadow: '0 4px 18px rgba(30,23,21,.14)' }}><Receipt bill={bill} settings={settings} /></div>}
    </div>
  );
}
