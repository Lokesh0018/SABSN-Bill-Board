import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { CalendarDays, ChevronLeft, LayoutGrid, MapPin, SquarePlus, type LucideIcon } from 'lucide-react';
import { useSession } from '@/stores/session';
import { useOnline } from '@/hooks/useOnline';
import { ShopMark } from '@/features/print/ShopMark';
import { cn } from '@/lib/cn';
import { MONTHS, WEEKDAYS } from '@/lib/format';
import { MORE_ROUTES, NAV, NAV_SETTINGS } from '../nav';

/** The section the URL belongs to (longest matching nav entry), for the title on the left. */
function useSection(pathname: string): { label: string; icon: LucideIcon } {
  if (pathname === '/more') return { label: 'More', icon: LayoutGrid };
  const all = [...NAV, NAV_SETTINGS];
  const hit = all
    .filter(i => (i.to === '/' ? pathname === '/' : pathname === i.to || pathname.startsWith(i.to + '/')))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return hit ? { label: hit.label, icon: hit.icon } : { label: 'SABSN Billing', icon: LayoutGrid };
}

/** Wall clock that ticks on the minute (no per-second re-renders). */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: number;
    const tick = () => { setNow(new Date()); t = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50); };
    t = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => window.clearTimeout(t);
  }, []);
  return now;
}

/**
 * Top bar: where you are (section) + whose shop (name · location) on the left;
 * today's date + live time, connection status and a New Bill shortcut on the right.
 */
export function Topbar() {
  const settings = useSession(s => s.settings);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const online = useOnline();
  const now = useNow();
  const section = useSection(pathname);
  const back = pathname !== '/' && pathname !== '/more';
  const goBack = () => navigate(MORE_ROUTES.includes(pathname) && matchMedia('(max-width: 767px)').matches ? '/more' : '/');
  const time = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const dateShort = `${WEEKDAYS[now.getDay()]}, ${String(now.getDate()).padStart(2, '0')} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const Icon = section.icon;

  return (
    <header className="z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-surface/80 md:h-16 md:gap-4 md:px-6">
      {/* phone: back or logo */}
      {back ? (
        <button onClick={goBack} aria-label="Back" className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-ink-2 transition-colors duration-200 hover:bg-line-soft md:hidden">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
      ) : <div className="md:hidden"><ShopMark settings={settings} size="sm" /></div>}

      {/* section + shop */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 md:grid" aria-hidden><Icon className="size-[19px]" /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[16px] font-extrabold leading-tight text-ink md:text-[17px]">{section.label}</span>
            <span aria-hidden className="hidden h-4 w-px bg-line md:block" />
            <span className="hidden truncate font-display text-[15px] font-bold leading-tight text-brand-700 md:block">{settings.shop_name}</span>
          </div>
          {settings.address && (
            <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] text-ink-3" title={settings.address}>
              <MapPin className="size-3.5 shrink-0 text-leaf-600" aria-hidden />
              <span className="truncate">{settings.address}</span>
            </p>
          )}
        </div>
      </div>

      {/* right side */}
      <div className="flex shrink-0 items-center gap-2 md:gap-3">
        <span className={cn('hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold lg:inline-flex', online ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger')}
          role="status" aria-label={online ? 'Online' : 'Offline: reconnect to save bills'}>
          <i aria-hidden className={cn('size-2 rounded-full', online ? 'bg-ok' : 'bg-danger')} />{online ? 'Online' : 'Offline'}
        </span>
        <div className="flex items-center gap-2 rounded-xl border border-line bg-soft px-2.5 py-1.5 md:px-3" aria-label={`Today ${dateShort}, ${time}`}>
          <CalendarDays className="size-4 shrink-0 text-brand-600 max-sm:hidden" aria-hidden />
          <div className="text-right leading-tight">
            <div className="text-[12.5px] font-bold text-ink md:text-[13px]">
              <span className="max-sm:hidden">{dateShort}</span>
              <span className="sm:hidden">{String(now.getDate()).padStart(2, '0')} {MONTHS[now.getMonth()]}</span>
            </div>
            <div className="text-[11.5px] text-ink-3 tnum">{time}</div>
          </div>
        </div>
        {pathname !== '/bill' && (
          <Link to="/bill" aria-label="New bill"
            className="hidden h-10 cursor-pointer items-center gap-2 rounded-xl bg-brand-700 px-4 text-[13.5px] font-bold text-white shadow-sm transition-colors duration-200 hover:bg-brand-800 md:inline-flex">
            <SquarePlus className="size-4" aria-hidden /> New Bill
          </Link>
        )}
      </div>
    </header>
  );
}
