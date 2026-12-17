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
        'flex flex-col gap-2 rounded-xl border px-3.5 py-2.5 shadow-[0_1px_2px_rgba(28,25,23,0.05)] sm:flex-row sm:items-center sm:justify-between sm:gap-3',
        config.containerClass,
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', config.iconClass)} aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <p className={cn('text-[13px] font-semibold leading-snug', config.titleClass)}>{title}</p>
          {detail ? (
            <p className={cn('text-xs leading-relaxed', config.textClass)}>{detail}</p>
          ) : null}
        </div>
      </div>

      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-[#1c1917]/[0.14] bg-white px-3 py-1 text-xs font-semibold text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.08)] transition-[background-color,transform] duration-150 active:scale-[0.97] hover:bg-[#faf9f7] sm:min-h-[30px]"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
