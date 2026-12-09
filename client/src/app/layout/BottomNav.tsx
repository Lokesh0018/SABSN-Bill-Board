import { NavLink, useLocation } from 'react-router';
import { LogOut } from 'lucide-react';
import { MORE_ROUTES, TABS } from '../nav';
import { useBadges } from '../useBadges';
import { useIsOwner, useSession } from '@/stores/session';
import { cn } from '@/lib/cn';

/** Phone navigation. Staff get Bill, Bills and Log out. */
export function BottomNav() {
  const owner = useIsOwner();
  const logout = useSession(s => s.logout);
  const badges = useBadges();
  const { pathname } = useLocation();
  const tabs = owner ? TABS : TABS.filter(t => t.to === '/bill' || t.to === '/bills');
  const tabCls = 'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold';

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex h-[calc(60px+env(safe-area-inset-bottom))] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      {tabs.map(t => {
        const n = badges && t.badge ? t.badge(badges) : 0;
        const active = t.to === '/more' ? MORE_ROUTES.includes(pathname) : t.to === '/' || t.to === '/bill' ? pathname === t.to : pathname.startsWith(t.to);
        return (
          <NavLink key={t.to} to={t.to} className={cn(tabCls, active ? 'text-brand-700' : 'text-ink-3')}>
            <span className={cn('grid h-7 w-12 place-items-center rounded-full transition', active && 'bg-brand-50')}>
              <t.icon className="size-5" strokeWidth={active ? 2.2 : 1.8} />
            </span>
            {t.label}
            {n > 0 && <b className="absolute right-[calc(50%-22px)] top-1 grid h-4 min-w-4 place-items-center rounded-full bg-leaf-500 px-1 text-[9.5px] text-brand-900">{n > 99 ? '99+' : n}</b>}
          </NavLink>
        );
      })}
      {!owner && (
        <button onClick={logout} className={cn(tabCls, 'text-ink-3')}>
          <span className="grid h-7 w-12 place-items-center"><LogOut className="size-5" /></span>Log out
        </button>
      )}
    </nav>
  );
}
