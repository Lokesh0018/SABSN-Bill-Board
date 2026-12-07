import { useMemo, useState } from 'react';
import { Camera, Package, Plus, Upload } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, Empty, ErrorState, PageHeader, PageLoader, Pill, SearchInput } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { FeatureButton } from '@/features/plan/components/Locked';
import { activeProducts, useProducts } from './queries';
import { ProductFormDialog } from './ProductFormDialog';
import { ImportDialog, PhotosDialog } from './ImportDialogs';
import { ProductThumb } from './ProductThumb';

export function ProductsPage() {
  const q = useProducts();
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data?.products || []).filter(p => (showHidden || p.active) && (!s || `${p.name} ${p.details} ${p.barcode || ''} ${p.category}`.toLowerCase().includes(s)));
  }, [q.data, search, showHidden]);
  const total = activeProducts(q.data).length;

  return (
    <Page>
      <PageHeader title="Products" subtitle={`${total} products saved, used for every bill`}
        actions={<>
          <FeatureButton feature="import" label="Excel product import" icon={<Upload className="size-4" />} onClick={() => openDialog(<ImportDialog />)}>Import Excel</FeatureButton>
          <FeatureButton feature="import" label="Bulk photo upload" icon={<Camera className="size-4" />} onClick={() => openDialog(<PhotosDialog />)}>Upload photos</FeatureButton>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openDialog(<ProductFormDialog product={null} />)}>Add product</Button>
        </>} />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput className="min-w-[220px] flex-1" placeholder="Search product…" value={search} onChange={e => setSearch(e.target.value)} />
        <label className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold">
          <input type="checkbox" className="accent-brand-700" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} /> Show hidden
        </label>
      </div>
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <Card className="overflow-hidden">
          {list.length ? (
            <ul className="divide-y divide-line-soft">
              {list.slice(0, 1000).map(p => (
                <li key={p.id}>
                  <button onClick={() => openDialog(<ProductFormDialog product={p} />)} className={`flex w-full items-center gap-3.5 px-4 py-3 text-left hover:bg-soft ${p.active ? '' : 'opacity-55'}`}>
                    <ProductThumb photo={p.photo} name={p.name} className="size-11 rounded-xl text-[13px]" />
                    <div className="min-w-0 flex-1">
                      <b className="block truncate text-[14px]">{p.name}</b>
                      <span className="text-[12.5px] text-ink-3">{p.category}</span>
                    </div>
                    {!p.active && <Pill>Hidden</Pill>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={<Package className="size-6" />} title={q.data.products.length ? 'No product found' : 'No products yet'}>Tap "Add product" or "Import Excel".</Empty>
          )}
        </Card>
      )}
    </Page>
  );
}
