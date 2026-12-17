import type { ReactNode } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/shell/app-shell';
import { SessionProvider } from '@/components/shell/session-context';
import { buttonVariants } from '@/components/ui/button';
import { StatusBanner } from '@/components/ui/status-banner';
import { getServerSession } from '@/lib/auth/server-session';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { readonly children: ReactNode }) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME?.trim() || 'Smart Catering';
  const session = await getServerSession();

  if (session.status === 'unauthenticated') {
    redirect('/login');
  }

  if (session.status === 'api_unavailable') {
    return (
      <main
        id="konten-utama"
        tabIndex={-1}
        className="flex min-h-screen flex-col items-center justify-center bg-[#f9f9f8] px-4 py-10"
      >
        <div className="w-full max-w-lg space-y-4">
          <StatusBanner
            tone="error"
            title="Gagal memverifikasi sesi dengan server"
            detail={session.detail}
          />
          <div className="flex flex-wrap gap-3">
            <Link
              href="/dashboard"
              className={cn(buttonVariants({ variant: 'default' }), 'min-h-[44px]')}
            >
              Coba Muat Ulang
            </Link>
            <Link
              href="/login"
              className={cn(buttonVariants({ variant: 'outline' }), 'min-h-[44px]')}
            >
              Ke Halaman Masuk
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <SessionProvider initialUser={session.user}>
      <AppShell appName={appName}>{children}</AppShell>
    </SessionProvider>
  );
}
