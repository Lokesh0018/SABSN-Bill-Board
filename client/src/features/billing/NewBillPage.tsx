import { useEffect, useState } from 'react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { ErrorState, PageLoader } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSession, useSettings } from '@/stores/session';
import { notifyError } from '@/lib/notify';
import { plural, rs } from '@/lib/format';
import { gstCalc } from '@/lib/gst';
import { cn } from '@/lib/cn';
import type { Bill } from '@/types/api';
import { activeProducts, useProducts } from '@/features/products/queries';
import { BillViewDialog } from '@/features/bills/BillViewDialog';
import { autoPrint } from '@/features/print/billActions';
import { useCart } from './cartStore';
import { ProductBrowser } from './components/ProductBrowser';
import { BillPanel, billMissing, useCartLines } from './components/BillPanel';
import { CustomBillDialog } from './components/CustomBillDialog';
import { OfflineDialog } from './components/OfflineDialog';

export function NewBillPage() {
  const q = useProducts();
  const products = activeProducts(q.data);
  const lines = useCartLines(products);
  const keepOnly = useCart(s => s.keepOnly);
  const settings = useSettings();
  const [saving, setSaving] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);   // phones: the bill opens as a full screen

  // products hidden / deleted elsewhere drop out of the bill
  useEffect(() => { if (q.data) keepOnly(new Set(products.map(p => p.id))); }, [q.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const c = useCart.getState();
    if (!lines.length || saving || billMissing(lines, c)) return;
    setSaving(true);
    try {
      const ref = c.refFor(JSON.stringify([c.name, c.slNo, c.phone, c.gstin, c.mode, c.lines]));
      const d = await apiPost<{ bill: Bill }>('bills', {
        ref, name: c.name, sl_no: c.slNo.trim(), phone: c.phone, gstin: c.gstin, paid_by: c.mode,
        items: c.lines.map(l => ({ id: l.id, qty: l.qty, rate: l.rate })),
      });
      c.clear();
      setPanelOpen(false);
      const s = useSession.getState();
      s.setSettings({ next_bill_no: Number(d.bill.bill_no) + 1 });
      queryClient.invalidateQueries({ queryKey: ['bills'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      openDialog(<BillViewDialog bill={d.bill} fresh />);
      autoPrint(d.bill, s.settings);
    } catch (e) {
      if (!navigator.onLine || (e as { code?: string }).code === 'offline') openDialog(<OfflineDialog onRetry={save} />);
      else notifyError(e);
    } finally { setSaving(false); }
  };

  const openCustom = () => openDialog(<CustomBillDialog />);
  if (q.isPending) return <PageLoader label="Loading products…" />;
  if (q.isError) return <div className="p-6"><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></div>;

  const total = gstCalc(settings, lines.map(l => l.price * l.qty)).total;
  const pcs = lines.reduce((a, l) => a + l.qty, 0);

  return (
    <div className="flex h-full min-h-0">
      <ProductBrowser products={products} onCustomBill={openCustom} />
      <aside className={cn('min-h-0 border-l border-line md:flex md:w-[380px] md:flex-col lg:w-[420px]',
        panelOpen ? 'fixed inset-0 z-40 flex flex-col md:static' : 'hidden')}>
        <BillPanel lines={lines} saving={saving} onSave={save} onClose={() => setPanelOpen(false)} onCustomBill={openCustom} />
      </aside>
      {/* phone: total + "View bill" above the tabs */}
      {!panelOpen && (
        <div className="fixed inset-x-3 bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 flex items-center gap-3 rounded-2xl bg-brand-800 py-2.5 pl-4 pr-2.5 text-white shadow-pop md:hidden">
          <div className="min-w-0 flex-1"><b className="tnum block text-[18px] leading-tight">{rs(total)}</b><span className="text-[12px] text-white/70">{pcs ? plural(pcs, 'piece') : 'No items yet'}</span></div>
          <button onClick={() => setPanelOpen(true)} className="h-10 rounded-xl bg-leaf-500 px-4 text-[13.5px] font-bold text-brand-900">View bill</button>
        </div>
      )}
    </div>
  );
}
