import type { ReactNode } from 'react';
import { Braces, ChevronRight, ClipboardList, FileSpreadsheet, FileText, Send } from 'lucide-react';
import { CardHeader, Notice } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { cn } from '@/lib/cn';
import { useGst } from '../queries';
import { CaDialog, downloadCaPack } from '../components/CaDialog';
import { BusinessReportDialog } from '../components/BusinessReport';

function Tile({ icon, title, sub, onClick, main }: { icon: ReactNode; title: string; sub: string; onClick: () => void; main?: boolean }) {
  return (
    <button onClick={onClick}
      className={cn('card group flex cursor-pointer items-start gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md md:flex-col md:p-5',
        main && 'border-brand-700/30 bg-brand-700/[.04]')}>
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl [&>svg]:size-5', main ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700')} aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <b className="flex items-center gap-1 text-[15px]">{title}<ChevronRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden /></b>
        <span className="mt-0.5 block text-[12.5px] text-ink-3">{sub}</span>
      </span>
    </button>
  );
}

/** For CA → Files: everything the CA needs, in one place. */
export function CaFilesPage() {
  const { fy, ov } = useGst();
  const running = ov.quarters.find(x => x.status === 'open')?.q;
  return (
    <>
      <CardHeader title={`Files for your CA · FY ${fy}`} subtitle="Start with “Send everything to CA”. The other files are here if your CA asks for one of them." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <Tile main icon={<Send />} title="Send everything to CA" sub="Excel + PDF report · share on WhatsApp" onClick={() => openDialog(<CaDialog fy={fy} />)} />
        <Tile icon={<FileSpreadsheet />} title="CA pack (Excel)" sub={`Every bill, GST and purchases · FY ${fy}`} onClick={() => downloadCaPack(fy, 'xlsx')} />
        <Tile icon={<FileText />} title="Business report (PDF)" sub="Sales, purchases, profit, GST in simple words" onClick={() => openDialog(<BusinessReportDialog fy={fy} runningQuarter={running} />)} />
        <Tile icon={<Braces />} title="GST JSON" sub="Only if your CA asks for it" onClick={() => downloadCaPack(fy, 'json')} />
      </div>
      <Notice icon={<ClipboardList className="size-4" />}>
          <b className="block">Also keep ready for your CA</b>Supplier bills (photos are fine) · bank statement · challan receipts (PMT-06) for tax you paid · ARN numbers of returns already filed
      </Notice>
    </>
  );
}
