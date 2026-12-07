import { WifiOff } from 'lucide-react';
import { Button, Modal, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';

export function OfflineDialog({ onRetry }: { onRetry: () => void }) {
  return (
    <Modal title="Waiting for internet…" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" onClick={() => { closeDialog(); onRetry(); }}>Try again</Button></>}>
      <div className="flex flex-col items-center gap-3 py-3 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-line-soft text-ink-3"><WifiOff className="size-7" /></div>
        <p className="text-[13.5px] text-ink-2">Your bill is kept on the screen. When you are online again, press <b>Try again</b>. No bill is lost and numbers never repeat.</p>
      </div>
    </Modal>
  );
}
