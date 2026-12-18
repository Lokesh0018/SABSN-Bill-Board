import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ChevronLeft, LayoutGrid, Search, SquarePlus, type LucideIcon } from 'lucide-react';
import { useSession } from '@/stores/session';
import { ShopMark } from '@/features/print/ShopMark';
import { MONTHS, WEEKDAYS } from '@/lib/format';
import { MORE_ROUTES, NAV, NAV_SETTINGS } from '../nav';

/** The section the URL belongs to (longest matching nav entry), for the phone title. */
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
 * Top bar. Desktop: search (bills, customers, phones) on the left; today's date and the
 * person logged in on the right. Phone: back / logo + the section name + the date.
 */
export function Topbar() {
  const settings = useSession(s => s.settings);
  const user = useSession(s => s.user);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const now = useNow();
  const section = useSection(pathname);
  const [q, setQ] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const back = pathname !== '/' && pathname !== '/more';
  const goBack = () => navigate(MORE_ROUTES.includes(pathname) && matchMedia('(max-width: 767px)').matches ? '/more' : '/');
  const time = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const dateShort = `${WEEKDAYS[now.getDay()]}, ${String(now.getDate()).padStart(2, '0')} ${MONTHS[now.getMonth()]}`;
  const owner = user?.role === 'owner';
  const search = () => { const t = q.trim(); navigate(t ? `/bills?q=${encodeURIComponent(t)}` : '/bills'); setQ(''); };

  return (
    <header className="z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-3 backdrop-blur-md md:h-[76px] md:rounded-[28px] md:border-0 md:bg-panel md:px-5 md:backdrop-blur-none">
      {/* phone: back or logo + section */}
      {back ? (
        <button onClick={goBack} aria-label="Back" className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-ink-2 transition-colors duration-200 hover:bg-line-soft md:hidden">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
      ) : <div className="md:hidden"><ShopMark settings={settings} size="sm" /></div>}
      <span className="min-w-0 flex-1 truncate text-[16px] font-extrabold text-ink md:hidden">{section.label}</span>

      {/* desktop: search */}
      <form role="search" className="relative hidden min-w-0 max-w-[420px] flex-1 md:block" onSubmit={e => { e.preventDefault(); search(); }}>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
        <input ref={searchInputRef} type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search bills" placeholder="Search bills, customers or phone…"
          className="h-12 w-full rounded-full border-0 bg-white pl-11 pr-20 text-[14px] text-ink shadow-[0_1px_2px_rgba(16,40,28,.06)] ring-1 ring-line-soft outline-none placeholder:text-ink-3/80 focus:ring-2 focus:ring-brand-700/40" />
        <kbd aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-3 lg:inline-block">
          Ctrl K
        </kbd>
      </form>
      <span className="hidden flex-1 md:block" />

      {/* right side */}
      <div className="flex shrink-0 items-center gap-2 md:gap-3">
        <span className="text-[12.5px] font-semibold text-ink-2 md:hidden">{String(now.getDate()).padStart(2, '0')} {MONTHS[now.getMonth()]}</span>
        <div className="hidden items-center gap-2.5 md:flex">
          {pathname !== '/bill' && (
            <Link to="/bill" aria-label="New bill" title="New bill"
              className="grid size-11 place-items-center rounded-full bg-brand-800 text-white transition-colors duration-150 hover:bg-brand-700 lg:hidden">
              <SquarePlus className="size-[18px]" aria-hidden />
            </Link>
          )}
          <div className="hidden text-right leading-tight xl:block" aria-label={`Today ${dateShort}, ${time}`}>
            <div className="text-[13px] font-bold text-ink">{dateShort}</div>
            <div className="tnum text-[12px] text-ink-3">{time}</div>
          </div>
          <span aria-hidden className="mx-1 hidden h-8 w-px bg-line xl:block" />
          <div className="flex items-center gap-3">
            <span aria-hidden className="grid size-11 place-items-center rounded-full bg-gradient-to-br from-leaf-400 to-brand-600 text-[15px] font-bold text-white">
              {(user?.name || '?').charAt(0).toUpperCase()}
            </span>
            <div className="hidden min-w-0 leading-tight lg:block">
              <div className="max-w-[160px] truncate text-[14px] font-bold text-ink">{user?.name}</div>
              <div className="max-w-[160px] truncate text-[12px] text-ink-3">{owner ? 'Owner' : 'Staff'} · {settings.shop_name}</div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
