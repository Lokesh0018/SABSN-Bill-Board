import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, KeyRound, Mail, Printer, Smartphone } from 'lucide-react';
import { apiGet, apiPost, download } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, CardHeader, Field, FormError, Notice, PageHeader, PageLoader, Pill, Segmented } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { gstScheme, gstStateText } from '@/lib/gst';
import { errorText, toast } from '@/lib/notify';
import type { GstScheme, PrintMode, Settings } from '@/types/api';
import { useProducts } from '@/features/products/queries';
import { BillViewDialog } from '@/features/bills/BillViewDialog';
import { GstBillDialog } from '@/features/gst/components/GstBillDialog';
import { FeatureButton, useFeatureGate } from '@/features/plan/components/Locked';
import { ChangeEmailDialog, ChangePasswordDialog, ChangePhoneDialog } from './components/AccountDialogs';
import { DevicesCard } from './components/DevicesCard';
import { PrinterCard } from './components/PrinterCard';
import { makeTestBill } from './testBill';

const TEXT_FIELDS = ['shop_name', 'tagline', 'bill_header', 'address', 'phone1', 'phone2', 'gstin', 'terms', 'jurisdiction', 'next_bill_no'] as const;
type TextField = typeof TEXT_FIELDS[number];

export function SettingsPage() {
  const [ready, setReady] = useState(false);
  // always fresh numbers when the page opens (no stale form to type into)
  useEffect(() => { useSession.getState().refreshMe().finally(() => setReady(true)); }, []);
  if (!ready) return <Page><PageLoader /></Page>;
  return <SettingsForm />;
}

function SettingsForm() {
  const settings = useSession(s => s.settings);
  const products = useProducts().data?.products || [];
  const account = useQuery({ queryKey: ['account'], queryFn: () => apiGet<{ phone: string; email: string }>('auth/account') });
  const [f, setF] = useState<Record<TextField, string>>(() => Object.fromEntries(TEXT_FIELDS.map(k => [k, String(settings[k] ?? '')])) as Record<TextField, string>);
  const [mode, setMode] = useState<PrintMode>(settings.print_mode || 'a4');
  const [scheme, setScheme] = useState<GstScheme>(settings.gst_scheme === 'regular' ? 'regular' : 'composition');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const gstGate = useFeatureGate('gst_bills', 'GST on bills');
  const set = (k: TextField) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const hasGstin = f.gstin.trim() !== '';
  const testBill = () => makeTestBill(settings, products);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ settings: Settings }>('settings', { ...f, print_mode: mode, gst_scheme: scheme });
      useSession.getState().setSettings(d.settings);
      queryClient.invalidateQueries({ queryKey: ['gst'] });
      toast.success('Saved. Bills use the new details from now on.');
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };

  const gstNow = gstStateText(settings);
  return (
    <Page wide>
      <PageHeader title="Settings" subtitle="Set once. Every bill uses these details."
        actions={<Button variant="primary" loading={busy} onClick={save}>Save settings</Button>} />
      <FormError>{err}</FormError>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="space-y-3.5 p-5">
          <CardHeader title="Shop profile" subtitle="Printed on every bill, receipt and PDF. Changes show at once." />
          <Field label="Shop name"><input className="input" maxLength={120} value={f.shop_name} onChange={set('shop_name')} /></Field>
          <Field label="Line under the name"><input className="input" maxLength={160} value={f.tagline} onChange={set('tagline')} /></Field>
          <Field label="Top line on the bill · optional" hint="e.g. a blessing like || OM SAI ||"><input className="input" maxLength={60} value={f.bill_header} onChange={set('bill_header')} /></Field>
          <Field label="Address"><input className="input" maxLength={255} value={f.address} onChange={set('address')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone on bill"><input className="input" maxLength={20} value={f.phone1} onChange={set('phone1')} /></Field>
            <Field label="Phone 2 (optional)"><input className="input" maxLength={20} value={f.phone2} onChange={set('phone2')} /></Field>
          </div>
          <Field label="GSTIN · optional"><input className="input uppercase placeholder:normal-case" maxLength={15} placeholder="Leave empty if you have no GST" value={f.gstin}
            onChange={e => setF(x => ({ ...x, gstin: e.target.value.toUpperCase().replace(/\s/g, '') }))} /></Field>
          <div>
            <div className="label">GST type</div>
            <Segmented value={hasGstin ? scheme : ('' as GstScheme)} onChange={setScheme}
              options={[{ value: 'composition', label: 'Composition', disabled: !hasGstin }, { value: 'regular', label: 'Regular GST', disabled: !hasGstin }]} />
          </div>
          <Notice>
            {!hasGstin ? <>No GSTIN: bills say <b>BILL</b> and the GST section is hidden.</>
              : scheme === 'regular' ? <><b>Regular GST:</b> bills can add GST (Tax Invoice). Turn it on in "GST on bills".</>
                : <><b>Composition:</b> bills say <b>BILL OF SUPPLY</b>, no GST is charged to customers.</>}
          </Notice>
        </Card>

        <div className="space-y-4">
          <Card className="space-y-3.5 p-5">
            <CardHeader title="Bill settings" subtitle="Terms and jurisdiction printed on the A4 bill." />
            <Field label="Terms & conditions (one per line)"><textarea className="input" rows={4} maxLength={2000} value={f.terms} onChange={set('terms')} /></Field>
            <Field label="Jurisdiction city"><input className="input" maxLength={80} value={f.jurisdiction} onChange={set('jurisdiction')} /></Field>
            <Button icon={<Printer className="size-4" />} onClick={() => openDialog(<BillViewDialog bill={testBill()} fresh />)}>Print a test bill</Button>
          </Card>
          <Card className="p-5">
            <CardHeader title="GST on bills" subtitle="Turn GST on or off for the next bills. Old bills never change." />
            <div className="mt-3 flex items-center justify-between gap-3">
              <Pill tone={gstNow.on ? 'ok' : 'off'} className="!text-[13px]">{gstNow.text}</Pill>
              <FeatureButton feature="gst_bills" label="GST on bills" variant="primary"
                onClick={() => { if (gstScheme(settings) === 'none') toast.error('Add your GSTIN in Shop profile and save first.'); else openDialog(<GstBillDialog />); }}>Change</FeatureButton>
            </div>
            {!gstGate.has && <p className="mt-2 text-[12px] text-ink-3">Available in the Pro plan.</p>}
          </Card>
        </div>

        <PrinterCard mode={mode} onMode={setMode} settings={settings} testBill={testBill} />

        <div className="space-y-4">
          <Card className="p-5">
            <CardHeader title="Login" subtitle="Owner and staff log in with this email and password on every phone and computer." />
            <div className="my-3 divide-y divide-line rounded-xl bg-soft text-[13.5px]">
              <div className="flex items-center justify-between gap-3 px-4 py-3"><span className="text-ink-2">Email</span><b className="truncate">{account.data ? account.data.email || 'Not set' : '…'}</b></div>
              <div className="flex items-center justify-between gap-3 px-4 py-3"><span className="text-ink-2">Mobile</span><b className="tnum">{account.data?.phone || '…'}</b></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button icon={<KeyRound className="size-4" />} onClick={() => openDialog(<ChangePasswordDialog />)}>Change password</Button>
              <Button icon={<Mail className="size-4" />} onClick={() => openDialog(<ChangeEmailDialog current={account.data?.email || ''} />)}>Change email</Button>
              <Button icon={<Smartphone className="size-4" />} onClick={() => openDialog(<ChangePhoneDialog current={(account.data?.phone || '').replace(/\D/g, '')} />)}>Change mobile</Button>
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title="Backup" subtitle="Hostinger keeps daily backups. Download your own copy every week too. Keep the file private: it holds all your shop data." />
            <FeatureButton className="mt-3" feature="backup" label="Full backup download" variant="accent" icon={<Download className="size-4" />}
              onClick={() => { download('backup'); toast('Backup downloading…'); }}>Download backup</FeatureButton>
          </Card>
        </div>
        <div className="lg:col-span-2"><DevicesCard /></div>
      </div>
      <div className="flex justify-end"><Button variant="primary" size="lg" loading={busy} onClick={save}>Save settings</Button></div>
    </Page>
  );
}
