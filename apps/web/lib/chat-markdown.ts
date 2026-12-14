export type TableAlign = 'left' | 'center' | 'right';

export type MarkdownBlock =
  | Readonly<{ type: 'heading'; level: number; text: string }>
  | Readonly<{ type: 'paragraph'; lines: readonly string[] }>
  | Readonly<{ type: 'ul'; items: readonly string[] }>
  | Readonly<{ type: 'ol'; items: readonly string[] }>
  | Readonly<{
      type: 'table';
      headers: readonly string[];
      alignments: readonly TableAlign[];
      rows: readonly (readonly string[])[];
    }>;

const TABLE_DELIMITER_CELL = /^:?-{2,}:?$/;
const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const UL_ITEM_RE = /^\s*[-*•]\s+(.+)$/;
const OL_ITEM_RE = /^\s*\d+[.)]\s+(.+)$/;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

function isTableDelimiterLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) {
    return false;
  }
  const cells = splitTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => TABLE_DELIMITER_CELL.test(cell));
}

function parseTableAlignments(line: string): TableAlign[] {
  return splitTableRow(line).map((cell) => {
    const startsColon = cell.startsWith(':');
    const endsColon = cell.endsWith(':');
    if (startsColon && endsColon) {
      return 'center';
    }
    if (endsColon) {
      return 'right';
    }
    return 'left';
  });
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) {
    return false;
  }
  return splitTableRow(trimmed).length >= 2;
}

export function parseChatMarkdownBlocks(content: string): readonly MarkdownBlock[] {
  const rawLines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const nextLine = rawLines[i + 1] ?? '';
    if (looksLikeTableRow(line) && isTableDelimiterLine(nextLine)) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(nextLine);
      i += 2;
      const rows: string[][] = [];
      while (i < rawLines.length) {
        const candidate = rawLines[i] ?? '';
        if (!candidate.trim() || !looksLikeTableRow(candidate)) {
          break;
        }
        const cells = splitTableRow(candidate);
        const normalizedRow = headers.map((_, colIdx) => cells[colIdx] ?? '');
        rows.push(normalizedRow);
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1]!.length,
        text: headingMatch[2]!.trim(),
      });
      i += 1;
      continue;
    }

    if (UL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < rawLines.length) {
        const match = UL_ITEM_RE.exec(rawLines[i] ?? '');
        if (!match) {
          break;
        }
        items.push(match[1]!.trim());
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (OL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < rawLines.length) {
        const match = OL_ITEM_RE.exec(rawLines[i] ?? '');
        if (!match) {
          break;
        }
        items.push(match[1]!.trim());
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < rawLines.length) {
      const current = rawLines[i] ?? '';
      const curTrimmed = current.trim();
      if (!curTrimmed) {
        break;
      }
      if (
        HEADING_RE.test(curTrimmed) ||
        UL_ITEM_RE.test(current) ||
        OL_ITEM_RE.test(current) ||
        (looksLikeTableRow(current) && isTableDelimiterLine(rawLines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(current);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    } else {
      i += 1;
    }
  }

  return blocks;
}
