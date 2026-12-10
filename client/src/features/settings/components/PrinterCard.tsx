import { useSyncExternalStore } from 'react';
import { Bluetooth, Download, Printer, Usb } from 'lucide-react';
import { Button, Card, CardHeader, Notice, Segmented } from '@/components/ui';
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
  return (
    <Card className="space-y-3.5 p-5">
      <CardHeader title="Printers" subtitle='Choose what "Print Bill" prints.' />
      <Segmented value={mode} onChange={onMode} options={[{ value: 'a4', label: 'A4 only' }, { value: 'rc', label: 'Receipt only' }, { value: 'both', label: 'Both' }]} />
      <Notice tone="ok"><b>A4 printer</b> · the computer's main printer. Open the app with the desktop icon and it prints at once, with no pop-up.</Notice>
      <Button icon={<Download className="size-4" />} onClick={downloadDesktopIcon}>Download desktop icon (Windows)</Button>
      <div className="rounded-xl border border-line p-3.5">
        <div className="flex items-center gap-2 text-[13.5px]"><Printer className="size-4 text-ink-3" /><b>3-inch receipt printer</b></div>
        <p className={`mt-1 text-[12.5px] ${cfg ? 'font-semibold text-ok' : 'text-ink-3'}`}>{cfg ? `✓ ${cfg.name} · connected, remembered on this device` : 'Not connected. Receipts open the normal print window.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" icon={<Usb className="size-4" />} disabled={!(sup.serial || sup.usb)} onClick={() => connect(sup.serial ? 'serial' : 'usb')}>Connect by USB cable</Button>
          <Button size="sm" icon={<Bluetooth className="size-4" />} disabled={!sup.bluetooth} onClick={() => connect('bt')}>Connect by Bluetooth</Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-[12.5px] text-ink-3">Paper</span>
          <Segmented size="sm" className="flex-1" value={width} onChange={w => setPrinterWidth(w)} options={[{ value: 48, label: '80 mm (3-inch)' }, { value: 32, label: '58 mm (2-inch)' }]} />
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={!cfg} onClick={async () => { try { await printReceiptDirect(testBill(), settings); toast.success('Test receipt sent'); } catch (e) { notifyError(e); } }}>Print test receipt</Button>
          <Button size="sm" variant="danger" disabled={!cfg} onClick={() => { disconnectPrinter(); toast('Receipt printer disconnected'); }}>Disconnect</Button>
        </div>
        {!(sup.serial || sup.usb || sup.bluetooth) && <p className="mt-2 text-[12px] text-ink-3">Direct printer connection needs Chrome or Edge on a computer or Android.</p>}
      </div>
    </Card>
  );
}
