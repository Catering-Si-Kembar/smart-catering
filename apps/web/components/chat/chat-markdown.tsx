'use client';

import type { ReactNode } from 'react';
import { parseChatMarkdownBlocks, type TableAlign } from '@/lib/chat-markdown';
import { cn } from '@/lib/utils';

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;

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
    } else if (token.startsWith('*') && token.endsWith('*')) {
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
}

export function ChatMarkdown({ content, className }: ChatMarkdownProps) {
  const blocks = parseChatMarkdownBlocks(content);

  if (blocks.length === 0) {
    return (
      <p className={cn('whitespace-pre-wrap break-words text-[15px] leading-relaxed', className)}>
        {content}
      </p>
    );
  }

  return (
    <div
      className={cn(
        'space-y-2.5 break-words text-[15px] leading-relaxed text-[#21201c]',
        className,
      )}
    >
      {blocks.map((block, blockIdx) => {
        if (block.type === 'heading') {
          return (
            <p
              key={`h-${blockIdx}`}
              className={cn(
                'font-bold text-[#21201c]',
                block.level === 1 ? 'text-base' : 'text-[15px]',
              )}
            >
              {renderInlineMarkdown(block.text)}
            </p>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={`ul-${blockIdx}`} className="list-disc space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={`uli-${itemIdx}`} className="leading-relaxed">
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={`ol-${blockIdx}`} className="list-decimal space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={`oli-${itemIdx}`} className="leading-relaxed">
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
