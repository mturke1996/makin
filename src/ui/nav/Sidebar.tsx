import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { Brightness4, Brightness7, Logout } from '../../design-system/icons';
import { BrandWordmark, LogoMark } from '../brand/LogoMark';
import { Avatar, IconButton } from '../../design-system/primitives';
import { cn } from '../../design-system/primitives/cn';
import { useAuthStore } from '../../stores/useAuthStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { useBrand } from '../../config/BrandProvider';
import { NotificationBell } from '../notifications/NotificationBell';
import { InstallNavButton } from '../../pwa/InstallUi';
import { NavItem, activeNavPath, navLabel } from './navItems';
import { useActiveInView } from './useActiveInView';
import { useNavGroups, useNavIdentity } from './useNavAccess';

/**
 * The side navigation, on obsidian in both modes so the page beside it is the only light surface. Tablets and small
 * laptops (768 to 1279px, an iPad in either direction) get a slim rail of icons, so the page keeps nearly the whole
 * width; from 1280px it opens into the full sidebar with names and groups.
 * Hidden on phones, where MobileDrawer + MobileBottomNav take over.
 */
export function Sidebar() {
  const location = useLocation();
  const logout = useAuthStore((s) => s.logout);
  const { mode, toggleTheme } = useThemeStore();
  const brand = useBrand();
  const rtl = brand.direction === 'rtl';
  const groups = useNavGroups();
  const activePath = activeNavPath(location.pathname, groups.flatMap((g) => g.items));
  const listRef = useRef<HTMLElement>(null);
  useActiveInView(listRef, activePath, groups);

  const { userName, roleLabel } = useNavIdentity();
  const themeLabel = mode === 'dark' ? (rtl ? 'الوضع الفاتح' : 'Light mode') : rtl ? 'الوضع الداكن' : 'Dark mode';

  const handleLogout = async () => {
    // Once signed out the router redirects unauthenticated users to /login by itself.
    await logout();
  };

  return (
    <aside
      className={cn(
        'ink app-shell-sidebar relative z-[1] hidden h-full min-h-0 w-[76px] shrink-0 overflow-hidden xl:w-[272px]',
        'border-e border-border md:flex md:flex-col'
      )}
    >
      <div className="flex h-[72px] shrink-0 items-center justify-center [@media(max-height:600px)]:h-12 xl:justify-between xl:pe-3 xl:ps-5">
        <Link
          to="/"
          aria-label={brand.name}
          className="flex min-w-0 items-center rounded-md transition-opacity duration-fast ease-out hover:opacity-80 focus:outline-none focus-visible:shadow-focus"
        >
          <span className="hidden min-w-0 xl:block"><BrandWordmark height={38} /></span>
          <span className="xl:hidden"><LogoMark size={38} onInk /></span>
        </Link>
        <NotificationBell size="sm" className="hidden xl:inline-flex" />
      </div>

      <nav ref={listRef} className="nav-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3" aria-label={rtl ? 'القائمة الرئيسية' : 'Main navigation'}>
        {groups.map((group, i) => (
          <div key={group.key} role="group" aria-label={group.title} className={cn(i > 0 && 'mt-3 border-t border-border pt-3')}>
            <p className="hidden px-3 pb-1 text-2xs font-medium leading-6 text-fg-muted xl:block">{group.title}</p>
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <SidebarLink key={item.path} item={item} active={item.path === activePath} label={navLabel(item, brand.direction)} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1 border-t border-border p-3 [@media(max-height:600px)]:grid [@media(max-height:600px)]:grid-cols-2 [@media(max-height:600px)]:p-1.5 [@media(max-height:600px)]:[&>button]:w-full xl:flex-row xl:gap-0 xl:pe-2">
        <NotificationBell size="sm" className="xl:hidden" />
        <Avatar name={userName} size="sm" className="!hidden xl:!inline-flex xl:!h-10 xl:!w-10" />
        <div className="hidden min-w-0 flex-1 px-3 xl:block">
          <p title={userName} className="truncate text-sm font-semibold leading-snug text-fg">{userName}</p>
          <p className="truncate text-2xs text-fg-muted">{roleLabel}</p>
        </div>
        <InstallNavButton layout="icon" className="xl:hidden" />
        <IconButton size="sm" label={themeLabel} onClick={toggleTheme}>
          {mode === 'dark' ? <Brightness7 sx={{ fontSize: 20 }} /> : <Brightness4 sx={{ fontSize: 20 }} />}
        </IconButton>
        <IconButton size="sm" label={rtl ? 'تسجيل الخروج' : 'Sign out'} onClick={handleLogout} className="hover:text-danger-ink">
          <Logout sx={{ fontSize: 20 }} className="rtl-flip" />
        </IconButton>
      </div>
    </aside>
  );
}

function SidebarLink({ item, active, label }: { item: NavItem; active: boolean; label: string }) {
  const Icon = item.icon;
  const [tip, setTip] = useState<{ top: number; start: number } | null>(null);
  const showTip = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const rtl = getComputedStyle(el).direction === 'rtl';
    setTip({ top: r.top + r.height / 2, start: (rtl ? window.innerWidth - r.left : r.right) + 18 });
  };
  const hideTip = () => setTip(null);

  return (
    <>
      <Link
        to={item.path}
        aria-current={active ? 'page' : undefined}
        aria-label={label}
        onPointerEnter={(e) => e.pointerType === 'mouse' && showTip(e.currentTarget)}
        onPointerLeave={hideTip}
        onPointerDown={hideTip}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && showTip(e.currentTarget)}
        onBlur={hideTip}
        className={cn(
          'flex h-11 items-center justify-center gap-3 rounded-md text-sm xl:h-10 xl:justify-start xl:px-3 xl:[@media(pointer:coarse)]:h-11',
          'transition-colors duration-fast ease-out focus:outline-none focus-visible:shadow-focus',
          active ? 'bg-accent font-semibold text-accent-on' : 'font-medium text-fg-subtle hover:bg-surface-hover hover:text-fg'
        )}
      >
        <Icon sx={{ fontSize: 22 }} weight={active ? 'fill' : 'regular'} className="shrink-0" />
        <span className="hidden min-w-0 flex-1 truncate xl:block">{label}</span>
      </Link>
      {/* The rail shows icons only: the name stands beside the row under the pointer or the keyboard focus. */}
      {tip && createPortal(
        <span
          aria-hidden
          style={{ top: tip.top, insetInlineStart: tip.start }}
          className="ink pointer-events-none fixed z-[1100] -translate-y-1/2 whitespace-nowrap rounded-md border border-border px-3 py-1.5 text-sm font-medium shadow-lg xl:hidden"
        >
          {label}
        </span>,
        document.body
      )}
    </>
  );
}
