import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { getServerSession } from '@/lib/auth/server-session';
import { sanitizeNextPath } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Masuk',
};

type LoginPageProps = Readonly<{
  searchParams: Promise<{ next?: string | string[] }>;
}>;

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedParams = await searchParams;
  const rawNext = Array.isArray(resolvedParams.next) ? resolvedParams.next[0] : resolvedParams.next;
  const nextPath = sanitizeNextPath(rawNext, '/dashboard');

  const session = await getServerSession();
  if (session.status === 'authenticated') {
    redirect(nextPath);
  }

  return <LoginForm nextPath={nextPath} />;
}
