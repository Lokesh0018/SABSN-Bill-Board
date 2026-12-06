import type { ReactNode } from 'react';
import { BadgeCheck, Printer, ReceiptText, Smartphone } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Split screen: brand panel (desktop) + form card. On phones only the card, on the brand background. */
export function AuthLayout({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-dvh bg-[radial-gradient(1100px_600px_at_15%_0%,#8E2635_0%,transparent_60%),linear-gradient(160deg,#7A1F2B_0%,#5A1520_55%,#2E0910_100%)] lg:grid lg:grid-cols-[1.05fr_1fr]">
      <section className="hidden flex-col justify-between p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-marigold-400 to-saffron-500 font-extrabold text-brand-800">S</div>
          <span className="font-display text-[20px] font-extrabold tracking-wide">SHM Billing</span>
        </div>
        <div className="max-w-md">
          <h2 className="font-display text-[40px] font-extrabold leading-[1.05]">Bills in seconds.<br /><span className="text-marigold-400">GST without the headache.</span></h2>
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

export function AuthHeader({ icon, title, subtitle }: { icon: ReactNode; title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="mb-5 text-center">
      <div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-marigold-400 to-saffron-500 text-[28px] text-brand-800 shadow-lg shadow-saffron-500/30">{icon}</div>
      <h1 className="font-display text-[24px] font-extrabold leading-tight text-brand-700">{title}</h1>
      {subtitle && <p className="mt-1 text-[13.5px] text-ink-3">{subtitle}</p>}
    </div>
  );
}
