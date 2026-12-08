import { CheckCircle2 } from 'lucide-react';
import { Button, Modal, Spacer, Spinner } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { longDate } from '@/lib/format';
import type { License } from '@/types/api';

export function PaidDialog({ license, first }: { license: License; first?: boolean }) {
  return (
    <Modal title="Payment received" size="sm" locked={first} onClose={() => closeDialog()}
      footer={first ? undefined : <><Spacer /><Button variant="primary" onClick={() => closeDialog()}>Done</Button></>}>
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <CheckCircle2 className="size-14 text-ok" />
        <p className="text-[14px] text-ink-2">
          {first ? 'Thank you! Your plan is on. Opening your shop…'
            : <>Thank you! Your <b>{license.plan_name}</b> plan is now valid till <b>{longDate(license.valid_till)}</b>.</>}
        </p>
      </div>
    </Modal>
  );
}

export function PayWaitDialog() {
  return (
    <Modal size="sm" locked onClose={() => undefined}>
      <div className="flex flex-col items-center gap-3 py-6"><Spinner className="size-8" /><p className="text-[14px] text-ink-2">Confirming your payment…</p></div>
    </Modal>
  );
}
