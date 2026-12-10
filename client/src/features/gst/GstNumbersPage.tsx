import { useState } from 'react';
import { BadgeCheck, FileText, Pencil, Plus, Receipt, Trash2 } from 'lucide-react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, Empty, ErrorState, Field, FormError, ListSkeleton, Modal, Notice, PageHeader, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { plural } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { GstNumber } from '@/types/api';
import { useGstins } from './queries';

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const refresh = () => queryClient.invalidateQueries({ queryKey: ['gstins'] });

/** GST page: the shop's GST numbers. Add, change or remove them; New Bill offers them in its GST box. */
export function GstNumbersPage() {
  const q = useGstins();
  const list = q.data || [];
  const add = () => openDialog(<GstinDialog item={null} />);

  return (
    <Page>
      <PageHeader title="GST numbers"
        subtitle="Save your GST numbers here. On New Bill you pick one (or No GST) and it is printed on that bill."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={add}>Add GST number</Button>} />

      {q.isPending ? <ListSkeleton rows={3} /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <Card className="overflow-hidden">
          {list.length ? (
            <>
              <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_120px] gap-3 bg-soft px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3 md:grid">
                <span>GST number</span><span>Name</span><span>Used on</span><span className="text-right">Actions</span>
              </div>
              <ul className="divide-y divide-line-soft">
                {list.map(g => (
                  <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3.5 transition-colors duration-150 hover:bg-soft md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_120px] md:px-5">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700/10 text-brand-700" aria-hidden><BadgeCheck className="size-5" /></span>
                      <span className="min-w-0">
                        <b className="block truncate font-mono text-[15px] tracking-wide">{g.gstin}</b>
                        <span className="block truncate text-[12px] text-ink-3 md:hidden">{g.name || 'No name'}</span>
                      </span>
                    </span>
                    <span className="hidden truncate text-[13.5px] text-ink-2 md:block">{g.name || <span className="text-ink-3">—</span>}</span>
                    <span className="hidden items-center gap-1.5 text-[12.5px] text-ink-2 md:flex"><Receipt className="size-3.5 text-ink-3" aria-hidden />{plural(g.bills, 'bill')}</span>
                    <span className="flex items-center justify-end gap-1.5">
                      <button type="button" onClick={() => openDialog(<GstinDialog item={g} />)} aria-label={`Edit ${g.gstin}`} title="Edit"
                        className="grid size-10 cursor-pointer place-items-center rounded-lg border border-line text-ink-2 transition-colors duration-150 hover:bg-line-soft hover:text-ink md:size-9">
                        <Pencil className="size-4" />
                      </button>
                      <button type="button" onClick={() => openDialog(<DeleteGstinDialog item={g} />)} aria-label={`Delete ${g.gstin}`} title="Delete"
                        className="grid size-10 cursor-pointer place-items-center rounded-lg border border-line text-ink-3 transition-colors duration-150 hover:border-danger/40 hover:bg-danger-soft hover:text-danger md:size-9">
                        <Trash2 className="size-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty icon={<FileText className="size-6" />} title="No GST numbers yet">
              Add your GST number. New Bill will then let you put it on a bill, or choose No GST.
            </Empty>
          )}
        </Card>
      )}
      {!q.isPending && list.length > 0 && (
        <p className="text-center text-[12px] text-ink-3">Changing or deleting a number does not change bills already made: they keep the number printed on them.</p>
      )}
    </Page>
  );
}

/** Add or edit one GST number */
function GstinDialog({ item }: { item: GstNumber | null }) {
  const [gstin, setGstin] = useState(item?.gstin || '');
  const [name, setName] = useState(item?.name || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const clean = gstin.trim().toUpperCase();
  const ok = GSTIN_RE.test(clean);
  const save = async () => {
    if (!ok) return setErr('The GST number has 15 letters and numbers, e.g. 37ABCDE1234F1Z5.');
    setBusy(true); setErr('');
    try {
      await apiPost('gstins/save', { id: item?.id ?? null, gstin: clean, name: name.trim() });
      refresh();
      closeDialog();
      toast.success(item ? 'GST number updated' : 'GST number added');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={item ? 'Edit GST number' : 'Add GST number'} size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Cancel</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>{item ? 'Save changes' : 'Add'}</Button></>}>
      <Field label="GST number (GSTIN)" hint={clean.length ? `${clean.length}/15${clean.length === 15 && !ok ? ' · check the letters and numbers' : ''}` : '15 letters and numbers, e.g. 37ABCDE1234F1Z5'}>
        <input className="input font-mono uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal" data-autofocus maxLength={15}
          autoComplete="off" spellCheck={false} placeholder="37ABCDE1234F1Z5" value={gstin}
          onChange={e => setGstin(e.target.value.toUpperCase().replace(/\s/g, ''))} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
      </Field>
      <Field label="Name · optional" hint="Helps you pick the right one on New Bill, e.g. the business or branch name.">
        <input className="input" maxLength={80} placeholder="e.g. Sri Ayyappa Bala Sai Nursery" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
      </Field>
      {item && item.bills > 0 && <Notice tone="info">{plural(item.bills, 'bill')} already printed with {item.gstin} keep it as it is.</Notice>}
      <FormError>{err}</FormError>
    </Modal>
  );
}

function DeleteGstinDialog({ item }: { item: GstNumber }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try {
      await apiPost('gstins/delete', { id: item.id });
      refresh();
      closeDialog();
      toast(`${item.gstin} removed`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Delete this GST number?" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Keep it</Button><Spacer /><Button variant="danger" loading={busy} onClick={go}>Delete</Button></>}>
      <div className="rounded-xl border border-line bg-soft px-3.5 py-2.5">
        <b className="block font-mono text-[15px] tracking-wide">{item.gstin}</b>
        {item.name && <span className="text-[12.5px] text-ink-3">{item.name}</span>}
      </div>
      <p className="text-[13px] text-ink-2">
        It will no longer be offered on New Bill. {item.bills > 0 ? `The ${plural(item.bills, 'bill')} already made with it keep it printed.` : 'No bills use it yet.'}
      </p>
      <FormError>{err}</FormError>
    </Modal>
  );
}
