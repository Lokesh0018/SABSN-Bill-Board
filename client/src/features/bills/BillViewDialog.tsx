import { useEffect, useState } from 'react';
import { Ban, Download, MessageCircle, Pencil, Printer, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button, Modal, Notice, Pill, Segmented, Spacer } from '@/components/ui';
import { closeAllDialogs, closeDialog, openDialog } from '@/stores/dialogs';
import { useIsOwner, useSettings } from '@/stores/session';
import { billNo, payLabel } from '@/lib/bill';
import { notifyError, toast } from '@/lib/notify';
import type { Bill } from '@/types/api';
import { printBill, printReceipt, shareBillOnWhatsApp } from '@/features/print/billActions';
import { BillPreview } from './BillPreview';
import { CancelBillDialog } from './CancelBillDialog';
import { DeleteBillDialog } from './DeleteBillDialog';

/** Open a bill: A4 / receipt preview, print, PDF, WhatsApp and (owner) edit, cancel, delete. */
export function BillViewDialog({ bill: b, fresh = false }: { bill: Bill; fresh?: boolean }) {
  const settings = useSettings();
  const owner = useIsOwner();
  const [view, setView] = useState<'a4' | 'rc'>(settings.print_mode === 'rc' ? 'rc' : 'a4');
  const navigate = useNavigate();
  const saved = owner && !fresh && b.id !== 0;
  const canCancel = saved && b.status === 'ok';
  const cancel = () => openDialog(<CancelBillDialog bill={b} />);
  const edit = () => { closeAllDialogs(); navigate(`/bill?edit=${b.id}`); };
  const del = () => openDialog(<DeleteBillDialog bill={{ ...b, name: b.customer.name }} onCancelInstead={canCancel ? () => { closeDialog(); cancel(); } : undefined} />);
  const pill = b.status === 'cancelled' ? <Pill tone="cancelled">Cancelled</Pill>
    : <Pill tone={b.paid_by === 'Cash' ? 'cash' : b.paid_by === 'Later' ? 'later' : 'upi'}>{payLabel(b.paid_by)}</Pill>;
  const title = b.id === 0 ? 'Test bill · not saved' : fresh ? `✓ Sl. No. ${billNo(b)} saved` : `Sl. No. ${billNo(b)}`;
  const print = () => (view === 'rc' ? printReceipt(b, settings) : printBill(b, settings, 'a4'));
  const [pdfBusy, setPdfBusy] = useState(false);
  const pdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const { downloadBillPdf } = await import('@/features/print/pdf');
      await downloadBillPdf(b, settings, view);
      toast.success('PDF downloaded');
    } catch (e) { notifyError(e); }
    finally { setPdfBusy(false); }
  };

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
        {canCancel && <Button icon={<Pencil className="size-4" />} onClick={edit}>Edit</Button>}
        {canCancel && <Button icon={<Ban className="size-4" />} onClick={cancel} className="max-sm:px-3" title="Cancel bill (keeps a record)"><span className="max-sm:hidden">Cancel bill</span></Button>}
        {saved && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={del} className="max-sm:px-3" aria-label="Delete bill"><span className="max-sm:hidden">Delete</span></Button>}
        <Spacer />
        <Button icon={<MessageCircle className="size-4" />} variant="whatsapp" onClick={() => shareBillOnWhatsApp(b, settings)} className="max-sm:hidden">WhatsApp</Button>
        <Button icon={<Download className="size-4" />} loading={pdfBusy} onClick={pdf}>PDF</Button>
        <Button variant="accent" icon={<Printer className="size-4" />} onClick={print} title="Print (Ctrl+P)">Print</Button>
        {fresh && b.id !== 0 && <Button variant="primary" onClick={() => closeDialog()}>＋ New bill</Button>}
      </>}>
      {b.status === 'cancelled' && <Notice tone="danger">Cancelled: {b.cancel_reason || ''}</Notice>}
      <Segmented value={view} onChange={setView} options={[{ value: 'a4', label: 'A4 bill' }, { value: 'rc', label: '3-inch receipt' }]} />
      <BillPreview bill={b} settings={settings} view={view} />
      <Button variant="whatsapp" block icon={<MessageCircle className="size-4" />} onClick={() => shareBillOnWhatsApp(b, settings)} className="sm:hidden">Send bill on WhatsApp</Button>
    </Modal>
  );
}
