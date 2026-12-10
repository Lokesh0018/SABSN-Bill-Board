import type { ReactNode } from 'react';
import { Download, FileText, Upload } from 'lucide-react';
import { openDialog } from '@/stores/dialogs';
import { useGst } from '../queries';
import { CaDialog, downloadCaPack } from '../components/CaDialog';
import { BusinessReportDialog } from '../components/BusinessReport';

function Tile({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card flex flex-col items-start gap-2 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-200">
      <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700">{icon}</span>
      <b className="flex items-center gap-1.5 text-[15px]">{title}</b>
      <span className="text-[12.5px] text-ink-3">{sub}</span>
    </button>
  );
}

/** For CA → Files: everything the CA needs, in one place. */
export function CaFilesPage() {
  const { fy, ov } = useGst();
  const running = ov.quarters.find(x => x.status === 'open')?.q;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Tile icon={<Upload className="size-5" />} title="Send everything to CA" sub="Excel + PDF report · share on WhatsApp" onClick={() => openDialog(<CaDialog fy={fy} />)} />
      <Tile icon={<Download className="size-5" />} title="CA pack (Excel)" sub={`Every bill, GST and purchases · FY ${fy}`} onClick={() => downloadCaPack(fy, 'xlsx')} />
      <Tile icon={<FileText className="size-5" />} title="Business report (PDF)" sub="Sales, purchases, profit, GST in simple words" onClick={() => openDialog(<BusinessReportDialog fy={fy} runningQuarter={running} />)} />
      <Tile icon={<Download className="size-5" />} title="GST JSON" sub="Only if your CA asks for it" onClick={() => downloadCaPack(fy, 'json')} />
    </div>
  );
}
