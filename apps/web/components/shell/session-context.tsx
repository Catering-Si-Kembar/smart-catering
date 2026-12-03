'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import type { PublicUser, UserRole } from '@smart-catering/types';
import { apiClient } from '@/lib/api/client';

export interface SessionContextValue {
  readonly user: PublicUser;
  readonly role: UserRole;
  readonly isOnline: boolean;
  readonly isLoggingOut: boolean;
  readonly logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function subscribeOnline(callback: () => void): () => void {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot(): boolean {
  return window.navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

export interface SessionProviderProps {
  readonly initialUser: PublicUser;
  readonly children: ReactNode;
}

export function SessionProvider({ initialUser, children }: SessionProviderProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );

  const logout = useCallback(async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await apiClient.post('/v1/auth/logout');
    } catch {
      // Clear local navigation regardless so users are never trapped on an expired session.
    } finally {
      setIsLoggingOut(false);
      router.replace('/login');
      router.refresh();
    }
  }, [isLoggingOut, router]);

  const value = useMemo<SessionContextValue>(
    () => ({
      user: initialUser,
      role: initialUser.role,
      isOnline,
      isLoggingOut,
      logout,
    }),
    [initialUser, isOnline, isLoggingOut, logout],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used within SessionProvider');
  }
  return ctx;
}
