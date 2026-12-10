import { useState, type ReactNode } from 'react';
import { ClipboardList, Download, FileSpreadsheet, FileText, Share2 } from 'lucide-react';
import { download, fetchBlob } from '@/api/client';
import { Button, FormError, IconBadge, Modal, Notice, type KpiTone } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { fileSafe } from '@/lib/format';
import { toast } from '@/lib/notify';
import { BusinessReportDialog } from './BusinessReport';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const downloadCaPack = (fy: string, format: 'xlsx' | 'json') => {
  download('gst/export', { fy, format });
  toast(format === 'xlsx' ? 'CA pack downloading (Excel)…' : 'JSON downloading…');
};

function Row({ icon, tone, title, sub, action }: { icon: ReactNode; tone?: KpiTone; title: string; sub: string; action: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line p-3.5 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <IconBadge icon={icon} tone={tone} className="size-10 rounded-xl [&>svg]:size-5" />
        <div className="min-w-0"><b className="block text-[14px]">{title}</b><span className="text-[12.5px] text-ink-3">{sub}</span></div>
      </div>
      <div className="flex [&>button]:h-11 [&>button]:flex-1 sm:[&>button]:h-10 sm:[&>button]:flex-none">{action}</div>
    </div>
  );
}

/** Everything the CA needs: the Excel pack + the business report PDF, or share directly. */
export function CaDialog({ fy }: { fy: string }) {
  const settings = useSettings();
  const [err, setErr] = useState('');
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['x'], 'x.xlsx', { type: XLSX })] });
  const share = async () => {
    try {
      const blob = await fetchBlob('gst/export', { fy, format: 'xlsx' });
      const file = new File([blob], `${fileSafe(settings.shop_name, 'Shop').toUpperCase()}-CA-Pack-FY${fy}.xlsx`, { type: XLSX });
      await navigator.share({ files: [file], title: `GST FY ${fy}`, text: `${settings.shop_name} · GST CA pack FY ${fy}` });
    } catch (e) { if ((e as Error).name !== 'AbortError') setErr((e as Error).message); }
  };
  return (
    <Modal title={`Send to CA · FY ${fy}`} subtitle="Give these two files to your CA. That is all they need from this app."
      onClose={() => closeDialog()} footer={<Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button>}>
      <Row icon={<FileSpreadsheet />} tone="ok" title="1. CA pack (Excel)" sub="8 sheets: summary, CMP-08, GSTR-4, every purchase invoice, HSN, B2B, all bills, purchases"
        action={<Button variant="accent" icon={<Download className="size-4" />} onClick={() => downloadCaPack(fy, 'xlsx')}>Download</Button>} />
      <Row icon={<FileText />} title="2. Business report (PDF)" sub="Sales, purchases, profit and GST explained in simple words"
        action={<Button icon={<FileText className="size-4" />} onClick={() => { closeDialog(); openDialog(<BusinessReportDialog fy={fy} />); }}>Create PDF</Button>} />
      {canShare && <Row icon={<Share2 />} tone="info" title="Share directly" sub="Send the Excel on WhatsApp, Gmail or any app on this device"
        action={<Button variant="primary" icon={<Share2 className="size-4" />} onClick={share}>Share</Button>} />}
      <Notice icon={<ClipboardList className="size-4" />}><b className="block">Also keep ready</b>Supplier bills (photos are fine) · bank statement · challan receipts (PMT-06) for tax you paid</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}
