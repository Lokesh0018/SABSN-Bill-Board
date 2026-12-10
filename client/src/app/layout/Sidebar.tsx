import { NavLink, useNavigate } from 'react-router';
import { LogOut, Plus } from 'lucide-react';
import { NAV, NAV_SETTINGS, type NavItem } from '../nav';
import { useBadges } from '../useBadges';
import { useIsOwner, useSession } from '@/stores/session';
import { ShopMark } from '@/features/print/ShopMark';
import { cn } from '@/lib/cn';
import { confirmLogout } from './LogoutDialog';
import type { Badges } from '@/types/api';

/** One menu row: grey icon + label; the open page is bold ink with a green bar at the panel's left edge. */
function Item({ item, badges }: { item: NavItem; badges?: Badges }) {
  const n = badges && item.badge ? item.badge(badges) : 0;
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'}
      className={({ isActive }) => cn(
        'group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-[14px] transition-colors duration-150 [@media(max-height:860px)]:min-h-10 [@media(max-height:720px)]:min-h-9',
        'md:flex-col md:justify-center md:gap-1 md:px-1 md:py-2 md:text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-[14px]',
        isActive ? 'font-bold text-ink' : 'font-medium text-ink-3 hover:bg-white hover:text-ink',
      )}>
      {({ isActive }) => (
        <>
          {isActive && <span aria-hidden className="absolute -left-3 top-1.5 bottom-1.5 w-1.5 rounded-r-full bg-brand-700 md:-left-2.5 lg:-left-4" />}
          <Icon className={cn('size-[19px] shrink-0', isActive ? 'text-brand-700' : 'text-ink-3 group-hover:text-ink-2')} strokeWidth={isActive ? 2.2 : 1.9} />
          <span className="truncate">{item.label}</span>
          {n > 0 && (
            <b className="ml-auto grid h-5 min-w-6 place-items-center rounded-md bg-brand-800 px-1.5 text-[10.5px] font-bold text-white md:absolute md:right-1 md:top-1 md:ml-0 lg:static lg:ml-auto">
              {n > 99 ? '99+' : n}
            </b>
          )}
        </>
      )}
    </NavLink>
  );
}

const Group = ({ label }: { label: string }) => (
  <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[.14em] text-ink-3/80 md:hidden lg:block [@media(max-height:860px)]:pt-2.5 [@media(max-height:720px)]:pb-0.5 [@media(max-height:720px)]:pt-1.5">{label}</div>
);

export function Sidebar() {
  const owner = useIsOwner();
  const settings = useSession(s => s.settings);
  const badges = useBadges();
  const navigate = useNavigate();
  const items = NAV.filter(i => !i.ownerOnly || owner);

  return (
    <aside className="hidden w-[88px] shrink-0 flex-col rounded-[28px] bg-panel md:flex lg:w-[248px]">
      {/* shop */}
      <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-5 md:justify-center lg:justify-start lg:px-6 [@media(max-height:860px)]:pt-4 [@media(max-height:720px)]:pb-1 [@media(max-height:720px)]:pt-3">
        <ShopMark settings={settings} size="md" />
        <div className="hidden min-w-0 lg:block">
          <div className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink">{settings.shop_name || 'SABSN Billing'}</div>
          <div className="text-[11.5px] font-medium text-ink-3">Billing</div>
        </div>
      </div>

      {/* fits the screen height (rows tighten on short screens), so the menu never scrolls */}
      <nav className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 lg:px-4" aria-label="Main">
        <Group label="Menu" />
        <div className="flex flex-col gap-0.5">{items.map(i => <Item key={i.to} item={i} badges={badges} />)}</div>
        <Group label="General" />
        <div className="flex flex-col gap-0.5">
          {owner && <Item item={NAV_SETTINGS} />}
          <button type="button" onClick={confirmLogout}
            className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-[14px] font-medium text-ink-3 transition-colors duration-150 hover:bg-white hover:text-danger [@media(max-height:860px)]:min-h-10 [@media(max-height:720px)]:min-h-9
              md:flex-col md:justify-center md:gap-1 md:px-1 md:text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-[14px]">
            <LogOut className="size-[19px] shrink-0" strokeWidth={1.9} aria-hidden />
            <span>Log out</span>
          </button>
        </div>
        <span className="flex-1" />
      </nav>

      {/* New Bill card (dark green, like the reference's app card) */}
      <div className="m-3 hidden shrink-0 overflow-hidden rounded-[22px] bg-[radial-gradient(120%_90%_at_100%_0%,#1F7A4D_0%,#0B3F2B_55%,#06281B_100%)] p-4 text-white lg:block [@media(max-height:720px)]:p-3 [@media(max-height:600px)]:!hidden">
        <div className="relative">
          <svg aria-hidden className="pointer-events-none absolute -right-6 -top-6 size-32 opacity-25" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1">
            {[14, 22, 30, 38, 46].map(r => <circle key={r} cx="80" cy="20" r={r} />)}
          </svg>
          <div className="[@media(max-height:720px)]:hidden">
            <span className="grid size-8 place-items-center rounded-full bg-white/15"><Plus className="size-4" aria-hidden /></span>
            <b className="mt-3 block text-[16px] leading-tight">Make a new bill</b>
            <span className="mt-1 block text-[12px] text-white/70">Customer, products and payment in one screen.</span>
          </div>
          <button type="button" onClick={() => navigate('/bill')}
            className="mt-3 h-10 w-full cursor-pointer rounded-full bg-[#2E8A5B] text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#349a66] [@media(max-height:720px)]:mt-0">
            New Bill
          </button>
        </div>
      </div>
    </aside>
  );
}
