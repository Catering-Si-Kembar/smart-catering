'use client';

import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusTone = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface StatusBannerProps {
  readonly tone?: StatusTone;
  readonly title: string;
  readonly detail?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly className?: string;
}

const TONE_CONFIG: Record<
  StatusTone,
  {
    readonly icon: LucideIcon;
    readonly containerClass: string;
    readonly iconClass: string;
    readonly titleClass: string;
    readonly textClass: string;
  }
> = {
  info: {
    icon: Info,
    containerClass: 'bg-[#f8fafc] border-[#cbd5e1] text-[#0f172a]',
    iconClass: 'text-[#1e3a8a]',
    titleClass: 'text-[#0f172a]',
    textClass: 'text-[#334155]',
  },
  loading: {
    icon: Loader2,
    containerClass: 'bg-muted border-border text-foreground',
    iconClass: 'text-primary animate-spin',
    titleClass: 'text-foreground',
    textClass: 'text-muted-foreground',
  },
  success: {
    icon: CheckCircle2,
    containerClass: 'bg-[#ecfdf5] border-[#166534]/30 text-[#14532d]',
    iconClass: 'text-[#15803d]',
    titleClass: 'text-[#14532d]',
    textClass: 'text-[#166534]',
  },
  warning: {
    icon: AlertTriangle,
    containerClass: 'bg-[#fef3c7] border-[#f59e0b]/60 text-[#78350f]',
    iconClass: 'text-[#b45309]',
    titleClass: 'text-[#78350f]',
    textClass: 'text-[#92400e]',
  },
  error: {
    icon: AlertCircle,
    containerClass: 'bg-[#fef2f2] border-[#991b1b]/35 text-[#7f1d1d]',
    iconClass: 'text-[#991b1b]',
    titleClass: 'text-[#7f1d1d]',
    textClass: 'text-[#991b1b]',
  },
};

export function StatusBanner({
  tone = 'info',
  title,
  detail,
  actionLabel,
  onAction,
  className,
}: StatusBannerProps) {
  const config = TONE_CONFIG[tone];
  const Icon = config.icon;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-5 sm:flex-row sm:items-center sm:justify-between',
        config.containerClass,
        className,
      )}
    >
      <div className="flex items-start gap-3.5">
        <Icon className={cn('mt-0.5 h-6 w-6 shrink-0', config.iconClass)} aria-hidden="true" />
        <div className="space-y-1">
          <p className={cn('text-base font-bold leading-snug', config.titleClass)}>{title}</p>
          {detail ? (
            <p className={cn('text-[15px] leading-relaxed', config.textClass)}>{detail}</p>
          ) : null}
        </div>
      </div>

      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-current/25 bg-white px-4 py-2 text-[15px] font-semibold text-foreground shadow-2xs transition hover:bg-muted"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
