import type { ReactNode } from 'react';
import { ArrowUpRight, BadgeCheck, Flower2, ReceiptText, Sprout } from 'lucide-react';
import { cn } from '@/lib/cn';
import { BRAND, LOGO_ALT, LOGO_IMG } from '@/lib/logo';

const FEATURES: [typeof ReceiptText, string][] = [
  [ReceiptText, 'Bills on your own letterhead, PDF and WhatsApp'],
  [Sprout, 'Plants, pots and supplies in one list'],
  [Flower2, 'Pay later customers and daily sales'],
  [BadgeCheck, 'Your GST number printed on every bill'],
];

/** Public pages served by the server (server/src/pages.js): full page loads, not app screens */
const PUBLIC_LINKS: [string, string][] = [
  ['/pricing', 'Pricing'], ['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/refund', 'Refunds'], ['/shipping', 'Delivery'], ['/contact', 'Contact'], ['/admin', 'Admin'],
];

/** Decorative mini dashboard on the green panel (shapes only, no real numbers) */
function Preview() {
  const bars = [46, 70, 58, 92, 40, 64, 80];
  return (
    <div aria-hidden className="pointer-events-none mt-10 grid max-w-[460px] grid-cols-[1fr_1.25fr] gap-3">
      <div className="rounded-[22px] bg-white/95 p-4 text-ink shadow-[0_18px_40px_rgba(0,0,0,.25)]">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold">Today's sales</span>
          <span className="grid size-7 place-items-center rounded-full border border-ink/60"><ArrowUpRight className="size-3.5" /></span>
        </div>
        <div className="mt-4 h-6 w-24 rounded-full bg-brand-800" />
        <div className="mt-2.5 h-2 w-28 rounded-full bg-ok/30" />
      </div>
      <div className="flex items-end gap-1.5 rounded-[22px] bg-white/10 p-4 ring-1 ring-white/15">
        {bars.map((h, i) => (
          <span key={i} className="flex-1 rounded-full" style={{
            height: `${h}%`, minHeight: 18,
            background: i === 3 ? '#E8F5EC' : i % 3 === 1 ? 'repeating-linear-gradient(135deg,rgba(255,255,255,.55) 0 2px,transparent 2px 6px)' : 'rgba(143,211,168,.75)',
            outline: i % 3 === 1 ? '1px solid rgba(255,255,255,.35)' : undefined,
          }} />
        ))}
      </div>
    </div>
  );
}

/**
 * Login / first-time setup in the app's look: grey frame, a dark-green brand panel (desktop) and a light panel with
 * the white form card. Phones: a short brand header above the card.
 */
type CardSize = 'sm' | 'md' | 'xl';
const CARD: Record<CardSize, string> = { sm: 'max-w-[440px]', md: 'max-w-[740px]', xl: 'max-w-[980px]' };

export function AuthLayout({ children, wide, size }: { children: ReactNode; wide?: boolean; size?: CardSize }) {
  const card = size || (wide ? 'xl' : 'sm');
  return (
    <div className={cn('min-h-dvh bg-panel lg:grid lg:gap-3 lg:bg-frame lg:p-3',
      card === 'sm' ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,.75fr)_minmax(0,1.25fr)]')}>
      {/* brand panel (desktop) */}
      <section className="relative hidden flex-col overflow-hidden rounded-[28px] bg-hero-deep p-10 text-white lg:flex xl:p-14">
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 600 800" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth="1">
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M -40 ${520 + i * 18} C 160 ${420 + i * 20}, 340 ${760 - i * 10}, 640 ${440 + i * 22}`} />)}
        </svg>
        <div className="relative flex items-center gap-3">
          <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="44px" alt="" className="size-11 rounded-full bg-white object-contain" />
          <div className="leading-tight">
            <div className="text-[16px] font-bold">{BRAND.short}</div>
            <div className="text-[12px] text-white/60">Billing</div>
          </div>
        </div>
        <div className="relative mt-auto">
          <h2 className="max-w-[520px] text-[38px] font-bold leading-[1.08] tracking-tight xl:text-[44px]">{BRAND.name}</h2>
          <p className="mt-3 max-w-[460px] text-[15px] leading-relaxed text-white/70">{BRAND.lines[0]}. {BRAND.lines[1]}.</p>
          <ul className="mt-7 grid gap-2.5 text-[14px] text-white/90">
            {FEATURES.map(([Icon, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/12 ring-1 ring-white/20"><Icon className="size-4" /></span>{t}
              </li>
            ))}
          </ul>
          <Preview />
        </div>
        <p className="relative mt-10 text-[12px] text-white/45">{BRAND.place}</p>
      </section>

      {/* form panel */}
      <section className="flex min-h-dvh flex-col items-center justify-center gap-6 p-4 py-8 lg:min-h-0 lg:rounded-[28px] lg:bg-panel">
        <div className="flex flex-col items-center text-center lg:hidden">
          <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="72px" alt={LOGO_ALT} width={72} height={72} className="size-[72px] rounded-full bg-white object-contain shadow-[0_10px_30px_rgba(11,63,43,.2)]" />
          <div className="mt-3 text-[20px] font-bold leading-tight tracking-tight text-ink">{BRAND.name}</div>
          <div className="text-[12.5px] text-ink-3">{BRAND.lines[0]}</div>
        </div>
        <div className={cn('w-full rounded-[28px] bg-white p-6 shadow-[0_1px_2px_rgba(16,40,28,.04),0_20px_50px_rgba(16,40,28,.08)] sm:p-9', CARD[card])}>{children}</div>
        <footer className="text-center text-[12px] text-ink-3">
          <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1">
            {PUBLIC_LINKS.map(([href, t]) => <a key={href} href={href} className="underline-offset-2 hover:text-ink hover:underline">{t}</a>)}
          </nav>
          <p className="mt-1.5">© {new Date().getFullYear()} {BRAND.name} · SABSN Billing by SHM Technologies</p>
        </footer>
      </section>
    </div>
  );
}

export function AuthHeader({ icon, title, subtitle, plain }: { icon: ReactNode; title: ReactNode; subtitle?: ReactNode; plain?: boolean }) {
  return (
    <div className="mb-6 text-center">
      {plain ? <div className="mx-auto mb-3 flex justify-center">{icon}</div>
        : <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-cta text-[24px] text-white shadow-[0_10px_24px_rgba(11,63,43,.25)]">{icon}</div>}
      <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink">{title}</h1>
      {subtitle && <p className="mt-1.5 text-[14px] text-ink-3">{subtitle}</p>}
    </div>
  );
}
