import { useEffect, useState } from 'react';
import { Download, MessageCircle, Printer } from 'lucide-react';
import { Button, Modal, Notice, Pill, Segmented, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useIsOwner, useSettings } from '@/stores/session';
import { billNo, payLabel } from '@/lib/bill';
import { toast } from '@/lib/notify';
import type { Bill } from '@/types/api';
import { printBill, printReceipt, shareOnWhatsApp } from '@/features/print/billActions';
import { BillPreview } from './BillPreview';
import { CancelBillDialog } from './CancelBillDialog';

/** Open a bill: A4 / receipt preview, print, PDF, WhatsApp and (owner) cancel. */
export function BillViewDialog({ bill: b, fresh = false }: { bill: Bill; fresh?: boolean }) {
  const settings = useSettings();
  const owner = useIsOwner();
  const [view, setView] = useState<'a4' | 'rc'>(settings.print_mode === 'rc' ? 'rc' : 'a4');
  const canCancel = owner && !fresh && b.status === 'ok' && b.id !== 0;
  const pill = b.status === 'cancelled' ? <Pill tone="cancelled">Cancelled</Pill>
    : <Pill tone={b.paid_by === 'Cash' ? 'cash' : b.paid_by === 'Later' ? 'later' : 'upi'}>{payLabel(b.paid_by)}</Pill>;
  const title = b.id === 0 ? 'Test bill · not saved' : fresh ? `✓ Sl. No. ${billNo(b)} saved` : `Sl. No. ${billNo(b)}`;
  const print = () => (view === 'rc' ? printReceipt(b, settings) : printBill(b, settings, 'a4'));

  // Ctrl+P / ⌘P while a bill is open prints THIS bill (the browser's own page print would come out blank)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopImmediatePropagation(); print(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <Modal title={title} headerExtra={pill} size="lg" onClose={() => closeDialog()}
      footer={<>
        {canCancel && <Button variant="danger" onClick={() => openDialog(<CancelBillDialog bill={b} />)}>Cancel bill</Button>}
        <Spacer />
        <Button icon={<MessageCircle className="size-4" />} variant="whatsapp" onClick={() => shareOnWhatsApp(b, settings)} className="max-sm:hidden">WhatsApp</Button>
        <Button icon={<Download className="size-4" />} onClick={() => { toast('Choose "Save as PDF" in the print window'); printBill(b, settings, view); }}>PDF</Button>
        <Button variant="accent" icon={<Printer className="size-4" />} onClick={print} title="Print (Ctrl+P)">Print</Button>
        {fresh && b.id !== 0 && <Button variant="primary" onClick={() => closeDialog()}>＋ New bill</Button>}
      </>}>
      {b.status === 'cancelled' && <Notice tone="danger">Cancelled: {b.cancel_reason || ''}</Notice>}
      <Segmented value={view} onChange={setView} options={[{ value: 'a4', label: 'A4 bill' }, { value: 'rc', label: '3-inch receipt' }]} />
      <BillPreview bill={b} settings={settings} view={view} />
      <Button variant="whatsapp" block icon={<MessageCircle className="size-4" />} onClick={() => shareOnWhatsApp(b, settings)} className="sm:hidden">Send on WhatsApp</Button>
    </Modal>
  );
}
