'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import type { ApiSuccess, BffAuthSession } from '@smart-catering/types';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { apiClient, formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
      setErrorMessage('Nama pengguna dan kata sandi wajib diisi sebelum masuk.');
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
      className="flex min-h-screen flex-col items-center justify-center bg-[#f9f9f8] px-4 py-8"
    >
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <Image
            src="/logo-katering-si-kembar.png"
            alt="Logo Catering Si Kembar"
            width={72}
            height={72}
            className="h-[72px] w-[72px] rounded-full border border-[#dad9d6] bg-white object-cover shadow-sm"
            priority
          />
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#21201c]">Smart Catering</h1>
          <p className="mt-1 text-base text-[#63635e]">
            Masuk ke Sistem Operasional Catering Si Kembar
          </p>
        </div>

        <Card className="border-[#dad9d6] shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl text-[#21201c]">Masuk Akun Staf</CardTitle>
            <CardDescription className="text-sm text-[#63635e]">
              Gunakan nama pengguna dan kata sandi akun internal Anda untuk mengakses operasional
              dapur.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {errorMessage ? (
              <StatusBanner tone="error" title="Gagal masuk ke sistem" detail={errorMessage} />
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="username" className="block text-sm font-bold text-[#21201c]">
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
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3.5 text-base text-[#21201c] placeholder:text-[#82827c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                  placeholder="Masukkan nama pengguna"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="block text-sm font-bold text-[#21201c]">
                  Kata Sandi
                </label>
                <div className="flex gap-2">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={isSubmitting}
                    className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3.5 text-base text-[#21201c] placeholder:text-[#82827c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                    placeholder="Masukkan kata sandi"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={isSubmitting}
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="h-[44px] w-[44px] shrink-0 border-[#dad9d6]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-5 w-5" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                className="min-h-[44px] w-full"
                disabled={isSubmitting}
              >
                <LogIn className="h-5 w-5" aria-hidden="true" />
                {isSubmitting ? 'Sedang Masuk...' : 'Masuk ke Aplikasi'}
              </Button>
            </form>

            <div className="border-t border-[#dad9d6] pt-3 text-center text-xs leading-relaxed text-[#63635e]">
              Belum memiliki akun? Hubungi{' '}
              <strong className="text-[#21201c]">Pengelola (ADMIN)</strong> untuk pendaftaran akun
              internal.
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
