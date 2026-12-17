import type { WahaAudience, WahaRagSourceItem, WahaResolvedActorRole } from './types.js';

const TABLE_SEPARATOR_CELL_PATTERN = /^:?-{1,}:?$/;
const HEADING_PATTERN = /^#{1,6}\s+(.+?)\s*#*$/;
const HORIZONTAL_RULE_PATTERN = /^(?:[-*_]\s*){3,}$/;
const BULLET_LINE_PATTERN = /^(\s*)[-*+]\s+(.*)$/;
const SUBTITLE_HEADER_PATTERN = /^(?:pemesan|pelanggan|customer|nama(?:\s+pemesan)?)$/i;

function splitTableRow(rawLine: string): string[] | null {
  const trimmed = rawLine.trim();
  if (!trimmed.includes('|')) {
    return null;
  }

  let content = trimmed;
  if (content.startsWith('|')) {
    content = content.slice(1);
  }
  if (content.endsWith('|') && !content.endsWith('\\|')) {
    content = content.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (ch === '\\' && content[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorRow(rawLine: string, expectedCols?: number): boolean {
  const cells = splitTableRow(rawLine);
  if (!cells || cells.length < 2) {
    return false;
  }
  if (expectedCols !== undefined && cells.length !== expectedCols) {
    return false;
  }
  return cells.every((cell) => TABLE_SEPARATOR_CELL_PATTERN.test(cell));
}

function stripOuterBoldMarkers(text: string): string {
  let result = text.trim();
  while (
    (result.startsWith('**') && result.endsWith('**') && result.length > 4) ||
    (result.startsWith('__') && result.endsWith('__') && result.length > 4)
  ) {
    result = result.slice(2, -2).trim();
  }
  while (result.startsWith('*') && result.endsWith('*') && result.length > 2) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

function formatInlineMarkdownForWhatsapp(rawText: string): string {
  let text = rawText;

  // Convert Markdown links [label](url) -> label (url)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    const cleanLabel = label.trim();
    const cleanUrl = url.trim();
    if (/^(?:https?:\/\/|mailto:)/i.test(cleanUrl)) {
      return `${cleanLabel} (${cleanUrl})`;
    }
    return cleanLabel;
  });

  // Strip inline code backticks (`DRAFT` -> DRAFT) for cleaner WhatsApp reading
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => code.trim());

  // Convert Markdown bold (**text** and __text__) -> WhatsApp native *text*
  text = text.replace(/\*\*([^*\n]+?)\*\*/g, (_match, inner: string) => {
    const trimmed = inner.trim();
    return trimmed.length > 0 ? `*${trimmed}*` : '';
  });
  text = text.replace(/(^|[^\w])__([^_\n]+?)__(?!\w)/g, (_match, prefix: string, inner: string) => {
    const trimmed = inner.trim();
    return trimmed.length > 0 ? `${prefix}*${trimmed}*` : prefix;
  });

  // Convert Markdown strikethrough (~~text~~) -> WhatsApp native ~text~
  text = text.replace(/~~([^~\n]+?)~~/g, (_match, inner: string) => {
    const trimmed = inner.trim();
    return trimmed.length > 0 ? `~${trimmed}~` : '';
  });

  return text;
}

function formatTableForWhatsapp(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string[] {
  const cleanHeaders = headers.map((header) =>
    stripOuterBoldMarkers(formatInlineMarkdownForWhatsapp(header)),
  );

  if (rows.length === 0) {
    return [];
  }

  // 2-column tables (e.g. Bahan | Kebutuhan, Kolom | Nilai, Poin | Keterangan) -> compact bullet list
  if (cleanHeaders.length === 2) {
    const lines: string[] = [];
    for (const row of rows) {
      const key = stripOuterBoldMarkers(formatInlineMarkdownForWhatsapp(row[0] ?? ''));
      const value = formatInlineMarkdownForWhatsapp(row[1] ?? '').trim();
      if (!key && !value) {
        continue;
      }
      if (key && value) {
        lines.push(`• *${key}*: ${value}`);
      } else {
        lines.push(`• ${key || value}`);
      }
    }
    return lines;
  }

  // 3+ column tables (e.g. Orders or Invoices) -> scannable numbered cards
  const subtitleColIndex = cleanHeaders.findIndex(
    (header, index) => index > 0 && SUBTITLE_HEADER_PATTERN.test(header),
  );

  const output: string[] = [];
  rows.forEach((row, rowIndex) => {
    const primary = stripOuterBoldMarkers(formatInlineMarkdownForWhatsapp(row[0] ?? ''));
    const subtitle =
      subtitleColIndex > 0
        ? stripOuterBoldMarkers(formatInlineMarkdownForWhatsapp(row[subtitleColIndex] ?? ''))
        : '';

    const titleParts: string[] = [];
    if (primary) {
      titleParts.push(`*${primary}*`);
    }
    if (subtitle) {
      titleParts.push(subtitle);
    }

    const headerLine =
      titleParts.length > 0
        ? `${rowIndex + 1}. ${titleParts.join(' - ')}`
        : `${rowIndex + 1}. Data #${rowIndex + 1}`;

    const cardLines: string[] = [headerLine];
    for (let col = 1; col < cleanHeaders.length; col += 1) {
      if (col === subtitleColIndex) {
        continue;
      }
      const label = cleanHeaders[col] ?? '';
      const value = formatInlineMarkdownForWhatsapp(row[col] ?? '').trim();
      if (!value) {
        continue;
      }
      if (label) {
        cardLines.push(`   • ${label}: ${value}`);
      } else {
        cardLines.push(`   • ${value}`);
      }
    }

    if (output.length > 0) {
      output.push('');
    }
    output.push(...cardLines);
  });

  return output;
}

/**
 * Converts GitHub-Flavored Markdown (tables, headings, double-asterisk bold,
 * inline code, bullets) emitted by the RAG assistant into clean, native
 * WhatsApp formatting without altering web `/chat` Markdown rendering.
 */
export function formatMarkdownForWhatsapp(rawReply: string): string {
  if (typeof rawReply !== 'string') {
    return '';
  }

  const normalized = rawReply.replace(/\r\n?/g, '\n').trim();
  if (normalized.length === 0) {
    return '';
  }

  const lines = normalized.split('\n');
  const outputLines: string[] = [];
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    // Preserve fenced code blocks verbatim
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      outputLines.push(line);
      continue;
    }
    if (inCodeFence) {
      outputLines.push(line);
      continue;
    }

    // Detect Markdown table block: header row + separator row + 0..N data rows
    const headerCells = splitTableRow(line);
    const nextLine = lines[i + 1];
    if (
      headerCells &&
      headerCells.length >= 2 &&
      nextLine !== undefined &&
      isTableSeparatorRow(nextLine, headerCells.length)
    ) {
      const tableRows: string[][] = [];
      let cursor = i + 2;
      while (cursor < lines.length) {
        const candidateLine = lines[cursor] ?? '';
        if (candidateLine.trim().length === 0) {
          break;
        }
        const cells = splitTableRow(candidateLine);
        if (!cells || cells.length < 2) {
          break;
        }
        tableRows.push(cells);
        cursor += 1;
      }

      const formattedTable = formatTableForWhatsapp(headerCells, tableRows);
      if (formattedTable.length > 0) {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
          outputLines.push('');
        }
        outputLines.push(...formattedTable);
      }

      i = cursor - 1;
      continue;
    }

    // Blank line
    if (trimmed.length === 0) {
      outputLines.push('');
      continue;
    }

    // Horizontal rule -> visual spacing
    if (HORIZONTAL_RULE_PATTERN.test(trimmed)) {
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      continue;
    }

    // Markdown headings (### Title) -> WhatsApp bold *Title*
    const headingMatch = HEADING_PATTERN.exec(trimmed);
    if (headingMatch) {
      const headingText = stripOuterBoldMarkers(
        formatInlineMarkdownForWhatsapp(headingMatch[1] ?? ''),
      );
      if (headingText.length > 0) {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
          outputLines.push('');
        }
        outputLines.push(`*${headingText}*`);
      }
      continue;
    }

    // Markdown bullet list (- item / * item) -> clean WhatsApp bullet (• item)
    const bulletMatch = BULLET_LINE_PATTERN.exec(line);
    if (bulletMatch) {
      const indent = (bulletMatch[1] ?? '').length >= 2 ? '  ' : '';
      const body = formatInlineMarkdownForWhatsapp(bulletMatch[2] ?? '').trim();
      outputLines.push(`${indent}• ${body}`);
      continue;
    }

    // Regular paragraph / numbered line
    outputLines.push(formatInlineMarkdownForWhatsapp(line));
  }

  return outputLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface WahaDebugFooterInput {
  readonly userRole: WahaResolvedActorRole;
  readonly audience?: WahaAudience;
  readonly aiVersion?: 'v1' | 'v2';
  readonly aiStatus?: string;
  readonly agentId?: string | null;
  readonly intent?: string | null;
  readonly confidence?: number | null;
  readonly skillsUsed?: readonly string[];
  readonly isRelevant: boolean;
  readonly isFallback: boolean;
  readonly toolsCalled: readonly string[];
  readonly sources: readonly WahaRagSourceItem[];
  readonly latencyMs?: number;
  readonly requestId?: string;
  readonly fallbackErrorCode?: string;
}

const MAX_DEBUG_SOURCES_SHOWN = 4;

const AGENT_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  knowledge_agent: 'Knowledge Agent',
  transaction_agent: 'Transaction Agent',
  complaint_agent: 'Complaint Agent',
  operations_agent: 'Operations Agent',
};

function formatAgentLabelForDebug(input: WahaDebugFooterInput): string {
  const normalizedAgent = input.agentId?.trim() ?? '';
  let baseLabel: string;
  if (normalizedAgent.length > 0) {
    baseLabel = AGENT_DISPLAY_NAMES[normalizedAgent] ?? normalizedAgent;
  } else if (input.aiStatus === 'access_denied') {
    baseLabel = 'RBAC Guard';
  } else if (input.aiStatus === 'rejected' || !input.isRelevant) {
    baseLabel = 'OOD Guard';
  } else if (input.aiStatus === 'clarification') {
    baseLabel = 'Clarification Handler';
  } else if (input.isFallback) {
    baseLabel = 'Fallback Handler';
  } else {
    baseLabel = 'General Handler';
  }

  const details: string[] = [];
  const normalizedIntent = input.intent?.trim() ?? '';
  if (normalizedIntent.length > 0) {
    details.push(normalizedIntent);
  }
  if (
    typeof input.confidence === 'number' &&
    Number.isFinite(input.confidence) &&
    input.confidence >= 0 &&
    input.confidence <= 1
  ) {
    details.push(`${Math.round(input.confidence * 100)}%`);
  }

  return details.length > 0 ? `${baseLabel} (${details.join(' · ')})` : baseLabel;
}

function formatLatencyForWhatsapp(latencyMs: number | undefined): string | null {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return null;
  }
  const rounded = Math.round(latencyMs);
  if (rounded < 1_000) {
    return `${rounded} ms`;
  }
  const seconds = (rounded / 1_000).toFixed(1).replace('.', ',');
  return `${seconds} dtk`;
}

function formatSingleSourceForDebug(item: WahaRagSourceItem): string | null {
  const source = item.source.trim();
  if (source.length === 0) {
    return null;
  }

  const ref = item.referenceId?.trim();
  if (ref) {
    return `${source} (${ref})`;
  }

  const details: string[] = [];
  const rawVersion = item.version?.trim();
  if (rawVersion) {
    details.push(rawVersion.toLowerCase().startsWith('v') ? rawVersion : `v${rawVersion}`);
  }
  const status = item.validationStatus?.trim();
  if (status) {
    details.push(status);
  }

  return details.length > 0 ? `${source} (${details.join(', ')})` : source;
}

/**
 * Formats a compact QA/demo RAG debug footer (Style C) appended to outbound
 * WhatsApp replies when `WAHA_BOT_DEBUG=true`. Never includes secrets or PII.
 */
export function formatWahaDebugFooter(input: WahaDebugFooterInput): string {
  const uniqueTools: string[] = [];
  const seenTools = new Set<string>();
  for (const rawTool of input.toolsCalled) {
    const tool = rawTool.trim();
    if (tool.length > 0 && !seenTools.has(tool)) {
      seenTools.add(tool);
      uniqueTools.push(tool);
    }
  }

  let toolLine: string;
  if (!input.isRelevant && uniqueTools.length === 0) {
    toolLine = '• Tool: - (disaring AI-02, 0 panggilan LLM)';
  } else if (input.aiStatus === 'access_denied' && uniqueTools.length === 0) {
    toolLine = '• Tool: - (ditolak RBAC, 0 panggilan tool)';
  } else if (uniqueTools.length > 0) {
    toolLine = `• Tool: ${uniqueTools.join(', ')}`;
  } else {
    toolLine = '• Tool: -';
  }

  const uniqueSources: string[] = [];
  const seenSources = new Set<string>();
  for (const rawSource of input.sources) {
    const formatted = formatSingleSourceForDebug(rawSource);
    if (formatted && !seenSources.has(formatted)) {
      seenSources.add(formatted);
      uniqueSources.push(formatted);
    }
  }

  let sourceSummary = '-';
  if (uniqueSources.length > 0) {
    const visible = uniqueSources.slice(0, MAX_DEBUG_SOURCES_SHOWN);
    const remaining = uniqueSources.length - visible.length;
    sourceSummary =
      remaining > 0 ? `${visible.join(', ')} (+${remaining} lainnya)` : visible.join(', ');
  }

  const isV2 = input.aiVersion === 'v2';

  let modeLabel: string;
  if (input.aiStatus === 'access_denied') {
    modeLabel = 'Access Denied';
  } else if (input.aiStatus === 'clarification') {
    modeLabel = 'Clarification';
  } else if (!input.isRelevant) {
    modeLabel = 'OOD Rejected';
  } else if (input.isFallback) {
    modeLabel = input.fallbackErrorCode ? `Fallback (${input.fallbackErrorCode})` : 'Fallback';
  } else {
    modeLabel = isV2 ? 'AI V2' : 'RAG Live';
  }

  const actorPart = input.audience ? `${input.audience} (${input.userRole})` : input.userRole;
  const infoParts: string[] = [actorPart, modeLabel];
  const latencyLabel = formatLatencyForWhatsapp(input.latencyMs);
  if (latencyLabel) {
    infoParts.push(latencyLabel);
  }
  const compactReqId = (input.requestId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
  if (compactReqId.length > 0) {
    infoParts.push(`#${compactReqId}`);
  }

  if (isV2) {
    const uniqueSkills: string[] = [];
    const seenSkills = new Set<string>();
    for (const rawSkill of input.skillsUsed ?? []) {
      const skill = rawSkill.trim();
      if (skill.length > 0 && !seenSkills.has(skill)) {
        seenSkills.add(skill);
        uniqueSkills.push(skill);
      }
    }

    return [
      '──────────',
      '_🛠️ Debug AI V2_',
      `• Agent: ${formatAgentLabelForDebug(input)}`,
      `• Skill: ${uniqueSkills.length > 0 ? uniqueSkills.join(', ') : '-'}`,
      toolLine,
      `• Sumber: ${sourceSummary}`,
      `• Info: ${infoParts.join(' · ')}`,
    ].join('\n');
  }

  return [
    '──────────',
    '_🛠️ Debug RAG_',
    toolLine,
    `• Sumber: ${sourceSummary}`,
    `• Info: ${infoParts.join(' · ')}`,
  ].join('\n');
}
