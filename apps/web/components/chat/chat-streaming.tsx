'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ChatMarkdown } from '@/components/chat/chat-markdown';
import { cn } from '@/lib/utils';

export function ChatTypingIndicator(props: {
  readonly label?: string;
  readonly className?: string;
}) {
  const label = props.label ?? 'Asisten Smart Catering';
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'mr-auto inline-flex max-w-full flex-col gap-2 rounded-2xl border border-[#dfdcd5] bg-white px-4 py-3 text-[#1c1917] shadow-[0_2px_10px_-4px_rgba(28,25,23,0.08)]',
        props.className,
      )}
    >
      <div className="flex items-center gap-2 text-xs font-bold text-[#991b1b]">
        <Image
          src="/ai-mascot-avatar.png"
          alt=""
          width={24}
          height={24}
          loading="eager"
          className="h-6 w-6 shrink-0 rounded-full border border-[#dfdcd5] bg-[#faf9f7] object-cover"
        />
        <span>{label}</span>
      </div>
      <div className="flex items-center gap-2.5 pl-0.5">
        <span className="inline-flex items-center gap-1.5" aria-hidden="true">
          <span className="sc-typing-dot" />
          <span className="sc-typing-dot" />
          <span className="sc-typing-dot" />
        </span>
        <span className="text-xs font-medium text-[#57534e]">Sedang mengetik...</span>
      </div>
    </div>
  );
}

export function StreamingChatMarkdown(props: {
  readonly content: string;
  readonly animate: boolean;
  readonly compact?: boolean;
  readonly className?: string;
  readonly onProgress?: () => void;
  readonly onComplete?: () => void;
}) {
  const { content, animate, compact = false, className, onProgress, onComplete } = props;
  const [streamedChars, setStreamedChars] = useState<number>(0);

  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onProgressRef.current = onProgress;
    onCompleteRef.current = onComplete;
  }, [onProgress, onComplete]);

  useEffect(() => {
    if (!animate) {
      return;
    }

    const total = content.length;
    if (
      total === 0 ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      const immediateRaf = window.requestAnimationFrame(() => {
        setStreamedChars(total);
        onCompleteRef.current?.();
      });
      return () => {
        window.cancelAnimationFrame(immediateRaf);
      };
    }

    let rafId = 0;
    let cursor = 0;
    let lastTime = 0;
    let lastProgressEmit = 0;
    // Target ~0.7s for short replies up to ~1.8s for long detailed replies.
    const targetDurationMs = Math.min(1800, Math.max(650, total * 8));
    const charsPerMs = Math.max(0.08, total / targetDurationMs);

    const step = (now: number) => {
      if (lastTime === 0) {
        lastTime = now;
      }
      const elapsed = Math.min(48, Math.max(12, now - lastTime));
      lastTime = now;

      let next = Math.min(total, cursor + Math.max(2, Math.ceil(elapsed * charsPerMs)));
      // Snap forward cleanly to nearest whitespace when within 4 chars so markdown words don't flicker mid-token.
      if (next < total) {
        const spaceAhead = content.indexOf(' ', next);
        if (spaceAhead !== -1 && spaceAhead - next <= 4) {
          next = spaceAhead + 1;
        }
      }

      cursor = next;
      setStreamedChars(cursor);

      if (now - lastProgressEmit > 90) {
        lastProgressEmit = now;
        onProgressRef.current?.();
      }

      if (cursor < total) {
        rafId = window.requestAnimationFrame(step);
      } else {
        onProgressRef.current?.();
        onCompleteRef.current?.();
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [animate, content]);

  const isStreaming = animate && streamedChars < content.length;
  const displayText = isStreaming ? content.slice(0, streamedChars) : content;

  return (
    <div className={className}>
      <ChatMarkdown content={displayText} compact={compact} />
      {isStreaming ? <span className="sc-stream-caret" aria-hidden="true" /> : null}
    </div>
  );
}
