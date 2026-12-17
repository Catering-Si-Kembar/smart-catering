'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ApiSuccess, BffAuthSession } from '@smart-catering/types';
import { Eye, EyeOff } from 'lucide-react';
import { apiClient, formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { StatusBanner } from '@/components/ui/status-banner';

export interface LoginFormProps {
  readonly nextPath: string;
}

export function LoginForm({ nextPath }: LoginFormProps) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUsername = username.trim();

    if (!trimmedUsername || !password) {
      setErrorMessage('Nama pengguna dan kata sandi wajib diisi.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await apiClient.post<ApiSuccess<BffAuthSession>>('/v1/auth/login', {
        username: trimmedUsername,
        password,
      });
      router.replace(nextPath);
      router.refresh();
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/auth/login');
      setErrorMessage(formatProblemMessageId(problem));
      setIsSubmitting(false);
    }
  };

  return (
    <main
      id="konten-utama"
      tabIndex={-1}
      className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12"
    >
      <div className="w-full max-w-[400px] space-y-6">
        <div className="rounded-2xl border border-border bg-white p-8 shadow-xs">
          <div className="mb-8 flex flex-col items-center text-center">
            <Image
              src="/logo-katering-si-kembar.png"
              alt="Logo Catering Si Kembar"
              width={64}
              height={64}
              className="h-16 w-16 rounded-full border border-border bg-white object-cover"
              priority
            />
            <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-foreground">
              Catering Si Kembar
            </h1>
            <p className="mt-1 text-base text-muted-foreground">Masuk ke akun Anda</p>
          </div>

          {errorMessage ? (
            <div className="mb-5">
              <StatusBanner tone="error" title="Gagal masuk" detail={errorMessage} />
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
            <div className="space-y-2">
              <label htmlFor="username" className="block text-[15px] font-semibold text-foreground">
                Nama Pengguna
              </label>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={isSubmitting}
                className="h-12 w-full rounded-xl border border-input bg-white px-4 text-base text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="Masukkan nama pengguna"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="password" className="block text-[15px] font-semibold text-foreground">
                Kata Sandi
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={isSubmitting}
                  className="h-12 w-full rounded-xl border border-input bg-white pl-4 pr-12 text-base text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="Masukkan kata sandi"
                />
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" className="mt-2 w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Sedang Masuk...' : 'Masuk'}
            </Button>
          </form>
        </div>

        <div className="space-y-2 text-center text-sm text-muted-foreground">
          <p>
            Belum punya akun staf? Hubungi <strong className="text-foreground">Pengelola</strong>.
          </p>
          <p>
            Pelanggan ingin cek menu atau estimasi pesanan?{' '}
            <Link
              href="/tanya"
              className="inline-flex min-h-[44px] items-center font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              Tanya Catering Si Kembar
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
