import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, ImagePlus } from 'lucide-react';
import { apiUpload, apiUrl } from '@/api/client';
import { Button, FormError, Modal, Notice, Spinner } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { errorText } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { reloadProducts } from './queries';

function Step({ n, title, children }: { n: number; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <b aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-700 text-[12.5px] text-white">{n}</b>
      <div className="min-w-0 flex-1 pt-0.5">
        <b className="block text-[13.5px]">{title}</b>
        {children && <div className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{children}</div>}
      </div>
    </li>
  );
}

/** Big tappable "choose file" area with the real file input hidden inside (keyboard focus still works) */
function FilePick({ icon, title, hint, busy, children }: { icon: ReactNode; title: ReactNode; hint: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <label className={cn(
      'flex min-h-[72px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-brand-700/25 bg-brand-50/50 px-4 py-3 transition-colors duration-150',
      'hover:border-brand-700/50 hover:bg-brand-50 focus-within:border-brand-700/60 focus-within:ring-2 focus-within:ring-brand-500',
      busy && 'pointer-events-none opacity-70',
    )}>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-brand-700 ring-1 ring-line [&>svg]:size-5">{busy ? <Spinner className="text-brand-700" /> : icon}</span>
      <span className="min-w-0 flex-1">
        <b className="block text-[13.5px] text-brand-800">{busy ? 'Uploading…' : title}</b>
        <span className="block text-[12px] text-ink-3">{hint}</span>
      </span>
      {children}
    </label>
  );
}

export function ImportDialog() {
  const [state, setState] = useState<{ busy?: boolean; ok?: string; errors?: string[]; err?: string }>({});
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setState({ busy: true });
    const fd = new FormData();
    fd.append('file', f);
    try {
      const d = await apiUpload<{ added: number; updated: number; errors: string[] }>('products/import', fd);
      setState({ ok: `${d.added} added, ${d.updated} updated`, errors: d.errors });
      reloadProducts();
    } catch (e) { setState({ err: errorText(e) }); }
  };
  return (
    <Modal title="Import products from Excel" subtitle="Add or update many products at once"
      onClose={() => closeDialog()} footer={<Button className="ml-auto" onClick={() => closeDialog()}>Close</Button>}>
      <ol className="space-y-3.5">
        <Step n={1} title="Download the template">
          Fill one product per row: Name, Category, Photo name. No price: you type it on every bill.
          <a href={apiUrl('products/template')}
            className="mt-2 flex h-10 w-fit items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition-colors hover:bg-soft">
            <Download className="size-4" aria-hidden />Download template
          </a>
        </Step>
        <Step n={2} title="Upload the filled sheet" />
      </ol>
      <FilePick icon={<FileSpreadsheet />} title="Choose the Excel file" hint=".xlsx or .csv" busy={state.busy}>
        <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} />
      </FilePick>
      <ol className="space-y-3.5" start={3}>
        <Step n={3} title='Then add the photos'>Use <b>Upload photos</b> and select all photos at once. They match by "Photo name".</Step>
      </ol>
      {state.ok && <Notice tone="ok" icon={<CheckCircle2 className="size-4" />}><b>{state.ok}</b></Notice>}
      {!!state.errors?.length && <Problems title={`${state.errors.length} row${state.errors.length === 1 ? '' : 's'} skipped`} lines={state.errors} />}
      <FormError>{state.err}</FormError>
    </Modal>
  );
}

export function PhotosDialog() {
  const [state, setState] = useState<{ busy?: boolean; ok?: string; unmatched?: string[]; err?: string }>({});
  const upload = async (list: FileList | null) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    if (files.length > 60) { setState({ err: 'Choose up to 60 photos at a time.' }); return; }
    setState({ busy: true });
    const fd = new FormData();
    files.forEach(f => fd.append('files[]', f));
    try {
      const d = await apiUpload<{ matched: number; total: number; unmatched: string[] }>('products/photos', fd);
      setState({ ok: `${d.matched} of ${d.total} photos matched`, unmatched: d.unmatched });
      reloadProducts();
    } catch (e) { setState({ err: errorText(e) }); }
  };
  return (
    <Modal title="Upload photos" subtitle="Many product photos in one go"
      onClose={() => closeDialog()} footer={<Button className="ml-auto" onClick={() => closeDialog()}>Close</Button>}>
      <p className="text-[13px] leading-relaxed text-ink-2">
        Each photo goes to the product whose <b>Photo name</b> matches the file name. For one product, open it and tap <b>Add photo</b> instead.
      </p>
      <FilePick icon={<ImagePlus />} title="Choose photos" hint="Up to 60 at a time · JPG, PNG or WebP" busy={state.busy}>
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => { upload(e.target.files); e.target.value = ''; }} />
      </FilePick>
      {state.ok && <Notice tone="ok" icon={<CheckCircle2 className="size-4" />}><b>{state.ok}</b></Notice>}
      {!!state.unmatched?.length && <Problems title={`${state.unmatched.length} not matched`} lines={state.unmatched} hint="Check the Photo name of these products." />}
      <FormError>{state.err}</FormError>
    </Modal>
  );
}

function Problems({ title, lines, hint }: { title: string; lines: string[]; hint?: string }) {
  return (
    <div className="rounded-xl border border-danger/15 bg-danger-soft px-3.5 py-2.5 text-[12.5px] text-danger">
      <b className="flex items-center gap-1.5"><AlertTriangle className="size-4" aria-hidden />{title}</b>
      {hint && <p className="mt-0.5">{hint}</p>}
      <ul className="scroll-thin mt-1.5 max-h-40 space-y-0.5 overflow-y-auto">{lines.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
    </div>
  );
}
