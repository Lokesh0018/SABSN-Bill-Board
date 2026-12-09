import type { ReactNode } from 'react';
import { BadgeCheck, Flower2, ReceiptText, Sprout } from 'lucide-react';
import { cn } from '@/lib/cn';
import { BRAND, LOGO, LOGO_ALT } from '@/lib/logo';

/** One leaf (stem at the bottom). Drawn as one shape so it scales cleanly at any size. */
function Leaf({ className, vein = true }: { className?: string; vein?: boolean }) {
  return (
    <svg viewBox="0 0 100 160" aria-hidden className={className}>
      <path d="M50 158C49 128 18 112 12 78 6 42 30 14 50 2c20 12 44 40 38 76-6 34-37 50-38 80Z" fill="currentColor" />
      {vein && <path d="M50 152V20M50 60l-18-14M50 84l-24-18M50 108l-20-16M50 72l18-14M50 96l22-18M50 120l16-14" stroke="rgba(255,255,255,.18)" strokeWidth="2" fill="none" strokeLinecap="round" />}
    </svg>
  );
}

/** Soft leaves growing in from the corners of the green panel. */
function Foliage() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <Leaf className="absolute -left-10 -bottom-16 h-[340px] rotate-[28deg] text-leaf-500/25" />
      <Leaf className="absolute left-24 -bottom-24 h-[300px] -rotate-[14deg] text-brand-500/40" />
      <Leaf className="absolute -left-4 bottom-40 h-[150px] rotate-[62deg] text-leaf-400/20" vein={false} />
      <Leaf className="absolute -right-12 -top-10 h-[280px] rotate-[200deg] text-leaf-500/20" />
      <Leaf className="absolute right-20 -top-20 h-[220px] rotate-[160deg] text-brand-500/35" vein={false} />
      <div className="absolute -right-40 bottom-10 size-[420px] rounded-full bg-leaf-500/10 blur-3xl" />
      <div className="absolute -left-20 top-10 size-[300px] rounded-full bg-brand-400/20 blur-3xl" />
    </div>
  );
}

const FEATURES: [typeof ReceiptText, string][] = [
  [ReceiptText, 'Bills printed on your own letterhead'],
  [Sprout, 'Plants, pots and supplies in one list'],
  [Flower2, 'Pay-later customers and daily sales'],
  [BadgeCheck, 'GST returns ready for your CA'],
];

/**
 * Split screen: the nursery's green brand panel (desktop) + the form card.
 * On phones: a short brand header over the card, on the same green background.
 */
type CardSize = 'sm' | 'md' | 'xl';
const CARD: Record<CardSize, string> = { sm: 'max-w-[420px]', md: 'max-w-[740px]', xl: 'max-w-[980px]' };

export function AuthLayout({ children, wide, size }: { children: ReactNode; wide?: boolean; size?: CardSize }) {
  const card = size || (wide ? 'xl' : 'sm');
  return (
    <div className={cn('relative min-h-dvh overflow-hidden lg:grid',
      card === 'sm' ? 'lg:grid-cols-[1.05fr_1fr]' : 'lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]',
      'bg-[radial-gradient(1000px_600px_at_10%_0%,#187A53_0%,transparent_60%),linear-gradient(160deg,#055A3E_0%,#044634_55%,#022E21_100%)]')}>
      <Foliage />

      {/* brand panel (desktop) */}
      <section className="relative hidden flex-col justify-between p-10 text-white lg:flex xl:p-14">
        <div className="flex items-center gap-3">
          <img src={LOGO.md} alt="" className="size-11 rounded-full bg-white object-contain ring-2 ring-white/20" />
          <span className="font-display text-[19px] font-extrabold tracking-[.06em]">{BRAND.short}</span>
        </div>
        <div className="max-w-[460px]">
          <img src={LOGO.lg} alt={LOGO_ALT} width={132} height={132}
            className="mb-7 size-[132px] rounded-full bg-white object-contain p-1 shadow-[0_20px_60px_rgba(0,0,0,.35)] ring-4 ring-leaf-400/40" />
          <h2 className="font-display text-[40px] font-extrabold leading-[1.02] xl:text-[46px]">
            {BRAND.name.replace(/ Nursery$/, '')}<br /><span className="text-leaf-400">Nursery</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/75">{BRAND.lines[0]}.<br />{BRAND.lines[1]}.</p>
          <ul className="mt-8 grid gap-3 text-[14px] text-white/90">
            {FEATURES.map(([Icon, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-leaf-500/20 text-leaf-300 ring-1 ring-leaf-400/30"><Icon className="size-4" /></span>{t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[12px] text-white/45">{BRAND.place}</p>
      </section>

      {/* form */}
      <section className="relative flex min-h-dvh flex-col items-center justify-center gap-5 p-4 py-8 lg:min-h-0">
        <div className="flex flex-col items-center text-center text-white lg:hidden">
          <img src={LOGO.md} alt={LOGO_ALT} width={72} height={72} className="size-[72px] rounded-full bg-white object-contain shadow-lg shadow-black/30 ring-4 ring-leaf-400/40" />
          <div className="mt-3 font-display text-[21px] font-extrabold leading-tight">{BRAND.name}</div>
          <div className="text-[12.5px] text-white/65">{BRAND.lines[0]}</div>
        </div>
        <div className={cn('w-full rounded-[28px] bg-surface p-6 shadow-pop sm:p-8', CARD[card])}>{children}</div>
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

/** New shop: licence key → set your login → start billing */
export function AuthSteps({ current, className }: { current: 1 | 2 | 3; className?: string }) {
  const steps = ['Licence key', 'Your login', 'Start billing'];
  return (
    <ol className={cn('flex items-center gap-2 text-[12px] font-semibold', className)} aria-label={`Step ${current} of 3`}>
      {steps.map((t, i) => {
        const n = i + 1, done = n < current, on = n === current;
        return (
          <li key={t} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className={cn('h-px w-5', done || on ? 'bg-brand-400' : 'bg-line')} />}
            <span className={cn('grid size-5 place-items-center rounded-full text-[11px] font-extrabold',
              done ? 'bg-brand-700 text-white' : on ? 'bg-leaf-500 text-brand-900' : 'bg-line-soft text-ink-3')}>{done ? '✓' : n}</span>
            <span className={cn(on ? 'text-ink' : 'text-ink-3', !on && 'max-sm:hidden')}>{t}</span>
          </li>
        );
      })}
    </ol>
  );
}
