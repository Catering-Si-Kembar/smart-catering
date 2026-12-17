'use client';

import Image from 'next/image';
import {
  Calculator,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CookingPot,
  MessageSquareWarning,
  Receipt,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type ChatPromptIconKey =
  'recipe' | 'orders' | 'policy' | 'schedule' | 'menu' | 'estimate' | 'complaint';

export interface ChatPromptSuggestionItem {
  readonly id: string;
  readonly category: string;
  readonly prompt: string;
  readonly icon: ChatPromptIconKey;
}

const SUGGESTION_ICON_MAP: Record<ChatPromptIconKey, LucideIcon> = {
  recipe: CookingPot,
  orders: ClipboardList,
  policy: Receipt,
  schedule: CalendarDays,
  menu: UtensilsCrossed,
  estimate: Calculator,
  complaint: MessageSquareWarning,
};

const SUGGESTION_ICON_TONE_MAP: Record<ChatPromptIconKey, string> = {
  recipe: 'bg-[#fef3c7]/80 text-[#78350f] border-[#f59e0b]/30',
  orders: 'bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/20',
  policy: 'bg-[#f3f1ed] text-[#1c1917] border-[#dfdcd5]',
  schedule: 'bg-[#fef3c7]/80 text-[#78350f] border-[#f59e0b]/30',
  menu: 'bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/20',
  estimate: 'bg-[#fef3c7]/80 text-[#78350f] border-[#f59e0b]/30',
  complaint: 'bg-[#f3f1ed] text-[#1c1917] border-[#dfdcd5]',
};

export interface ChatEmptyWelcomeProps {
  readonly greeting: string;
  readonly headline: string;
  readonly subtitle: string;
  readonly suggestions: readonly ChatPromptSuggestionItem[];
  readonly disabled: boolean;
  readonly onSelectPrompt: (prompt: string) => void;
  readonly avatarSrc?: string;
  readonly avatarAlt?: string;
}

export function ChatEmptyWelcome({
  greeting,
  headline,
  subtitle,
  suggestions,
  disabled,
  onSelectPrompt,
  avatarSrc = '/ai-mascot-avatar.png',
  avatarAlt = 'Maskot Asisten AI Catering Si Kembar',
}: ChatEmptyWelcomeProps) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-start px-1 py-4 text-center sm:justify-center sm:px-4 sm:py-8">
      <div className="mb-3.5 h-16 w-16 overflow-hidden rounded-full border border-[#dfdcd5] bg-[#faf9f7] shadow-[0_2px_8px_rgba(28,25,23,0.08)] sm:mb-4 sm:h-[72px] sm:w-[72px]">
        <Image
          src={avatarSrc}
          alt={avatarAlt}
          width={72}
          height={72}
          className="h-full w-full object-cover"
          priority
        />
      </div>

      <p className="text-xs font-medium text-[#57534e] sm:text-sm">{greeting}</p>
      <h2 className="mt-1 text-lg font-bold tracking-tight text-[#1c1917] sm:text-2xl">
        {headline}
      </h2>
      <p className="mt-1 max-w-lg text-xs leading-relaxed text-[#57534e] sm:mt-1.5 sm:text-sm">
        {subtitle}
      </p>

      <div
        role="group"
        aria-label="Saran pertanyaan untuk memulai percakapan"
        className="mt-4 grid w-full grid-cols-1 gap-2 text-left sm:mt-6 sm:grid-cols-2 sm:gap-3"
      >
        {suggestions.map((item) => {
          const Icon = SUGGESTION_ICON_MAP[item.icon];
          const iconTone = SUGGESTION_ICON_TONE_MAP[item.icon];
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectPrompt(item.prompt)}
              className={cn(
                'group flex min-h-[64px] w-full flex-col justify-between gap-1.5 rounded-xl border border-[#dfdcd5] bg-white p-3 text-left shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-colors duration-150 sm:min-h-[76px] sm:gap-2 sm:p-3.5',
                'hover:border-[#991b1b]/40 hover:bg-[#faf9f7] active:scale-[0.99]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b] focus-visible:ring-offset-2',
                'disabled:opacity-50',
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                    iconTone,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-[#57534e]">{item.category}</span>
              </div>
              <p className="text-sm font-medium leading-snug text-[#1c1917] group-hover:text-[#991b1b]">
                {item.prompt}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface ChatComposerSuggestionsBarProps {
  readonly suggestions: readonly ChatPromptSuggestionItem[];
  readonly disabled: boolean;
  readonly isOpen: boolean;
  readonly onToggleOpen: () => void;
  readonly onSelectPrompt: (prompt: string) => void;
}

export function ChatComposerSuggestionsBar({
  suggestions,
  disabled,
  isOpen,
  onToggleOpen,
  onSelectPrompt,
}: ChatComposerSuggestionsBarProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={isOpen}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-md bg-transparent px-2 text-xs font-semibold text-[#57534e] transition-colors duration-150 hover:bg-[#1c1917]/[0.05] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b] sm:min-h-[26px] sm:px-1.5"
        >
          <span>Saran cepat</span>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {isOpen ? (
        <div
          role="group"
          aria-label="Saran pertanyaan cepat di atas kotak pesan"
          className="-mx-1 flex items-center gap-1.5 overflow-x-auto bg-transparent px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {suggestions.map((item) => {
            const Icon = SUGGESTION_ICON_MAP[item.icon];
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectPrompt(item.prompt)}
                className={cn(
                  'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#dfdcd5]/80 bg-transparent px-3 py-1.5 text-xs font-medium text-[#57534e] transition-colors duration-150 sm:min-h-[34px]',
                  'hover:border-[#991b1b]/40 hover:bg-[#991b1b]/[0.04] hover:text-[#991b1b] active:scale-[0.98]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b] focus-visible:ring-offset-1',
                  'disabled:opacity-50',
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                <span>{item.prompt}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
