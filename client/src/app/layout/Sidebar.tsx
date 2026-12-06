import { NavLink } from 'react-router';
import { LogOut } from 'lucide-react';
import { NAV, NAV_SETTINGS, type NavItem } from '../nav';
import { useBadges } from '../useBadges';
import { useIsOwner, useSession } from '@/stores/session';
import { ShopMark } from '@/features/print/ShopMark';
import { cn } from '@/lib/cn';
import type { Badges } from '@/types/api';

function Item({ item, badges }: { item: NavItem; badges?: Badges }) {
  const n = badges && item.badge ? item.badge(badges) : 0;
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === '/'}
      className={({ isActive }) => cn(
        'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition',
        'md:flex-col md:gap-1 md:px-1 md:py-2 md:text-[10.5px] lg:flex-row lg:gap-3 lg:px-3 lg:py-2.5 lg:text-[13.5px]',
        isActive ? 'bg-white/12 text-white' : 'text-white/65 hover:bg-white/6 hover:text-white',
      )}>
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-saffron-400 md:hidden lg:block" />}
          <Icon className="size-[19px] shrink-0" strokeWidth={1.9} />
          <span className="truncate">{item.label}</span>
          {n > 0 && (
            <b className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-saffron-500 px-1.5 text-[10.5px] font-bold text-white md:absolute md:right-1 md:top-1 md:ml-0 lg:static lg:ml-auto">
              {n > 99 ? '99+' : n}
            </b>
          )}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar() {
  const owner = useIsOwner();
  const settings = useSession(s => s.settings);
  const user = useSession(s => s.user);
  const logout = useSession(s => s.logout);
  const badges = useBadges();
  const items = NAV.filter(i => !i.ownerOnly || owner);

  return (
    <aside className="hidden w-[84px] shrink-0 flex-col bg-gradient-to-b from-brand-800 to-brand-900 text-white md:flex lg:w-[236px]">
      <div className="flex items-center gap-3 px-4 pt-5 pb-4 md:justify-center lg:justify-start">
        <ShopMark settings={settings} size="md" />
        <div className="hidden min-w-0 lg:block">
          <div className="truncate font-display text-[17px] font-extrabold leading-tight tracking-wide">{settings.shop_name || 'SHM Billing'}</div>
          <div className="text-[11px] font-semibold uppercase tracking-[.14em] text-white/50">Billing</div>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2.5 no-scrollbar lg:px-3">
        {items.map(i => <Item key={i.to} item={i} badges={badges} />)}
        <span className="flex-1" />
        {owner && <Item item={NAV_SETTINGS} />}
      </nav>
      <div className="m-2.5 mt-2 rounded-2xl bg-black/15 p-2 lg:m-3 lg:p-3">
        <div className="hidden items-center gap-2.5 lg:flex">
          <div className="grid size-9 place-items-center rounded-full bg-white/12 text-[13px] font-bold">{(user?.name || '?').charAt(0).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{user?.name}</div>
            <div className="text-[11.5px] text-white/55">{owner ? 'Owner' : 'Staff'}</div>
          </div>
        </div>
        <button onClick={logout}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-[12.5px] font-semibold text-white/75 hover:bg-white/8 hover:text-white md:flex-col md:gap-1 md:text-[10.5px] lg:mt-2 lg:flex-row lg:text-[12.5px]">
          <LogOut className="size-4" /> Log out
        </button>
      </div>
    </aside>
  );
}
