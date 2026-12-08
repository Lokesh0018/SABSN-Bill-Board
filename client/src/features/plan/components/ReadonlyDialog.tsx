import { Lock } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button, Modal, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';

export function ReadonlyDialog({ message }: { message: string }) {
  const navigate = useNavigate();
  return (
    <Modal title="New bills are paused" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="accent" onClick={() => { closeDialog(); navigate('/plan'); }}>Open My Plan</Button></>}>
      <div className="flex gap-3.5 rounded-2xl border border-line bg-soft p-4">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger"><Lock className="size-5" /></div>
        <div><b className="block text-[14.5px]">{message}</b><span className="text-[13px] text-ink-2">Pay in My Plan and everything works again at once. Nothing is deleted.</span></div>
      </div>
    </Modal>
  );
}
