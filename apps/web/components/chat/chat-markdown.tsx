'use client';

import type { ReactNode } from 'react';
import { parseChatMarkdownBlocks, type TableAlign } from '@/lib/chat-markdown';
import { cn } from '@/lib/utils';

const INLINE_TOKEN_RE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w]))/g;

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(INLINE_TOKEN_RE.source, 'g');

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token.length}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#21201c]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[#ecebe7] px-1.5 py-0.5 font-mono text-[0.85em] font-medium text-[#21201c]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function alignmentClass(align: TableAlign | undefined): string {
  if (align === 'right') {
    return 'text-right';
  }
  if (align === 'center') {
    return 'text-center';
  }
  return 'text-left';
}

export interface ChatMarkdownProps {
  readonly content: string;
  readonly className?: string;
  readonly compact?: boolean;
}

export function ChatMarkdown({ content, className, compact = false }: ChatMarkdownProps) {
  const blocks = parseChatMarkdownBlocks(content);

  if (blocks.length === 0) {
    return (
      <p
        className={cn(
          'whitespace-pre-wrap break-words',
          compact ? 'text-[13.5px] leading-[1.6] sm:text-[14px]' : 'text-[15px] leading-relaxed',
          className,
        )}
      >
        {content}
      </p>
    );
  }

  return (
    <div
      className={cn(
        'break-words text-[#21201c]',
        compact
          ? 'space-y-1.5 text-[13.5px] leading-[1.6] sm:text-[14px]'
          : 'space-y-2.5 text-[15px] leading-relaxed',
        className,
      )}
    >
      {blocks.map((block, blockIdx) => {
        if (block.type === 'heading') {
          return (
            <p
              key={`h-${blockIdx}`}
              className={cn(
                'font-semibold text-[#21201c]',
                compact
                  ? block.level === 1
                    ? 'text-[14.5px]'
                    : 'text-[13.5px] sm:text-[14px]'
                  : block.level === 1
                    ? 'text-base font-bold'
                    : 'text-[15px] font-bold',
              )}
            >
              {renderInlineMarkdown(block.text)}
            </p>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul
              key={`ul-${blockIdx}`}
              className={cn('list-disc pl-4.5', compact ? 'space-y-1' : 'space-y-1.5 pl-5')}
            >
              {block.items.map((item, itemIdx) => (
                <li
                  key={`uli-${itemIdx}`}
                  className={compact ? 'leading-[1.55]' : 'leading-relaxed'}
                >
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol
              key={`ol-${blockIdx}`}
              className={cn('list-decimal pl-4.5', compact ? 'space-y-1' : 'space-y-1.5 pl-5')}
            >
              {block.items.map((item, itemIdx) => (
                <li
                  key={`oli-${itemIdx}`}
                  className={compact ? 'leading-[1.55]' : 'leading-relaxed'}
                >
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={`tbl-${blockIdx}`}
              className="my-2 overflow-x-auto rounded-xl border border-[#dad9d6] bg-white"
            >
              <table className="w-full border-collapse text-xs sm:text-[13px]">
                <thead className="border-b border-[#dad9d6] bg-[#f4f3f0]">
                  <tr>
                    {block.headers.map((header, colIdx) => (
                      <th
                        key={`th-${colIdx}`}
                        scope="col"
                        className={cn(
                          'whitespace-nowrap px-2.5 py-1.5 text-xs font-bold text-[#21201c]',
                          alignmentClass(block.alignments[colIdx]),
                        )}
                      >
                        {renderInlineMarkdown(header)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ecebe7]">
                  {block.rows.map((row, rowIdx) => (
                    <tr
                      key={`tr-${rowIdx}`}
                      className={rowIdx % 2 === 1 ? 'bg-[#fbfbfa]' : 'bg-white'}
                    >
                      {row.map((cell, colIdx) => {
                        const isCompact =
                          /^(ORD-|INV-|Rp\s?\d|\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}|\d{1,2}:\d{2})/.test(
                            cell.trim(),
                          );
                        return (
                          <td
                            key={`td-${rowIdx}-${colIdx}`}
                            className={cn(
                              'px-2.5 py-1.5 align-top tabular-nums text-[#21201c]',
                              isCompact && 'whitespace-nowrap',
                              alignmentClass(block.alignments[colIdx]),
                            )}
                          >
                            {renderInlineMarkdown(cell)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={`p-${blockIdx}`} className="leading-relaxed">
            {block.lines.map((line, lineIdx) => (
              <span key={`pl-${lineIdx}`}>
                {lineIdx > 0 ? <br /> : null}
                {renderInlineMarkdown(line)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
