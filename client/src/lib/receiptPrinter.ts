/**
 * Direct 3-inch / 2-inch receipt printer (ESC/POS) over USB-serial, WebUSB or Bluetooth.
 * Chrome / Edge only. The chosen printer is remembered on this device (localStorage + browser permission).
 */
import type { Bill, Settings } from '@/types/api';
import { amountInWords } from './words';

export type PrinterType = 'serial' | 'usb' | 'bt';
export interface PrinterConfig {
  type: PrinterType;
  width: 32 | 48;
  name: string;
  baud?: number;
  index?: number;
  vendorId?: number;
  productId?: number;
  id?: string;
}

const KEY = 'shm_receipt_printer';
const BT_SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb'];

let cfg: PrinterConfig | null = null;
try { cfg = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { cfg = null; }
let btChar: BluetoothRemoteGATTCharacteristic | null = null;
const listeners = new Set<() => void>();

const save = (c: PrinterConfig | null) => {
  cfg = c;
  if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY);
  listeners.forEach(l => l());
};

export const printerSupport = () => ({ serial: 'serial' in navigator, usb: 'usb' in navigator, bluetooth: 'bluetooth' in navigator });
export const getPrinter = () => cfg;
export const subscribePrinter = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/* ---------- ESC/POS bytes ---------- */
const ascii = (s: unknown) => String(s ?? '').replace(/₹/g, 'Rs.').replace(/[×✕]/g, 'x').replace(/[·•]/g, '-').replace(/[–—]/g, '-')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').normalize('NFKD').replace(/[^\x20-\x7E\n]/g, '');

function wrap(s: unknown, w: number): string[] {
  const out: string[] = [];
  for (const para of ascii(s).split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/)) {
      while (word.length > w) { if (line) { out.push(line); line = ''; } out.push(word.slice(0, w)); word = word.slice(w); }
      if ((line + ' ' + word).trim().length > w) { if (line) out.push(line); line = word; } else line = (line + ' ' + word).trim();
    }
    if (line) out.push(line);
  }
  return out;
}
// left text + right-aligned amount; if both don't fit on one line the amount gets its own line
const two = (l: string, r: string, w: number) => {
  l = ascii(l); r = ascii(r);
  if (l.length + r.length + 1 > w) return wrap(l, w).join('\n') + '\n' + ' '.repeat(Math.max(0, w - r.length)) + r;
  return l + ' '.repeat(w - l.length - r.length) + r;
};
const money = (n: unknown) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function receiptBytes(b: Bill, s: Settings, width?: number): Uint8Array {
  const W = width || cfg?.width || 48, dash = '-'.repeat(W);
  const ESC = 0x1b, GS = 0x1d, out: number[] = [];
  const raw = (...x: number[]) => out.push(...x);
  const text = (t: string) => { for (const ch of ascii(t)) out.push(ch.charCodeAt(0)); out.push(0x0a); };
  const g = b.gst, tax = !!(g && g.mode && g.mode !== 'none'), pc = (n: number) => String(Math.round(n * 100) / 100);
  raw(ESC, 0x40);
  raw(ESC, 0x61, 1);
  if (s.bill_header && ascii(s.bill_header).trim()) wrap(s.bill_header, W).forEach(text);
  raw(GS, 0x21, 0x11); raw(ESC, 0x45, 1); wrap(s.shop_name, Math.floor(W / 2)).forEach(text); raw(GS, 0x21, 0); raw(ESC, 0x45, 0);
  wrap(s.address, W).forEach(text);
  const ph = [s.phone1, s.phone2].filter(Boolean).join(', ');
  if (ph) wrap('Cell: ' + ph, W).forEach(text);
  if (s.gstin) wrap((s.gst_scheme === 'composition' && !tax ? 'Composition GSTIN: ' : 'GSTIN: ') + s.gstin, W).forEach(text);
  raw(ESC, 0x45, 1); text(tax ? 'TAX INVOICE' : s.gstin ? 'BILL OF SUPPLY' : 'BILL'); raw(ESC, 0x45, 0);
  if (tax && g) wrap(g.mode === 'incl' ? `Prices include GST ${pc(g.rate)}%` : `GST ${pc(g.rate)}% added`, W).forEach(text);
  else if (s.gstin && s.gst_scheme === 'composition') wrap('Composition taxable person, not eligible to collect tax on supplies', W).forEach(text);
  raw(ESC, 0x61, 0);
  text(dash);
  raw(ESC, 0x45, 1); raw(GS, 0x21, 0x01); text('Sl. No: ' + (b.sl_no || b.bill_no)); raw(GS, 0x21, 0); raw(ESC, 0x45, 0);
  text((b.date || '').split('-').reverse().join('-') + ' ' + (b.time || ''));
  wrap('M/s: ' + (ascii(b.customer.name).trim() ? b.customer.name : (b.customer.phone ? '' : 'Customer')) + (b.customer.phone ? '  ' + b.customer.phone : ''), W).forEach(text);
  if (b.customer.gstin) wrap('GSTIN: ' + b.customer.gstin, W).forEach(text);
  if (b.status === 'cancelled') { raw(ESC, 0x61, 1); raw(ESC, 0x45, 1); text('*** CANCELLED ***'); raw(ESC, 0x45, 0); raw(ESC, 0x61, 0); }
  text(dash);
  b.items.forEach((it, n) => {
    wrap(ascii(it.name).trim() ? it.name : `Item ${n + 1}${it.hsn ? ' (HSN ' + it.hsn + ')' : ''}`, W).forEach(text);
    text(two(`  ${it.qty} x ${money(it.rate)}${it.hsn ? '  HSN ' + it.hsn : ''}`, money(it.amount), W));
  });
  text(dash);
  if (tax && g) {
    text(two('Taxable value', money(g.taxable), W));
    if (g.igst) text(two(`IGST ${pc(g.rate)}%`, money(g.igst), W));
    else { text(two(`CGST ${pc(g.rate / 2)}%`, money(g.cgst), W)); text(two(`SGST ${pc(g.rate / 2)}%`, money(g.sgst), W)); }
    if (g.round_off) text(two('Round off', (g.round_off < 0 ? '-' : '') + money(Math.abs(g.round_off)), W));
  }
  raw(ESC, 0x45, 1); raw(GS, 0x21, 0x01); text(two('TOTAL', 'Rs. ' + money(b.total), W)); raw(GS, 0x21, 0); raw(ESC, 0x45, 0);
  if (b.kind === 'custom' && b.paid_by === 'Later') {
    if ((b.advance || 0) > 0) text(two(`Advance paid (${b.advance_by})`, money(b.advance), W));
    raw(ESC, 0x45, 1); text(two('BALANCE DUE', 'Rs. ' + money(b.balance), W)); raw(ESC, 0x45, 0);
  } else text(two('Paid by', b.paid_by === 'Later' ? 'Pay later' : b.paid_by, W));
  wrap(amountInWords(b.total), W).forEach(text);
  text(dash);
  raw(ESC, 0x61, 1); text('Thank you! Visit again.'); raw(ESC, 0x61, 0);
  raw(0x0a, 0x0a, 0x0a, 0x0a);
  raw(GS, 0x56, 66, 0);
  return new Uint8Array(out);
}

/* ---------- transports ---------- */
const lost = () => new Error('Receipt printer permission was lost. Connect it again in Settings.');

async function sendSerial(c: PrinterConfig, bytes: Uint8Array) {
  const ports = await navigator.serial.getPorts();
  const port = ports[c.index || 0] || ports[0];
  if (!port) throw lost();
  await port.open({ baudRate: c.baud || 9600 });
  try { const w = port.writable!.getWriter(); await w.write(bytes); w.releaseLock(); } finally { await port.close(); }
}

async function sendUsb(c: PrinterConfig, bytes: Uint8Array) {
  const devs = await navigator.usb.getDevices();
  const d = devs.find(x => x.vendorId === c.vendorId && x.productId === c.productId) || devs[0];
  if (!d) throw lost();
  await d.open();
  try {
    if (d.configuration === null) await d.selectConfiguration(1);
    let iface: USBInterface | null = null;
    let ep: USBEndpoint | null = null;
    for (const i of d.configuration!.interfaces) for (const alt of i.alternates) {
      const e = alt.endpoints.find(x => x.direction === 'out' && x.type === 'bulk');
      if (e && !ep) { iface = i; ep = e; }
    }
    if (!ep || !iface) throw new Error('This USB printer cannot be used directly. Add it as a Windows printer instead.');
    await d.claimInterface(iface.interfaceNumber);
    for (let o = 0; o < bytes.length; o += 4096) await d.transferOut(ep.endpointNumber, bytes.slice(o, o + 4096));
    await d.releaseInterface(iface.interfaceNumber);
  } finally { await d.close(); }
}

async function btCharacteristic(device: BluetoothDevice) {
  const server = device.gatt!.connected ? device.gatt! : await device.gatt!.connect();
  for (const svc of await server.getPrimaryServices())
    for (const ch of await svc.getCharacteristics())
      if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
  throw new Error('This Bluetooth printer is not supported.');
}

async function sendBt(c: PrinterConfig, bytes: Uint8Array) {
  if (!btChar || !btChar.service.device.gatt?.connected) {
    let dev: BluetoothDevice | null = null;
    if (navigator.bluetooth.getDevices) dev = (await navigator.bluetooth.getDevices()).find(x => x.id === c.id) || null;
    if (!dev) dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
    btChar = await btCharacteristic(dev);
  }
  for (let o = 0; o < bytes.length; o += 180) {
    const part = bytes.slice(o, o + 180);
    if (btChar.properties.writeWithoutResponse) await btChar.writeValueWithoutResponse(part); else await btChar.writeValue(part);
  }
}

/* ---------- public ---------- */
export async function connectPrinter(type: PrinterType, width: 32 | 48 = 48) {
  if (type === 'serial') {
    const port = await navigator.serial.requestPort();
    const info = port.getInfo();
    const ports = await navigator.serial.getPorts();
    save({ type, width, baud: 9600, index: Math.max(0, ports.indexOf(port)), name: 'USB printer' + (info.usbProductId ? ` (${info.usbVendorId}:${info.usbProductId})` : '') });
  } else if (type === 'usb') {
    const d = await navigator.usb.requestDevice({ filters: [] });
    save({ type, width, vendorId: d.vendorId, productId: d.productId, name: d.productName || 'USB printer' });
  } else {
    const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
    btChar = await btCharacteristic(dev);
    save({ type, width, id: dev.id, name: dev.name || 'Bluetooth printer' });
  }
  return cfg;
}

export async function printReceiptDirect(bill: Bill, settings: Settings) {
  const c = cfg;
  if (!c) throw new Error('No receipt printer connected.');
  const bytes = receiptBytes(bill, settings);
  if (c.type === 'serial') return sendSerial(c, bytes);
  if (c.type === 'usb') return sendUsb(c, bytes);
  return sendBt(c, bytes);
}

export const setPrinterWidth = (w: number) => { if (cfg) save({ ...cfg, width: w === 32 ? 32 : 48 }); };
export const disconnectPrinter = () => { btChar = null; save(null); };
