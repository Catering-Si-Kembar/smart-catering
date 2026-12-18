'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  CookingPot,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareWarning,
  Receipt,
  Users,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  canAccessRoute,
  getMobileBarItemsForRole,
  getNavItemsForRole,
  getPageMeta,
  type NavIconKey,
  type NavItem,
} from '@/lib/navigation';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { useSession } from '@/components/shell/session-context';
import { cn } from '@/lib/utils';

const ICON_MAP: Record<NavIconKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  calendar: Calendar,
  clipboard: ClipboardList,
  utensils: CookingPot,
  receipt: Receipt,
  bot: MessageSquare,
  chart: LineChart,
  complaint: MessageSquareWarning,
  bell: Bell,
  users: Users,
};

const SIDEBAR_STORAGE_KEY = 'sc_sidebar_collapsed';
const SIDEBAR_CHANGE_EVENT = 'sc-sidebar-collapsed-change';
let memorySidebarCollapsed: boolean | null = null;

function subscribeSidebarCollapsed(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === SIDEBAR_STORAGE_KEY) {
      memorySidebarCollapsed = event.newValue === 'true';
      callback();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(SIDEBAR_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(SIDEBAR_CHANGE_EVENT, callback);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Fallback to in-memory preference when localStorage is unavailable.
  }
  return memorySidebarCollapsed ?? false;
}

function getSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

function setSidebarCollapsedPreference(next: boolean): void {
  memorySidebarCollapsed = next;
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? 'true' : 'false');
  } catch {
    // Keep in-memory state when browser storage is restricted.
  }
  window.dispatchEvent(new Event(SIDEBAR_CHANGE_EVENT));
}

function isRouteActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

function resolveBrandSubtitle(appName: string): string {
  const normalized = appName.trim();
  if (!normalized || normalized.toLowerCase() === 'catering si kembar') {
    return 'Panel Operasional';
  }
  return normalized;
}

interface FloatingTooltipState {
  readonly label: string;
  readonly top: number;
  readonly left: number;
}

export interface AppShellProps {
  readonly appName: string;
  readonly children: React.ReactNode;
}

export function AppShell({ appName, children }: AppShellProps) {
  const pathname = usePathname();
  const { user, role, isOnline, isLoggingOut, logout } = useSession();
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const [tooltip, setTooltip] = React.useState<FloatingTooltipState | null>(null);

  const sidebarCollapsed = React.useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );

  const profileMenuRef = React.useRef<HTMLDivElement>(null);
  const mobileMenuTriggerRef = React.useRef<HTMLButtonElement>(null);

  const [prevPathname, setPrevPathname] = React.useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setMobileDrawerOpen(false);
    setProfileMenuOpen(false);
    setTooltip(null);
  }

  const closeMobileDrawer = React.useCallback((restoreFocus = false) => {
    setMobileDrawerOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        mobileMenuTriggerRef.current?.focus();
      });
    }
  }, []);

  const toggleSidebar = React.useCallback(() => {
    setTooltip(null);
    setSidebarCollapsedPreference(!sidebarCollapsed);
  }, [sidebarCollapsed]);

  const showCollapsedTooltip = React.useCallback(
    (label: string, element: HTMLElement) => {
      if (!sidebarCollapsed) return;
      const rect = element.getBoundingClientRect();
      setTooltip({
        label,
        top: rect.top + rect.height / 2,
        left: rect.right + 12,
      });
    },
    [sidebarCollapsed],
  );

  const clearTooltip = React.useCallback(() => {
    setTooltip(null);
  }, []);

  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
        setTooltip(null);
        if (mobileDrawerOpen) {
          closeMobileDrawer(true);
        }
      }
    }

    if (profileMenuOpen || mobileDrawerOpen || tooltip) {
      document.addEventListener('keydown', handleKeyDown);
    }
    if (profileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [profileMenuOpen, mobileDrawerOpen, tooltip, closeMobileDrawer]);

  const roleNavItems = React.useMemo(() => getNavItemsForRole(role), [role]);
  const mobileBarItems = React.useMemo(() => getMobileBarItemsForRole(role), [role]);

  const primaryItems = roleNavItems.filter((item) => item.section === 'utama');
  const secondaryItems = roleNavItems.filter((item) => item.section === 'tambahan');

  const routeAllowed = canAccessRoute(role, pathname);
  const isFullBleedChat = pathname === '/chat' && routeAllowed;
  const pageMeta = getPageMeta(pathname);
  const brandSubtitle = resolveBrandSubtitle(appName);
  const avatarInitial = (user.name.trim()[0] ?? user.username[0] ?? 'U').toUpperCase();

  const renderDesktopNavItems = (items: readonly NavItem[]) =>
    items.map((item) => {
      const Icon = ICON_MAP[item.icon];
      const isActive = isRouteActive(pathname, item.href);
      return (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive ? 'page' : undefined}
          aria-label={sidebarCollapsed ? item.label : undefined}
          title={sidebarCollapsed ? item.label : undefined}
          onMouseEnter={(e) => showCollapsedTooltip(item.label, e.currentTarget)}
          onMouseLeave={clearTooltip}
          onFocus={(e) => showCollapsedTooltip(item.label, e.currentTarget)}
          onBlur={clearTooltip}
          onClick={clearTooltip}
          className={cn(
            'group relative flex items-center rounded-xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1',
            sidebarCollapsed
              ? 'mx-auto h-9 w-9 justify-center active:scale-95'
              : 'min-h-[40px] gap-3 px-3.5 py-2 text-[14px] active:scale-[0.99]',
            isActive
              ? 'bg-primary font-bold text-white shadow-[0_2px_6px_rgba(153,27,27,0.22)]'
              : 'font-medium text-[#292524] hover:bg-[#f3f1ed] hover:text-[#1c1917] active:bg-primary active:text-white',
          )}
        >
          <Icon
            strokeWidth={isActive ? 2.2 : 1.8}
            className={cn(
              'h-[18px] w-[18px] shrink-0 transition-colors duration-150',
              isActive
                ? 'text-white'
                : 'text-[#57534e] group-hover:text-[#991b1b] group-active:text-white',
            )}
            aria-hidden="true"
          />
          {!sidebarCollapsed && <span className="truncate leading-snug">{item.label}</span>}
        </Link>
      );
    });

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center gap-2.5 bg-primary px-4 py-3 text-center text-[15px] font-bold text-white shadow-sm"
        >
          <WifiOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Koneksi internet terputus. Periksa jaringan sebelum menyimpan perubahan data.</span>
        </div>
      )}

      <div className="flex flex-1">
        {/* Desktop Collapsible Sidebar Navigation */}
        <aside
          id="desktop-sidebar"
          aria-label="Navigasi Desktop"
          data-collapsed={sidebarCollapsed ? 'true' : 'false'}
          className={cn(
            'hidden shrink-0 border-r border-[#e7e4dc] bg-white shadow-[1px_0_0_rgba(28,25,23,0.03)] transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col',
            sidebarCollapsed ? 'w-[78px]' : 'w-[272px]',
          )}
        >
          {/* Sidebar Brand Header with Warm Gold Top Strip */}
          <div
            className={cn(
              'flex h-[72px] shrink-0 items-center border-b border-[#ece9e2] border-t-4 border-t-[#f59e0b]',
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-1.5 px-3.5',
            )}
          >
            <Link
              href="/dashboard"
              aria-label={sidebarCollapsed ? 'Catering Si Kembar, ke Dashboard' : undefined}
              title={sidebarCollapsed ? 'Catering Si Kembar' : undefined}
              onMouseEnter={(e) => showCollapsedTooltip('Catering Si Kembar', e.currentTarget)}
              onMouseLeave={clearTooltip}
              onFocus={(e) => showCollapsedTooltip('Catering Si Kembar', e.currentTarget)}
              onBlur={clearTooltip}
              className={cn(
                'flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                sidebarCollapsed
                  ? 'h-11 w-11 justify-center'
                  : 'min-h-[44px] min-w-0 flex-1 gap-2.5',
              )}
            >
              <Image
                src="/logo-katering-si-kembar.png"
                alt="Logo Catering Si Kembar"
                width={38}
                height={38}
                className="h-[38px] w-[38px] shrink-0 rounded-full border border-[#e7e4dc] object-cover"
                priority
              />
              {!sidebarCollapsed && (
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[15px] font-bold leading-tight tracking-[-0.015em] text-[#1c1917]">
                    Catering Si Kembar
                  </span>
                  <span className="truncate text-[12px] font-medium text-[#991b1b]">
                    {brandSubtitle}
                  </span>
                </div>
              )}
            </Link>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-expanded={true}
                aria-controls="desktop-sidebar-nav"
                aria-label="Tutup sidebar"
                title="Tutup sidebar"
                className="group -mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#e4e1d9] bg-[#faf9f7] text-[#44403c] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition group-hover:border-[#d6d3cd] group-hover:bg-[#f3f1ed] group-hover:text-[#1c1917] group-active:scale-95">
                  <ChevronsLeft className="h-[17px] w-[17px]" aria-hidden="true" />
                </span>
              </button>
            )}
          </div>

          {/* Expand Control Slot when Collapsed */}
          {sidebarCollapsed && (
            <div className="flex shrink-0 justify-center border-b border-[#ece9e2] py-1.5">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-expanded={false}
                aria-controls="desktop-sidebar-nav"
                aria-label="Buka sidebar"
                title="Buka sidebar"
                onMouseEnter={(e) => showCollapsedTooltip('Buka sidebar', e.currentTarget)}
                onMouseLeave={clearTooltip}
                onFocus={(e) => showCollapsedTooltip('Buka sidebar', e.currentTarget)}
                onBlur={clearTooltip}
                className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#e4e1d9] bg-[#faf9f7] text-[#44403c] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition hover:border-[#d6d3cd] hover:bg-[#f3f1ed] hover:text-[#1c1917] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <ChevronsRight className="h-[17px] w-[17px]" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Sidebar Navigation Lists */}
          <div
            id="desktop-sidebar-nav"
            onScroll={clearTooltip}
            className={cn(
              'flex-1 overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
              sidebarCollapsed ? 'px-2 py-2.5' : 'px-3.5 py-3',
            )}
          >
            <div>
              <p
                className={cn(
                  'font-semibold text-[#57534e]',
                  sidebarCollapsed
                    ? 'mb-1 text-center text-[11px] leading-tight'
                    : 'mb-1.5 px-3 text-[12px] tracking-[0.01em]',
                )}
              >
                {sidebarCollapsed ? 'Utama' : 'Menu Utama'}
              </p>
              <nav aria-label="Menu Utama" className="space-y-0.5">
                {renderDesktopNavItems(primaryItems)}
              </nav>
            </div>

            {secondaryItems.length > 0 && (
              <div
                className={cn(
                  'border-t border-[#ece9e2]',
                  sidebarCollapsed ? 'mt-2.5 pt-2.5' : 'mt-3 pt-3',
                )}
              >
                <p
                  className={cn(
                    'font-semibold text-[#57534e]',
                    sidebarCollapsed
                      ? 'mb-1 text-center text-[11px] leading-tight'
                      : 'mb-1.5 px-3 text-[12px] tracking-[0.01em]',
                  )}
                >
                  {sidebarCollapsed ? 'Fitur' : 'Fitur Tambahan'}
                </p>
                <nav aria-label="Fitur Tambahan" className="space-y-0.5">
                  {renderDesktopNavItems(secondaryItems)}
                </nav>
              </div>
            )}
          </div>

          {/* Bottom Desktop Sidebar: Logout */}
          <div
            className={cn('shrink-0 border-t border-[#ece9e2]', sidebarCollapsed ? 'p-2' : 'p-2.5')}
          >
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void logout()}
              aria-label={sidebarCollapsed ? 'Keluar Akun' : undefined}
              title={sidebarCollapsed ? 'Keluar Akun' : undefined}
              onMouseEnter={(e) =>
                showCollapsedTooltip(
                  isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun',
                  e.currentTarget,
                )
              }
              onMouseLeave={clearTooltip}
              onFocus={(e) =>
                showCollapsedTooltip(
                  isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun',
                  e.currentTarget,
                )
              }
              onBlur={clearTooltip}
              className={cn(
                'flex items-center justify-center rounded-[10px] border border-[#e4e1d9] bg-white font-semibold text-[#991b1b] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition hover:border-[#991b1b]/35 hover:bg-[#fef2f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60',
                sidebarCollapsed
                  ? 'mx-auto h-9 w-9 active:scale-95'
                  : 'min-h-[40px] w-full gap-2.5 px-3.5 py-2 text-[14px] active:scale-[0.98]',
              )}
            >
              <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && (
                <span>{isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
              )}
            </button>
          </div>
        </aside>

        {/* Floating Tooltip for Collapsed Desktop Sidebar */}
        {sidebarCollapsed && tooltip && (
          <div
            role="tooltip"
            style={{ top: `${tooltip.top}px`, left: `${tooltip.left}px` }}
            className="pointer-events-none fixed z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#292524] bg-[#1c1917] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-md lg:block"
          >
            {tooltip.label}
          </div>
        )}

        {/* Right Workspace Column (Top Bar + Main Content) */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Header with Warm Gold Brand Accent Strip */}
          <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between border-b border-[#e7e4dc] border-t-4 border-t-[#f59e0b] bg-white px-4 lg:px-8">
            {/* Mobile/Tablet Brand Link (< lg) */}
            <div className="flex min-w-0 flex-1 items-center gap-3 pr-2 lg:hidden">
              <Link
                href="/dashboard"
                className="flex min-h-[48px] min-w-0 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-3"
              >
                <Image
                  src="/logo-katering-si-kembar.png"
                  alt="Logo Catering Si Kembar"
                  width={40}
                  height={40}
                  className="h-10 w-10 shrink-0 rounded-full border border-[#e7e4dc] object-cover"
                  priority
                />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-base font-extrabold leading-tight text-foreground sm:text-lg">
                    Catering Si Kembar
                  </span>
                  <span className="truncate text-xs font-semibold text-primary">
                    {brandSubtitle}
                  </span>
                </div>
              </Link>
            </div>

            {/* Desktop Current Page Context (lg+) */}
            <div className="hidden min-w-0 flex-1 flex-col pr-4 lg:flex">
              <span className="truncate text-[15px] font-bold leading-tight tracking-[-0.01em] text-[#1c1917]">
                {pageMeta.title}
              </span>
              <span className="hidden truncate text-[12px] text-[#57534e] xl:block">
                {pageMeta.description}
              </span>
            </div>

            {/* Top Header Right Controls */}
            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="true"
                  aria-label="Menu profil pengguna"
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#e4e1d9] bg-white px-3 py-1.5 text-[14px] font-semibold text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition hover:bg-[#f3f1ed] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    profileMenuOpen && 'border-primary bg-[#f3f1ed]',
                  )}
                >
                  <div
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold',
                      role === 'ADMIN'
                        ? 'bg-primary text-white'
                        : 'border border-border bg-muted text-foreground',
                    )}
                  >
                    {avatarInitial}
                  </div>
                  <span className="hidden max-w-[180px] truncate font-semibold sm:inline">
                    {user.name}
                  </span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 text-muted-foreground transition-transform duration-150',
                      profileMenuOpen && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    aria-orientation="vertical"
                    className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-[#e4e1d9] bg-white p-2.5 shadow-lg"
                  >
                    <div className="mb-2 border-b border-[#ece9e2] px-3 py-2.5">
                      <p className="truncate text-[15px] font-bold text-foreground">{user.name}</p>
                      <p className="truncate text-sm text-muted-foreground">@{user.username}</p>
                      <span
                        className={cn(
                          'mt-2 inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold',
                          role === 'ADMIN'
                            ? 'bg-primary text-white'
                            : 'border border-border bg-muted text-foreground',
                        )}
                      >
                        {role === 'ADMIN' ? 'Pengelola (ADMIN)' : 'Staf Dapur (STAFF)'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {role === 'ADMIN' ? (
                        <Link
                          href="/akun"
                          role="menuitem"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-semibold text-foreground transition hover:bg-muted"
                        >
                          <Users className="h-[18px] w-[18px] text-[#57534e]" aria-hidden="true" />
                          <span>Kelola Akun Staf</span>
                        </Link>
                      ) : null}

                      <button
                        type="button"
                        role="menuitem"
                        disabled={isLoggingOut}
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void logout();
                        }}
                        className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-bold text-primary transition hover:bg-[#fef2f2] disabled:opacity-60"
                      >
                        <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                        <span>{isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile Drawer Toggle */}
              <button
                ref={mobileMenuTriggerRef}
                type="button"
                onClick={() => setMobileDrawerOpen((prev) => !prev)}
                aria-expanded={mobileDrawerOpen}
                aria-controls="mobile-nav-panel"
                aria-label={mobileDrawerOpen ? 'Tutup navigasi' : 'Buka semua menu navigasi'}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#e4e1d9] bg-white px-3 text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.06)] hover:bg-muted active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
              >
                {mobileDrawerOpen ? (
                  <X className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Menu className="h-5 w-5" aria-hidden="true" />
                )}
                <span className="text-xs font-bold">Menu</span>
              </button>
            </div>
          </header>

          {/* Mobile Drawer Navigation */}
          {mobileDrawerOpen && (
            <div
              id="mobile-nav-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Panel Navigasi Menu"
              className="fixed inset-0 top-[72px] z-40 flex flex-col bg-black/40 lg:hidden"
              onClick={() => closeMobileDrawer(true)}
            >
              <div
                className="max-h-[85vh] w-full overflow-y-auto bg-white p-5 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-[#ece9e2] pb-3.5">
                  <span className="text-base font-bold text-foreground">Semua Menu</span>
                  <button
                    type="button"
                    onClick={() => closeMobileDrawer(true)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-foreground hover:bg-muted"
                    aria-label="Tutup panel navigasi"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-4 space-y-5">
                  <div>
                    <p className="mb-2 px-1 text-xs font-semibold text-[#57534e]">Menu Utama</p>
                    <nav aria-label="Menu Utama Ponsel" className="space-y-1">
                      {primaryItems.map((item) => {
                        const Icon = ICON_MAP[item.icon];
                        const isActive = isRouteActive(pathname, item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => closeMobileDrawer(false)}
                            className={cn(
                              'group relative flex min-h-[48px] items-center justify-between rounded-xl px-3.5 py-2.5 text-[15px] transition',
                              isActive
                                ? 'bg-primary font-bold text-white shadow-[0_2px_6px_rgba(153,27,27,0.22)]'
                                : 'font-medium text-[#292524] hover:bg-[#f3f1ed] active:bg-primary active:text-white',
                            )}
                          >
                            <div className="flex items-center gap-3">
                              <Icon
                                strokeWidth={isActive ? 2.2 : 1.8}
                                className={cn(
                                  'h-5 w-5 shrink-0',
                                  isActive
                                    ? 'text-white'
                                    : 'text-[#57534e] group-hover:text-[#991b1b] group-active:text-white',
                                )}
                                aria-hidden="true"
                              />
                              <span>{item.label}</span>
                            </div>
                            <ChevronRight
                              className={cn(
                                'h-4 w-4',
                                isActive
                                  ? 'text-white/85'
                                  : 'text-[#78716c] group-active:text-white/85',
                              )}
                              aria-hidden="true"
                            />
                          </Link>
                        );
                      })}
                    </nav>
                  </div>

                  {secondaryItems.length > 0 && (
                    <div className="border-t border-[#ece9e2] pt-4">
                      <p className="mb-2 px-1 text-xs font-semibold text-[#57534e]">
                        Fitur Tambahan
                      </p>
                      <nav aria-label="Fitur Tambahan Ponsel" className="space-y-1">
                        {secondaryItems.map((item) => {
                          const Icon = ICON_MAP[item.icon];
                          const isActive = isRouteActive(pathname, item.href);
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => closeMobileDrawer(false)}
                              className={cn(
                                'group relative flex min-h-[48px] items-center justify-between rounded-xl px-3.5 py-2.5 text-[15px] transition',
                                isActive
                                  ? 'bg-primary font-bold text-white shadow-[0_2px_6px_rgba(153,27,27,0.22)]'
                                  : 'font-medium text-[#292524] hover:bg-[#f3f1ed] active:bg-primary active:text-white',
                              )}
                            >
                              <div className="flex items-center gap-3">
                                <Icon
                                  strokeWidth={isActive ? 2.2 : 1.8}
                                  className={cn(
                                    'h-5 w-5 shrink-0',
                                    isActive
                                      ? 'text-white'
                                      : 'text-[#57534e] group-hover:text-[#991b1b] group-active:text-white',
                                  )}
                                  aria-hidden="true"
                                />
                                <span>{item.label}</span>
                              </div>
                              <ChevronRight
                                className={cn(
                                  'h-4 w-4',
                                  isActive
                                    ? 'text-white/85'
                                    : 'text-[#78716c] group-active:text-white/85',
                                )}
                                aria-hidden="true"
                              />
                            </Link>
                          );
                        })}
                      </nav>
                    </div>
                  )}

                  <div className="border-t border-[#ece9e2] pt-3">
                    <button
                      type="button"
                      disabled={isLoggingOut}
                      onClick={() => {
                        closeMobileDrawer(false);
                        void logout();
                      }}
                      className="flex min-h-[48px] w-full items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-[15px] font-bold text-primary hover:bg-[#fef2f2] disabled:opacity-60"
                    >
                      <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span>{isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Content Area */}
          <main
            id="konten-utama"
            tabIndex={-1}
            className={cn(
              'min-w-0 flex-1',
              isFullBleedChat
                ? 'overflow-hidden p-0 pb-[72px] lg:pb-0'
                : 'overflow-x-hidden px-4 py-7 pb-28 sm:px-6 lg:px-10 lg:py-8 lg:pb-10',
            )}
          >
            <div
              className={cn(
                isFullBleedChat
                  ? 'h-[calc(100dvh-144px)] w-full lg:h-[calc(100dvh-72px)]'
                  : 'mx-auto max-w-6xl',
              )}
            >
              {routeAllowed ? children : <RestrictedNotice featureName={pageMeta.title} />}
            </div>
          </main>
        </div>
      </div>

      {/* Sticky Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi Bawah Ponsel"
        className="fixed bottom-0 left-0 right-0 z-30 flex min-h-[72px] border-t border-border bg-white pb-[env(safe-area-inset-bottom)] shadow-lg lg:hidden"
      >
        <div className="grid h-full w-full auto-cols-fr grid-flow-col">
          {mobileBarItems.map((item) => {
            const Icon = ICON_MAP[item.icon];
            const isActive = isRouteActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex min-h-[48px] flex-col items-center justify-center gap-1 border-t-3 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  isActive
                    ? 'border-t-primary bg-[#fef2f2]/60 font-bold text-primary'
                    : 'border-t-transparent font-medium text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="text-xs leading-none">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
