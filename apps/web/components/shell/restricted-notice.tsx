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
      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-muted text-foreground">
            <Lock className="h-8 w-8" aria-hidden="true" />
          </div>
          <CardTitle className="mt-4 text-2xl font-extrabold text-foreground">
            Halaman Khusus Pengelola
          </CardTitle>
          <CardDescription className="text-base text-muted-foreground">
            Halaman <strong className="text-foreground">{featureName}</strong> hanya dapat dibuka
            oleh Pengelola (ADMIN). Akun Anda (
            <strong className="text-foreground">@{user.username}</strong>) adalah Staf Dapur.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/dashboard"
              className={cn(buttonVariants({ variant: 'default', size: 'lg' }), 'flex-1')}
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              Kembali ke Jadwal
            </Link>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="flex-1"
              disabled={isLoggingOut}
              onClick={() => void logout()}
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              {isLoggingOut ? 'Sedang Keluar...' : 'Ganti Akun'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
