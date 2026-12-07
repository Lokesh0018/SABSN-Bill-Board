import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { apiUpload, apiUrl } from '@/api/client';
import { Button, FormError, Modal, Notice } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { errorText } from '@/lib/notify';
import { reloadProducts } from './queries';

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-line p-3.5">
      <b className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-[12px] text-brand-700">{n}</b>
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed">{children}</div>
    </div>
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
    <Modal title="Import products from Excel" onClose={() => closeDialog()} footer={<Button onClick={() => closeDialog()}>Close</Button>}>
      <Step n={1}>Download the template and fill one product per row (Name, Category, Photo name). No price: you type it on every bill.
        <a className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-semibold hover:bg-soft" href={apiUrl('products/template')}>
          <Download className="size-3.5" />Download template
        </a>
      </Step>
      <Step n={2}>Upload the filled sheet (.xlsx or .csv)
        <input type="file" accept=".xlsx,.csv" className="mt-2 block w-full text-[13px] file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:font-semibold file:text-brand-700"
          onChange={e => upload(e.target.files?.[0])} />
      </Step>
      <Step n={3}>Then use <b>Upload photos</b>: select all photos at once, they match by "Photo name".</Step>
      {state.busy && <p className="text-[13px] text-ink-3">Uploading…</p>}
      {state.ok && <Notice tone="ok"><b>✓ {state.ok}</b></Notice>}
      {!!state.errors?.length && <div className="max-h-40 overflow-y-auto rounded-xl bg-danger-soft p-3 text-[12.5px] text-danger">{state.errors.map((e, i) => <div key={i}>{e}</div>)}</div>}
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
    <Modal title="Upload photos" onClose={() => closeDialog()} footer={<Button onClick={() => closeDialog()}>Close</Button>}>
      <p className="text-[13.5px] text-ink-2">Select many photos at once (up to 60). Each photo goes to the product whose <b>Photo name</b> matches the file name.</p>
      <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={e => upload(e.target.files)}
        className="block w-full text-[13px] file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:font-semibold file:text-brand-700" />
      {state.busy && <p className="text-[13px] text-ink-3">Uploading…</p>}
      {state.ok && <Notice tone="ok"><b>✓ {state.ok}</b></Notice>}
      {!!state.unmatched?.length && <p className="rounded-xl bg-danger-soft p-3 text-[12.5px] text-danger">Not matched: {state.unmatched.join(', ')}</p>}
      <FormError>{state.err}</FormError>
    </Modal>
  );
}
