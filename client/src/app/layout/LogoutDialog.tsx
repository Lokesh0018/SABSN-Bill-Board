import { useState } from 'react';
import { Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { Modal } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';

/** Ask before logging out (sidebar, bottom bar and More page all use this). */
export const confirmLogout = () => openDialog(<LogoutDialog />);

function LogoutDialog() {
  const user = useSession(s => s.user);
  const shop = useSession(s => s.settings.shop_name);
  const logout = useSession(s => s.logout);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try { await logout(); } finally { closeDialog(); }
  };
  const name = user?.name || 'You';

  return (
    <Modal size="sm" onClose={() => { if (!busy) closeDialog(); }} locked={busy} bodyClassName="!p-0 !space-y-0">
      {/* green header with the person logging out */}
      <div className="relative overflow-hidden bg-[radial-gradient(120%_90%_at_100%_0%,#1F7A4D_0%,#0B3F2B_60%,#06281B_100%)] px-6 pb-14 pt-6 text-white">
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 400 160" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth=".8">
          {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M -20 ${90 + i * 10} C 120 ${50 + i * 12}, 240 ${150 - i * 6}, 420 ${60 + i * 12}`} />)}
        </svg>
        <div className="relative flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-full bg-white/15 ring-1 ring-white/25" aria-hidden><LogOut className="size-5" /></span>
          <div className="min-w-0">
            <h3 id="logout-title" className="text-[20px] font-bold leading-tight tracking-tight">Log out?</h3>
            <p className="text-[12.5px] text-white/70">You'll go back to the login screen.</p>
          </div>
        </div>
      </div>

      <div className="relative -mt-9 px-5 pb-5">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[0_10px_30px_rgba(16,40,28,.12)] ring-1 ring-line-soft">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-leaf-400 to-brand-600 text-[15px] font-bold text-white">
            {name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[14.5px] text-ink">{name}</b>
            <span className="block truncate text-[12px] text-ink-3">{user?.role === 'owner' ? 'Owner' : 'Staff'}{shop ? ` · ${shop}` : ''}</span>
          </div>
          <span className="flex items-center gap-1.5 rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[11px] font-semibold text-brand-800">
            <i className="size-1.5 rounded-full bg-ok" aria-hidden />Logged in
          </span>
        </div>

        <p className="mt-4 flex items-start gap-2.5 rounded-2xl bg-[#F5F7F3] px-3.5 py-3 text-[12.5px] text-ink-2">
          <ShieldCheck className="mt-px size-4 shrink-0 text-brand-700" aria-hidden />
          <span>Saved bills, products and customers stay safe. Log in again with your email and password.</span>
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button type="button" data-autofocus onClick={() => closeDialog()} disabled={busy}
            className="h-12 cursor-pointer rounded-full border border-line bg-white text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-soft disabled:opacity-50">
            Stay logged in
          </button>
          <button type="button" onClick={go} disabled={busy}
            className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#D93F3F] text-[14px] font-semibold text-white shadow-[0_8px_18px_rgba(217,63,63,.28)] transition-[filter] duration-150 hover:brightness-110 disabled:opacity-70">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LogOut className="size-4" aria-hidden />}
            {busy ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
