import type { ReactNode } from 'react';
import { BadgeCheck, Printer, ReceiptText, Smartphone } from 'lucide-react';
import { cn } from '@/lib/cn';
import { LOGO, LOGO_ALT } from '@/lib/logo';

/** Split screen: brand panel (desktop) + form card. On phones only the card, on the brand background. */
export function AuthLayout({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-dvh bg-[radial-gradient(1100px_600px_at_15%_0%,#187A53_0%,transparent_60%),radial-gradient(700px_500px_at_100%_100%,rgba(136,187,85,.25)_0%,transparent_60%),linear-gradient(160deg,#055A3E_0%,#044634_55%,#022E21_100%)] lg:grid lg:grid-cols-[1.05fr_1fr]">
      <section className="hidden flex-col justify-between p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <img src={LOGO.md} alt={LOGO_ALT} className="size-12 rounded-full bg-white object-contain" />
          <span className="font-display text-[20px] font-extrabold tracking-wide">SHM Billing</span>
        </div>
        <div className="max-w-md">
          <h2 className="font-display text-[40px] font-extrabold leading-[1.05]">Bills in seconds.<br /><span className="text-leaf-400">GST without the headache.</span></h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">One app for your counter, your phone and your CA. Print A4 bills and 3-inch receipts, track pay-later customers and file GST on time.</p>
          <ul className="mt-8 grid gap-3 text-[14px] text-white/85">
            {[[ReceiptText, 'Bill of Supply, Tax Invoice or simple bill'], [Printer, 'A4 printer + 3-inch receipt printer'], [Smartphone, 'Works on every phone and computer'], [BadgeCheck, 'CMP-08, GSTR-4 and the CA pack, ready']].map(([Icon, t], i) => {
              const I = Icon as typeof ReceiptText;
              return <li key={i} className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-white/10"><I className="size-4" /></span>{t as string}</li>;
            })}
          </ul>
        </div>
        <p className="text-[12px] text-white/40">© SHM Technologies</p>
      </section>
      <section className="flex min-h-dvh items-center justify-center p-4 lg:min-h-0">
        <div className={cn('w-full rounded-3xl bg-surface p-6 shadow-pop sm:p-8', wide ? 'max-w-[980px]' : 'max-w-[400px]')}>{children}</div>
      </section>
    </div>
  );
}

export function AuthHeader({ icon, title, subtitle, plain }: { icon: ReactNode; title: ReactNode; subtitle?: ReactNode; plain?: boolean }) {
  return (
    <div className="mb-5 text-center">
      {plain ? <div className="mx-auto mb-3 flex justify-center">{icon}</div>
        : <div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-leaf-300 to-leaf-500 text-[28px] text-brand-800 shadow-lg shadow-leaf-500/30">{icon}</div>}
      <h1 className="font-display text-[24px] font-extrabold leading-tight text-brand-700">{title}</h1>
      {subtitle && <p className="mt-1 text-[13.5px] text-ink-3">{subtitle}</p>}
    </div>
  );
}
