import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Crown, DatabaseBackup, Download, FileText, KeyRound, Loader2, Mail, Printer, Save, ShieldCheck, Smartphone, Store } from 'lucide-react';
import { useLocation } from 'react-router';
import { apiGet, apiPost, download } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Field, FormError, PageLoader, PageHeader } from '@/components/ui';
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
import { ShopMark } from '@/features/print/ShopMark';
import { makeTestBill } from './testBill';
import { SubscriptionBody } from '@/features/subscription/SubscriptionSection';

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
      queryClient.invalidateQueries({ queryKey: ['gstins'] });
      toast.success('Saved. Bills use the new details from now on.');
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };

  const dirty = TEXT_FIELDS.some(k => f[k] !== String(settings[k] ?? ''));
  const discard = () => { setF(Object.fromEntries(TEXT_FIELDS.map(k => [k, String(settings[k] ?? '')])) as Record<TextField, string>); setErr(''); };
  const active = useActiveSection(SECTIONS.map(x => x.id));
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const terms = f.terms.split('\n').filter(t => t.trim()).length;
  // opened from the plan reminder (/settings#plan): go straight to that section
  const { hash } = useLocation();
  useEffect(() => { if (hash) setTimeout(() => go(hash.slice(1)), 50); }, [hash]);

  const I = 'input h-11 rounded-xl';
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7">
      <PageHeader title="Settings" subtitle="Set once. Every bill, receipt and PDF uses these details."
        actions={<>
          <div className="flex items-center gap-2.5 max-md:hidden">
            {dirty && <button type="button" onClick={discard} className="inline-flex h-12 cursor-pointer items-center rounded-full border border-line bg-white px-5 text-[14px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink">Discard</button>}
            <button type="button" onClick={save} disabled={busy || !dirty}
              className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-cta px-6 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_rgba(11,63,43,.25)] transition-[filter,opacity] duration-150 hover:brightness-110 disabled:cursor-default disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}{dirty ? 'Save changes' : 'All saved'}
            </button>
          </div>
        </>} />
      <FormError>{err}</FormError>

      <div className="grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* left: live bill-header preview + section menu */}
        <aside className="flex flex-col gap-5 lg:sticky lg:top-0">
          <section aria-label="Bill header preview" className="relative overflow-hidden rounded-[24px] bg-hero-deep p-6 text-white">
            <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 300 300" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth=".8">
              {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M -20 ${190 + i * 12} C 80 ${130 + i * 14}, 170 ${270 - i * 6}, 320 ${140 + i * 15}`} />)}
            </svg>
            <div className="relative">
              <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-white/60">On every bill</span>
              <div className="mt-3 rounded-2xl bg-white p-4 text-center text-ink shadow-[0_14px_30px_rgba(0,0,0,.25)]">
                {f.bill_header.trim() && <div className="mb-1 text-[10.5px] font-semibold tracking-wide text-brand-700">{f.bill_header}</div>}
                <ShopMark size="md" className="mx-auto" />
                <div className="mt-2 text-[15px] font-extrabold leading-tight">{f.shop_name || 'Shop name'}</div>
                {f.tagline.trim() && <div className="mt-0.5 text-[11.5px] text-ink-3">{f.tagline}</div>}
                {f.address.trim() && <div className="mt-1.5 text-[11px] leading-snug text-ink-2">{f.address}</div>}
                {(f.phone1 || f.phone2) && <div className="tnum mt-1 text-[11px] font-semibold text-ink-2">Ph: {[f.phone1, f.phone2].filter(Boolean).join(' · ')}</div>}
              </div>
              <button type="button" onClick={() => openDialog(<BillViewDialog bill={testBill()} fresh />)}
                className="mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-white text-[13.5px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50">
                <Printer className="size-4" aria-hidden /> Print a test bill
              </button>
              <p className="mt-2 text-center text-[11.5px] text-white/60">{dirty ? 'Preview shows unsaved changes' : 'Updates as you type'}</p>
            </div>
          </section>

          <nav aria-label="Settings sections" className="card hidden p-3 lg:block">
            {SECTIONS.map(x => {
              const on = active === x.id;
              return (
                <button key={x.id} type="button" onClick={() => go(x.id)} aria-current={on ? 'true' : undefined}
                  className={cn('relative flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left text-[14px] transition-colors duration-150',
                    on ? 'bg-soft font-bold text-ink' : 'font-medium text-ink-3 hover:bg-soft hover:text-ink')}>
                  {on && <span aria-hidden className="absolute -left-3 top-2 bottom-2 w-1.5 rounded-r-full bg-brand-700" />}
                  <x.icon className={cn('size-[18px] shrink-0', on ? 'text-brand-700' : 'text-ink-3')} aria-hidden />
                  <span className="flex-1">{x.label}</span>
                  {x.fields.some(k => f[k] !== String(settings[k] ?? '')) && <span className="size-2 rounded-full bg-[#E8A33D]" aria-label="unsaved" />}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* right: the sections */}
        <div className="flex min-w-0 flex-col gap-5">
          <SettingsSection id="plan" icon={<Crown />} tone="ok" title="Subscription" subtitle="Your SABSN Billing plan, paid securely with Razorpay. Turn on AutoPay to renew automatically.">
            <SubscriptionBody />
          </SettingsSection>

          <SettingsSection id="shop" icon={<Store />} title="Shop details" subtitle="Printed at the top of every bill, receipt and PDF.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Shop name" className="sm:col-span-2"><input className={I} maxLength={120} value={f.shop_name} onChange={set('shop_name')} /></Field>
              <Field label="Line under the name" hint="e.g. Plants · Pots · Garden tools"><input className={I} maxLength={160} value={f.tagline} onChange={set('tagline')} /></Field>
              <Field label="Top line on the bill · optional" hint="e.g. a blessing like || OM SAI ||"><input className={I} maxLength={60} value={f.bill_header} onChange={set('bill_header')} /></Field>
              <Field label="Address" className="sm:col-span-2"><input className={I} maxLength={255} value={f.address} onChange={set('address')} /></Field>
              <Field label="Phone on bill"><input className={cn(I, 'tnum')} type="tel" maxLength={20} value={f.phone1} onChange={set('phone1')} /></Field>
              <Field label="Phone 2 · optional"><input className={cn(I, 'tnum')} type="tel" maxLength={20} value={f.phone2} onChange={set('phone2')} /></Field>
            </div>
          </SettingsSection>

          <SettingsSection id="bill" icon={<FileText />} tone="soil" title="Bill details" subtitle="Printed at the bottom of the A4 bill.">
            <Field label="Terms & conditions" hint={`One per line · ${terms} ${terms === 1 ? 'line' : 'lines'} on the bill`}>
              <textarea className="input min-h-[120px] rounded-xl py-2.5 leading-relaxed" rows={5} maxLength={2000} value={f.terms} onChange={set('terms')} />
            </Field>
            <Field label="Jurisdiction city" hint={f.jurisdiction.trim() ? `Prints: "All disputes subject to ${f.jurisdiction.trim()} jurisdiction."` : 'The court city printed on the A4 bill.'}>
              <input className={cn(I, 'sm:max-w-sm')} maxLength={80} value={f.jurisdiction} onChange={set('jurisdiction')} />
            </Field>
          </SettingsSection>

          <SettingsSection id="login" icon={<KeyRound />} tone="ok" title="Login" subtitle="Owner and staff log in with this email and password on every phone and computer.">
            <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line-soft">
              <AccountRow icon={<Mail />} label="Email" value={account.data ? account.data.email || 'Not set' : '…'}
                onChange={() => openDialog(<ChangeEmailDialog current={account.data?.email || ''} />)} />
              <AccountRow icon={<Smartphone />} label="Mobile" value={account.data?.phone ? prettyPhone(account.data.phone) : '…'} mono
                onChange={() => openDialog(<ChangePhoneDialog current={(account.data?.phone || '').replace(/\D/g, '')} />)} />
              <AccountRow icon={<KeyRound />} label="Password" value="••••••••" onChange={() => openDialog(<ChangePasswordDialog />)} />
            </ul>
          </SettingsSection>

          <SettingsSection id="backup" icon={<DatabaseBackup />} tone="warn" title="Backup" subtitle="Hostinger keeps daily backups. Download your own copy every week too.">
            <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-[#FBF5EA] p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-[#9A5B2E]" aria-hidden><ShieldCheck className="size-5" /></span>
              <p className="min-w-0 flex-1 text-[13px] text-ink-2"><b className="text-ink">Keep the file private.</b> It holds all your bills, customers and products.</p>
              <button type="button" onClick={() => { download('backup'); toast('Backup downloading…'); }}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-brand-800 bg-white px-5 text-[13.5px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50 max-sm:w-full max-sm:justify-center">
                <Download className="size-4" aria-hidden /> Download backup
              </button>
            </div>
          </SettingsSection>
        </div>
      </div>

      {/* save bar: only while there are unsaved changes */}
      {dirty && (
        <div role="region" aria-label="Unsaved changes" className="chart-tip sticky bottom-3 z-20 mx-auto flex w-full max-w-[640px] flex-wrap items-center gap-3 rounded-full bg-[#0B3F2B] py-2 pl-5 pr-2 text-white shadow-[0_18px_40px_rgba(11,63,43,.35)] max-sm:rounded-[24px] max-sm:p-3">
          <span className="size-2 rounded-full bg-[#E8A33D]" aria-hidden />
          <p className="min-w-0 flex-1 text-[13.5px] font-medium">You have unsaved changes</p>
          <button type="button" onClick={discard} className="h-10 cursor-pointer rounded-full px-4 text-[13.5px] font-semibold text-white/80 transition-colors duration-150 hover:text-white">Discard</button>
          <button type="button" onClick={save} disabled={busy}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-white px-5 text-[13.5px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50 disabled:opacity-60">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save changes
          </button>
        </div>
      )}
    </div>
  );
}

const SECTIONS = [
  { id: 'plan', label: 'Subscription', icon: Crown, fields: [] },
  { id: 'shop', label: 'Shop details', icon: Store, fields: ['shop_name', 'tagline', 'bill_header', 'address', 'phone1', 'phone2'] },
  { id: 'bill', label: 'Bill details', icon: FileText, fields: ['terms', 'jurisdiction'] },
  { id: 'login', label: 'Login', icon: KeyRound, fields: [] },
  { id: 'backup', label: 'Backup', icon: DatabaseBackup, fields: [] },
] satisfies { id: string; label: string; icon: unknown; fields: TextField[] }[];

/** The section nearest the top of the scrolling panel (for the side menu) */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const root = document.getElementById('main');
    if (!root) return;
    const pick = () => {
      const top = root.getBoundingClientRect().top + 120;
      let cur = ids[0];
      for (const id of ids) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top <= top) cur = id; }
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) cur = ids[ids.length - 1];
      setActive(cur);
    };
    pick();
    root.addEventListener('scroll', pick, { passive: true });
    return () => root.removeEventListener('scroll', pick);
  }, [ids.join()]);   // eslint-disable-line react-hooks/exhaustive-deps
  return active;
}

function AccountRow({ icon, label, value, mono, onChange }: { icon: ReactNode; label: string; value: string; mono?: boolean; onChange: () => void }) {
  return (
    <li className="flex items-center gap-3.5 px-4 py-3.5 transition-colors duration-150 hover:bg-soft">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-soft text-ink-2 [&>svg]:size-[18px]">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium text-ink-3">{label}</div>
        <div className={cn('truncate text-[14.5px] font-bold text-ink', mono && 'tnum')}>{value}</div>
      </div>
      <button type="button" onClick={onChange} aria-label={`Change ${label.toLowerCase()}`}
        className="inline-flex h-10 shrink-0 cursor-pointer items-center rounded-full border border-brand-700/60 px-4 text-[13px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50">
        Change
      </button>
    </li>
  );
}
