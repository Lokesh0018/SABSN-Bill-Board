import { useLocation, useNavigate } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { useIsOwner, useSession } from '@/stores/session';
import { ShopMark } from '@/features/print/ShopMark';
import { MORE_ROUTES } from '../nav';

export function Topbar() {
  const settings = useSession(s => s.settings);
  const user = useSession(s => s.user);
  const owner = useIsOwner();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const now = new Date();
  const back = pathname !== '/' && pathname !== '/more';
  const goBack = () => navigate(MORE_ROUTES.includes(pathname) && matchMedia('(max-width: 767px)').matches ? '/more' : '/');

  return (
    <header className="z-10 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/95 px-3 backdrop-blur md:h-[60px] md:px-6">
      {back && (
        <button onClick={goBack} aria-label="Back" className="grid size-9 place-items-center rounded-xl text-ink-2 hover:bg-line-soft md:hidden">
          <ChevronLeft className="size-5" />
        </button>
      )}
      <div className={back ? 'hidden' : 'md:hidden'}><ShopMark settings={settings} size="sm" /></div>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-[17px] font-extrabold leading-tight tracking-wide text-brand-700 md:text-[18px]">{settings.shop_name}</h1>
        <p className="truncate text-[12px] text-ink-3">
          <span className="hidden md:inline">{settings.address}</span>
          <span className="md:hidden">{owner ? `Logged in as ${user?.name}` : `${user?.name} · staff`}</span>
        </p>
      </div>
      <div className="hidden text-right sm:block">
        <div className="text-[11.5px] text-ink-3">{now.toLocaleDateString('en-IN', { weekday: 'long' })}</div>
        <div className="text-[13px] font-bold">{now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
      </div>
    </header>
  );
}
