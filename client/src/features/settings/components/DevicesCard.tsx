import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Laptop, MonitorSmartphone, Pencil, Smartphone, Trash2 } from 'lucide-react';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, ErrorState, ListSkeleton, Pill, confirmAction } from '@/components/ui';
import { cn } from '@/lib/cn';
import { SettingsSection } from './SettingsSection';
import { dmy, plural } from '@/lib/format';
import { notifyError, toast } from '@/lib/notify';
import type { Device } from '@/types/api';

/** Phones and computers using this shop. Removing one logs it out at once. */
export function DevicesCard() {
  const q = useQuery({ queryKey: ['devices'], queryFn: () => apiGet<{ devices: Device[] }>('devices') });
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const reload = () => queryClient.invalidateQueries({ queryKey: ['devices'] });
  const rename = async () => {
    if (!editing || !editing.name.trim()) return;
    try { await apiPost('devices/rename', { id: editing.id, name: editing.name.trim() }); toast.success('Renamed'); setEditing(null); reload(); }
    catch (e) { notifyError(e); }
  };
  const t = 'max-md:h-11';
  const count = q.data?.devices.length ?? 0;
  return (
    <SettingsSection icon={<MonitorSmartphone />} tone="info" title="Devices"
      subtitle="Phones and computers that use this shop. Remove one you lost: it is logged out at once."
      actions={q.data && <Pill tone="brand">{count} {plural(count, 'device').replace(/^\d+ /, '')} logged in</Pill>}>
      {q.isPending ? <ListSkeleton rows={2} /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <ul className="grid gap-2 md:grid-cols-2">
          {q.data.devices.map(d => (
            <li key={d.id} className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-3.5 py-3', d.current ? 'border-brand-700/30 bg-brand-700/[.04]' : 'border-line')}>
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-line-soft text-ink-2" aria-hidden>{/Android|iPhone|Phone/.test(d.name) ? <Smartphone className="size-[18px]" /> : <Laptop className="size-[18px]" />}</span>
              {editing?.id === d.id ? (
                <div className="flex min-w-0 flex-1 flex-wrap gap-2 sm:flex-nowrap">
                  <input className="input h-11 min-w-0 flex-1 md:h-9" autoFocus maxLength={40} aria-label="Device name" value={editing.name} placeholder="e.g. Counter 1, Ravi's phone"
                    onChange={e => setEditing({ ...editing, name: e.target.value })} onKeyDown={e => e.key === 'Enter' && rename()} />
                  <div className="flex gap-2">
                    <Button size="sm" className={t} onClick={() => setEditing(null)}>Cancel</Button>
                    <Button size="sm" className={t} variant="primary" onClick={rename}>Save</Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-[13.5px]">{d.name}</b>
                    <small className="text-ink-3">{d.current && <span className="font-semibold text-brand-700">This device · </span>}last used {dmy(d.last_used.slice(0, 10))}</small>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" className={t} icon={<Pencil className="size-3.5" />} aria-label={`Rename ${d.name}`} onClick={() => setEditing({ id: d.id, name: d.name })}>Rename</Button>
                    {!d.current && <Button size="sm" className={t} variant="danger" icon={<Trash2 className="size-3.5" />} aria-label={`Remove ${d.name}`} onClick={() => confirmAction({
                      title: 'Remove this device?', message: 'It will be logged out at once.', danger: true, confirmLabel: 'Remove',
                      onConfirm: async () => { await apiPost('devices/remove', { id: d.id }); toast('Device removed'); reload(); },
                    })}>Remove</Button>}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
