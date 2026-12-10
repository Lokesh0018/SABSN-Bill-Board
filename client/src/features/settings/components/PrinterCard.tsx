import { useSyncExternalStore } from 'react';
import { Bluetooth, CheckCircle2, Download, FileText, Printer, ReceiptText, Usb } from 'lucide-react';
import { Button, Notice, Pill, Segmented } from '@/components/ui';
import { cn } from '@/lib/cn';
import { SettingsSection } from './SettingsSection';
import { connectPrinter, disconnectPrinter, getPrinter, printReceiptDirect, printerSupport, setPrinterWidth, subscribePrinter } from '@/lib/receiptPrinter';
import { notifyError, toast } from '@/lib/notify';
import type { Bill, PrintMode, Settings } from '@/types/api';

/** Windows shortcut that opens the app in Chrome/Edge with silent (kiosk) printing: Print Bill prints at once. */
function downloadDesktopIcon() {
  const url = location.origin + (import.meta.env.BASE_URL || '/');
  if (!/^https?:\/\/[A-Za-z0-9.:\-/]+$/.test(url)) { toast.error('Unusual address, icon not made'); return; }
  const bat = ['@echo off', 'rem SABSN Billing: opens the app with instant printing (no print pop-up).', `set "URL=${url}"`, 'set "PROFILE=%LOCALAPPDATA%\\SHMBilling"',
    'set "CHROME=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"', 'if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'start "" "%CHROME%" --kiosk-printing --user-data-dir="%PROFILE%" --app=%URL%'].join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bat], { type: 'application/octet-stream' }));
  a.download = 'SABSN Billing.bat';
  document.body.appendChild(a); a.click(); a.remove();
  toast.success('Saved "SABSN Billing.bat". Put it on the desktop and open the app with it.');
}

export function PrinterCard({ mode, onMode, settings, testBill }: { mode: PrintMode; onMode: (m: PrintMode) => void; settings: Settings; testBill: () => Bill }) {
  const cfg = useSyncExternalStore(subscribePrinter, getPrinter);
  const sup = printerSupport();
  const width = cfg?.width || 48;
  const connect = async (type: 'serial' | 'usb' | 'bt') => {
    try { await connectPrinter(type, width); toast.success('Receipt printer connected'); }
    catch (e) { if ((e as Error).name !== 'NotFoundError') notifyError(e); }
  };
  const t = 'max-md:h-11';
  return (
    <SettingsSection icon={<Printer />} title="Printers" subtitle='Choose what "Print Bill" prints, and connect a receipt printer.'>
      <div>
        <span className="label" id="print-mode-label">Print Bill prints</span>
        <div aria-labelledby="print-mode-label">
          <Segmented value={mode} onChange={onMode} className="max-md:[&>button]:h-11"
            options={[{ value: 'a4', label: 'A4 only' }, { value: 'rc', label: 'Receipt only' }, { value: 'both', label: 'Both' }]} />
        </div>
        <p className="mt-1 text-[12px] text-ink-3">Saved with the "Save settings" button.</p>
      </div>

      <div className="rounded-xl border border-line p-3.5">
        <div className="flex items-center gap-2 text-[13.5px]"><FileText className="size-4 text-ink-3" aria-hidden /><b>A4 printer</b></div>
        <p className="mt-1 text-[12.5px] text-ink-3">The computer's main printer. Open the app with the desktop icon and it prints at once, with no pop-up.</p>
        <Button size="sm" className={cn('mt-3', t)} icon={<Download className="size-4" />} onClick={downloadDesktopIcon}>Download desktop icon (Windows)</Button>
      </div>

      <div className="rounded-xl border border-line p-3.5">
        <div className="flex items-center gap-2 text-[13.5px]">
          <ReceiptText className="size-4 text-ink-3" aria-hidden /><b className="flex-1">3-inch receipt printer</b>
          <Pill tone={cfg ? 'ok' : 'off'}>{cfg ? 'Connected' : 'Not connected'}</Pill>
        </div>
        <p className={cn('mt-1 flex items-start gap-1.5 text-[12.5px]', cfg ? 'font-semibold text-ok' : 'text-ink-3')}>
          {cfg && <CheckCircle2 className="mt-px size-4 shrink-0" aria-hidden />}
          {cfg ? `${cfg.name} · remembered on this device` : 'Receipts open the normal print window until a printer is connected.'}
        </p>
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          <Button size="sm" className={t} icon={<Usb className="size-4" />} disabled={!(sup.serial || sup.usb)} onClick={() => connect(sup.serial ? 'serial' : 'usb')}>Connect by USB cable</Button>
          <Button size="sm" className={t} icon={<Bluetooth className="size-4" />} disabled={!sup.bluetooth} onClick={() => connect('bt')}>Connect by Bluetooth</Button>
        </div>
        <div className="mt-3">
          <span className="label" id="paper-width-label">Paper width</span>
          <div aria-labelledby="paper-width-label">
            <Segmented size="sm" className="max-md:[&>button]:h-11" value={width} onChange={w => setPrinterWidth(w)} options={[{ value: 48, label: '80 mm (3-inch)' }, { value: 32, label: '58 mm (2-inch)' }]} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" className={t} disabled={!cfg} onClick={async () => { try { await printReceiptDirect(testBill(), settings); toast.success('Test receipt sent'); } catch (e) { notifyError(e); } }}>Print test receipt</Button>
          <Button size="sm" className={t} variant="danger" disabled={!cfg} onClick={() => { disconnectPrinter(); toast('Receipt printer disconnected'); }}>Disconnect</Button>
        </div>
        {!(sup.serial || sup.usb || sup.bluetooth) && <Notice className="mt-3">Direct printer connection needs Chrome or Edge on a computer or Android.</Notice>}
      </div>
    </SettingsSection>
  );
}
