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

export interface AppShellProps {
  readonly appName: string;
  readonly children: React.ReactNode;
}

export function AppShell({ appName, children }: AppShellProps) {
  const pathname = usePathname();
  const { user, role, isOnline, isLoggingOut, logout } = useSession();
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const profileMenuRef = React.useRef<HTMLDivElement>(null);

  const [prevPathname, setPrevPathname] = React.useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setMobileDrawerOpen(false);
    setProfileMenuOpen(false);
  }

  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
        setMobileDrawerOpen(false);
      }
    }

    if (profileMenuOpen || mobileDrawerOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    if (profileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [profileMenuOpen, mobileDrawerOpen]);

  const roleNavItems = React.useMemo(() => getNavItemsForRole(role), [role]);
  const mobileBarItems = React.useMemo(() => getMobileBarItemsForRole(role), [role]);

  const primaryItems = roleNavItems.filter((item) => item.section === 'utama');
  const secondaryItems = roleNavItems.filter((item) => item.section === 'tambahan');

  const routeAllowed = canAccessRoute(role, pathname);
  const isFullBleedChat = pathname === '/chat' && routeAllowed;
  const pageMeta = getPageMeta(pathname);
  const avatarInitial = (user.name.trim()[0] ?? user.username[0] ?? 'U').toUpperCase();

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

      {/* Top Header with Warm Gold Brand Accent Strip */}
      <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between border-b border-border border-t-4 border-t-[#f59e0b] bg-white px-4 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-3 pr-2">
          <Link
            href="/dashboard"
            className="flex min-h-[48px] min-w-0 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-3.5"
          >
            <Image
              src="/logo-katering-si-kembar.png"
              alt="Logo Catering Si Kembar"
              width={44}
              height={44}
              className="h-10 w-10 shrink-0 rounded-full border border-border object-cover sm:h-11 sm:w-11"
              priority
            />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base font-extrabold leading-tight text-foreground sm:text-xl">
                Catering Si Kembar
              </span>
              <span className="truncate text-sm font-semibold text-primary">{appName}</span>
            </div>
          </Link>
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
                'inline-flex min-h-[48px] items-center gap-2.5 rounded-xl border border-border bg-white px-3 py-2 text-[15px] font-semibold text-foreground shadow-2xs transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                profileMenuOpen && 'border-primary bg-muted',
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
              <span className="hidden max-w-[180px] truncate font-bold sm:inline">{user.name}</span>
              <ChevronDown
                className={cn(
                  'h-5 w-5 text-muted-foreground transition-transform duration-150',
                  profileMenuOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                aria-orientation="vertical"
                className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-border bg-white p-2.5 shadow-lg"
              >
                <div className="mb-2 border-b border-border px-3 py-2.5">
                  <p className="truncate text-base font-bold text-foreground">{user.name}</p>
                  <p className="truncate text-sm text-muted-foreground">@{user.username}</p>
                  <span
                    className={cn(
                      'mt-2 inline-flex items-center rounded-full px-3 py-0.5 text-sm font-semibold',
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
                      className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[15px] font-semibold text-foreground transition hover:bg-muted"
                    >
                      <Users className="h-5 w-5 text-primary" aria-hidden="true" />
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
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[15px] font-bold text-primary transition hover:bg-[#fef2f2] disabled:opacity-60"
                  >
                    <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Drawer Toggle */}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen((prev) => !prev)}
            aria-expanded={mobileDrawerOpen}
            aria-label={mobileDrawerOpen ? 'Tutup navigasi' : 'Buka semua menu navigasi'}
            className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-border bg-white px-3 text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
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

      {/* Main Container */}
      <div className="flex flex-1">
        {/* Desktop Sidebar Navigation */}
        <aside
          aria-label="Navigasi Desktop"
          className="hidden w-72 shrink-0 border-r border-border bg-white lg:sticky lg:top-[72px] lg:flex lg:h-[calc(100dvh-72px)] lg:flex-col lg:justify-between lg:overflow-y-auto"
        >
          <div className="space-y-7 p-5">
            <div>
              <p className="px-3.5 text-sm font-bold text-muted-foreground">Menu Utama</p>
              <nav className="mt-2.5 space-y-1.5">
                {primaryItems.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const isActive =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-base font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                        isActive
                          ? 'bg-primary font-bold text-white shadow-sm'
                          : 'text-foreground hover:bg-muted',
                      )}
                    >
                      <Icon
                        className={cn('h-5 w-5 shrink-0', isActive ? 'text-white' : 'text-primary')}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            {secondaryItems.length > 0 && (
              <div className="border-t border-border pt-6">
                <p className="px-3.5 text-sm font-bold text-muted-foreground">Fitur Tambahan</p>
                <nav className="mt-2.5 space-y-1.5">
                  {secondaryItems.map((item) => {
                    const Icon = ICON_MAP[item.icon];
                    const isActive =
                      item.href === '/'
                        ? pathname === '/'
                        : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cn(
                          'flex min-h-[48px] items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-base font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          isActive
                            ? 'bg-primary font-bold text-white shadow-sm'
                            : 'text-foreground hover:bg-muted',
                        )}
                      >
                        <Icon
                          className={cn(
                            'h-5 w-5 shrink-0',
                            isActive ? 'text-white' : 'text-primary',
                          )}
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </nav>
              </div>
            )}
          </div>

          {/* Bottom Desktop Sidebar: Logout */}
          <div className="border-t border-border p-4">
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void logout()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-white px-4 py-2.5 text-[15px] font-bold text-primary transition hover:border-primary/40 hover:bg-[#fef2f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            >
              <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{isLoggingOut ? 'Sedang Keluar...' : 'Keluar Akun'}</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileDrawerOpen && (
          <div
            id="mobile-nav-panel"
            className="fixed inset-0 top-[72px] z-40 flex flex-col bg-black/45 lg:hidden"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <div
              className="max-h-[85vh] w-full overflow-y-auto bg-white p-5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border pb-3.5">
                <span className="text-lg font-bold text-foreground">Semua Menu</span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl text-foreground hover:bg-muted"
                  aria-label="Tutup panel navigasi"
                >
                  <X className="h-6 w-6" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-5 space-y-5">
                <div>
                  <p className="mb-2 text-sm font-bold text-muted-foreground">Menu Utama</p>
                  <nav className="space-y-1.5">
                    {primaryItems.map((item) => {
                      const Icon = ICON_MAP[item.icon];
                      const isActive =
                        item.href === '/'
                          ? pathname === '/'
                          : pathname === item.href || pathname.startsWith(`${item.href}/`);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileDrawerOpen(false)}
                          className={cn(
                            'flex min-h-[50px] items-center justify-between rounded-xl px-4 py-2.5 text-base font-semibold transition',
                            isActive
                              ? 'bg-primary font-bold text-white'
                              : 'text-foreground hover:bg-muted',
                          )}
                        >
                          <div className="flex items-center gap-3.5">
                            <Icon
                              className={cn(
                                'h-5 w-5 shrink-0',
                                isActive ? 'text-white' : 'text-primary',
                              )}
                              aria-hidden="true"
                            />
                            <span>{item.label}</span>
                          </div>
                          <ChevronRight className="h-5 w-5 opacity-75" aria-hidden="true" />
                        </Link>
                      );
                    })}
                  </nav>
                </div>

                {secondaryItems.length > 0 && (
                  <div className="border-t border-border pt-4">
                    <p className="mb-2 text-sm font-bold text-muted-foreground">Fitur Tambahan</p>
                    <nav className="space-y-1.5">
                      {secondaryItems.map((item) => {
                        const Icon = ICON_MAP[item.icon];
                        const isActive =
                          item.href === '/'
                            ? pathname === '/'
                            : pathname === item.href || pathname.startsWith(`${item.href}/`);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMobileDrawerOpen(false)}
                            className={cn(
                              'flex min-h-[50px] items-center justify-between rounded-xl px-4 py-2.5 text-base font-semibold transition',
                              isActive
                                ? 'bg-primary font-bold text-white'
                                : 'text-foreground hover:bg-muted',
                            )}
                          >
                            <div className="flex items-center gap-3.5">
                              <Icon
                                className={cn(
                                  'h-5 w-5 shrink-0',
                                  isActive ? 'text-white' : 'text-primary',
                                )}
                                aria-hidden="true"
                              />
                              <span>{item.label}</span>
                            </div>
                            <ChevronRight className="h-5 w-5 opacity-75" aria-hidden="true" />
                          </Link>
                        );
                      })}
                    </nav>
                  </div>
                )}

                <div className="border-t border-border pt-3">
                  <button
                    type="button"
                    disabled={isLoggingOut}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      void logout();
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-xl px-4 py-2.5 text-base font-bold text-primary hover:bg-[#fef2f2] disabled:opacity-60"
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

      {/* Sticky Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi Bawah Ponsel"
        className="fixed bottom-0 left-0 right-0 z-30 flex min-h-[72px] border-t border-border bg-white pb-[env(safe-area-inset-bottom)] shadow-lg lg:hidden"
      >
        <div className="grid h-full w-full auto-cols-fr grid-flow-col">
          {mobileBarItems.map((item) => {
            const Icon = ICON_MAP[item.icon];
            const isActive =
              item.href === '/'
                ? pathname === '/'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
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
