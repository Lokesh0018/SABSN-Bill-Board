import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DatabaseBackup, Download, FileText, KeyRound, Mail, Printer, Save, ShieldCheck, Smartphone, Store } from 'lucide-react';
import { apiGet, apiPost, download } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Button, Field, FormError, Notice, PageHeader, PageLoader } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { errorText, toast } from '@/lib/notify';
import { prettyPhone } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { GstScheme, Settings } from '@/types/api';
import { useProducts } from '@/features/products/queries';
import { BillViewDialog } from '@/features/bills/BillViewDialog';
import { ChangeEmailDialog, ChangePasswordDialog, ChangePhoneDialog } from './components/AccountDialogs';
import { SettingsSection } from './components/SettingsSection';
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
  // GST numbers live on the GST page now; the old shop GSTIN + scheme are sent back unchanged (older bills still read them)
  const scheme: GstScheme = settings.gst_scheme === 'regular' ? 'regular' : 'composition';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: TextField) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const testBill = () => makeTestBill(settings, products);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ settings: Settings }>('settings', { ...f, gst_scheme: scheme });
      useSession.getState().setSettings(d.settings);
      queryClient.invalidateQueries({ queryKey: ['gst'] });
      toast.success('Saved. Bills use the new details from now on.');
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };

  const I = 'input max-md:h-11';
  return (
    <Page wide>
      <PageHeader title="Settings" subtitle="Set once. Every bill uses these details."
        actions={<Button variant="primary" className="max-md:hidden" icon={<Save className="size-4" />} loading={busy} onClick={save}>Save settings</Button>} />
      <FormError>{err}</FormError>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <SettingsSection icon={<Store />} title="Shop details" subtitle="Printed on every bill, receipt and PDF. Changes show at once after you save.">
            <Field label="Shop name"><input className={I} maxLength={120} value={f.shop_name} onChange={set('shop_name')} /></Field>
            <Field label="Line under the name" hint="e.g. Plants · Pots · Garden tools"><input className={I} maxLength={160} value={f.tagline} onChange={set('tagline')} /></Field>
            <Field label="Top line on the bill · optional" hint="e.g. a blessing like || OM SAI ||"><input className={I} maxLength={60} value={f.bill_header} onChange={set('bill_header')} /></Field>
            <Field label="Address"><input className={I} maxLength={255} value={f.address} onChange={set('address')} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone on bill"><input className={cn(I, 'tnum')} type="tel" maxLength={20} value={f.phone1} onChange={set('phone1')} /></Field>
              <Field label="Phone 2 · optional"><input className={cn(I, 'tnum')} type="tel" maxLength={20} value={f.phone2} onChange={set('phone2')} /></Field>
            </div>
          </SettingsSection>

        </div>

        <div className="space-y-4">
          <SettingsSection icon={<FileText />} tone="soil" title="Bill details" subtitle="Terms and jurisdiction printed at the bottom of the A4 bill.">
            <Field label="Terms & conditions" hint="One per line."><textarea className="input" rows={4} maxLength={2000} value={f.terms} onChange={set('terms')} /></Field>
            <Field label="Jurisdiction city" hint="The court city printed on the A4 bill."><input className={I} maxLength={80} value={f.jurisdiction} onChange={set('jurisdiction')} /></Field>
            <Button className="max-md:h-11" icon={<Printer className="size-4" />} onClick={() => openDialog(<BillViewDialog bill={testBill()} fresh />)}>Print a test bill</Button>
          </SettingsSection>

        </div>

        <SettingsSection icon={<KeyRound />} tone="ok" title="Login" subtitle="Owner and staff log in with this email and password on every phone and computer.">
          <dl className="divide-y divide-line rounded-xl bg-soft text-[13.5px]">
            <div className="flex items-center justify-between gap-3 px-4 py-3"><dt className="text-ink-2">Email</dt><dd className="min-w-0 truncate font-bold">{account.data ? account.data.email || 'Not set' : '…'}</dd></div>
            <div className="flex items-center justify-between gap-3 px-4 py-3"><dt className="text-ink-2">Mobile</dt><dd className="tnum font-bold">{account.data?.phone ? prettyPhone(account.data.phone) : '…'}</dd></div>
          </dl>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <Button className="max-md:h-11" icon={<KeyRound className="size-4" />} onClick={() => openDialog(<ChangePasswordDialog />)}>Change password</Button>
            <Button className="max-md:h-11" icon={<Mail className="size-4" />} onClick={() => openDialog(<ChangeEmailDialog current={account.data?.email || ''} />)}>Change email</Button>
            <Button className="max-md:h-11" icon={<Smartphone className="size-4" />} onClick={() => openDialog(<ChangePhoneDialog current={(account.data?.phone || '').replace(/\D/g, '')} />)}>Change mobile</Button>
          </div>
        </SettingsSection>

        <SettingsSection icon={<DatabaseBackup />} tone="warn" title="Backup" subtitle="Hostinger keeps daily backups. Download your own copy every week too.">
          <Notice tone="warn" icon={<ShieldCheck className="size-4" />}>Keep the file private: it holds all your shop data.</Notice>
          <Button variant="accent" className="max-md:h-11" icon={<Download className="size-4" />}
            onClick={() => { download('backup'); toast('Backup downloading…'); }}>Download backup</Button>
        </SettingsSection>

      </div>

      {/* save bar: stays in view while scrolling */}
      <div className="card sticky bottom-3 z-20 flex flex-wrap items-center gap-3 px-4 py-3 shadow-pop">
        <p className="min-w-0 flex-1 text-[12.5px] text-ink-3">Shop and bill details are saved together.</p>
        <Button variant="primary" size="lg" className="max-sm:w-full" icon={<Save className="size-4" />} loading={busy} onClick={save}>Save settings</Button>
      </div>
    </Page>
  );
}
