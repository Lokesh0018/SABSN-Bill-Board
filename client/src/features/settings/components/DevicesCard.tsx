import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Laptop, Smartphone } from 'lucide-react';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Card, CardHeader, ErrorState, Spinner, confirmAction } from '@/components/ui';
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
  return (
    <Card className="p-5">
      <CardHeader title="Devices" subtitle="Phones and computers that use this shop. Remove one you lost: it is logged out at once." className="mb-3" />
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState message={q.error.message} /> : (
        <>
          <p className="mb-2 text-[12.5px] text-ink-3"><b className="text-ink">{q.data.devices.length}</b> {plural(q.data.devices.length, 'device').replace(/^\d+ /, '')} logged in</p>
          <ul className="divide-y divide-line-soft rounded-xl border border-line">
            {q.data.devices.map(d => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                <span className="grid size-9 place-items-center rounded-lg bg-line-soft text-ink-2">{/Android|iPhone|Phone/.test(d.name) ? <Smartphone className="size-4" /> : <Laptop className="size-4" />}</span>
                {editing?.id === d.id ? (
                  <div className="flex min-w-[220px] flex-1 gap-2">
                    <input className="input h-9" autoFocus maxLength={40} value={editing.name} placeholder="e.g. Counter 1, Ravi's phone"
                      onChange={e => setEditing({ ...editing, name: e.target.value })} onKeyDown={e => e.key === 'Enter' && rename()} />
                    <Button size="sm" onClick={() => setEditing(null)}>Cancel</Button><Button size="sm" variant="primary" onClick={rename}>Save</Button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1"><b className="block truncate text-[13.5px]">{d.name}</b><small className="text-ink-3">{d.current ? 'This device · ' : ''}last used {dmy(d.last_used.slice(0, 10))}</small></div>
                    <Button size="sm" onClick={() => setEditing({ id: d.id, name: d.name })}>Rename</Button>
                    {!d.current && <Button size="sm" variant="danger" onClick={() => confirmAction({
                      title: 'Remove this device?', message: 'It will be logged out at once.', danger: true, confirmLabel: 'Remove',
                      onConfirm: async () => { await apiPost('devices/remove', { id: d.id }); toast('Device removed'); reload(); },
                    })}>Remove</Button>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
