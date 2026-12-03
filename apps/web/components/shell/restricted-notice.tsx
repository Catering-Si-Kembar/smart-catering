'use client';

import Link from 'next/link';
import { ArrowLeft, Lock, LogOut } from 'lucide-react';
import { useSession } from '@/components/shell/session-context';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface RestrictedNoticeProps {
  readonly featureName: string;
}

export function RestrictedNotice({ featureName }: RestrictedNoticeProps) {
  const { user, isLoggingOut, logout } = useSession();

  return (
    <div className="mx-auto max-w-xl py-10">
      <Card className="border-amber-300 bg-amber-50/50">
        <CardHeader className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Lock className="h-7 w-7" aria-hidden="true" />
          </div>
          <CardTitle className="mt-4 text-2xl font-bold text-slate-950">
            Akses Terbatas: Khusus Pengelola (ADMIN)
          </CardTitle>
          <CardDescription className="text-base text-slate-700">
            Halaman <span className="font-semibold text-slate-900">{featureName}</span> dikhususkan
            untuk pemilik dan pengelola katering. Akun Anda (
            <span className="font-semibold text-slate-900">@{user.username}</span>) memiliki peran
            Staf Dapur (STAFF).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-md border border-amber-300 bg-white p-4 text-sm text-slate-800">
            <p className="font-semibold text-slate-900">Butuh akses Pengelola?</p>
            <p className="mt-1 leading-relaxed text-slate-700">
              Silakan kembali ke halaman operasional dapur atau keluar untuk masuk menggunakan akun
              Pengelola (ADMIN).
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: 'default' }),
                'flex-1 min-h-[44px] text-center',
              )}
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              Kembali ke Jadwal
            </Link>
            <Button
              type="button"
              variant="outline"
              className="flex-1 min-h-[44px]"
              disabled={isLoggingOut}
              onClick={() => void logout()}
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              {isLoggingOut ? 'Sedang Keluar...' : 'Masuk dengan Akun Lain'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
