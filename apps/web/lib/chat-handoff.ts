import { WA_NUMBER } from './catalog-data';
import type { ChatTimelineMessage } from './api/chat';

const TICKET_NUMBER_RE = /\bCMP-\d{6}-[A-Z0-9]{4,12}\b/gi;
const ORDER_NUMBER_RE = /\bORD-[A-Z0-9-]{6,32}\b/gi;

const ADMIN_ESCALATION_HINTS_RE =
  /\b(hubungi\s+admin|admin\s+catering|eskalasi|tiket\s+keluhan|CMP-\d{6}|belum\s+bisa\s+mengecek|tindak\s+lanjut|kendala|keluhan|refund|pengembalian)\b/i;

export function getAdminHandoffWaNumber(envOverride?: string): string {
  const raw = envOverride ?? process.env.NEXT_PUBLIC_ADMIN_WA_NUMBER ?? '';
  const digits = raw.replace(/\D/g, '').trim();
  if (digits.length >= 9) {
    return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  }
  return WA_NUMBER;
}

export function normalizeIndonesianWaDigits(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, '').trim();
  if (digits.length < 9 || digits.length > 16) return null;
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function stripMarkdownForWhatsApp(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractLatestTicketNumber(messages: readonly ChatTimelineMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const matches = messages[i]?.text.match(TICKET_NUMBER_RE);
    if (matches && matches.length > 0) {
      return matches[matches.length - 1]!.toUpperCase();
    }
  }
  return null;
}

export function extractLatestOrderNumber(
  messages: readonly ChatTimelineMessage[],
  verifiedOrderNumber?: string | null,
): string | null {
  const verified = verifiedOrderNumber?.trim();
  if (verified) return verified.toUpperCase();
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const matches = messages[i]?.text.match(ORDER_NUMBER_RE);
    if (matches && matches.length > 0) {
      return matches[matches.length - 1]!.toUpperCase();
    }
  }
  return null;
}

export function shouldSuggestAdminHandoff(message: ChatTimelineMessage): boolean {
  if (message.sender !== 'assistant') return false;
  if (message.isFallback) return true;
  if (message.intent === 'complaint') return true;
  return ADMIN_ESCALATION_HINTS_RE.test(message.text);
}

function truncateText(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

export function buildCustomerHandoffSummary(params: {
  readonly messages: readonly ChatTimelineMessage[];
  readonly verifiedOrderNumber?: string | null;
  readonly customerNote?: string;
}): string {
  const ticketNumber = extractLatestTicketNumber(params.messages);
  const orderNumber = extractLatestOrderNumber(params.messages, params.verifiedOrderNumber);

  const userMessages = params.messages
    .filter((msg) => msg.sender === 'user')
    .map((msg) => msg.text.trim())
    .filter(Boolean);
  const recentUserPoints = userMessages.slice(-3);

  const lastAssistant = [...params.messages].reverse().find((msg) => msg.sender === 'assistant');

  const lines: string[] = [
    'Halo Admin Catering Si Kembar Jogja,',
    'Saya ingin melanjutkan penanganan dari Customer Service web (/tanya) dengan ringkasan berikut:',
    '',
    '*RINGKASAN PERCAKAPAN*',
  ];

  if (ticketNumber) {
    lines.push(`No. Tiket Keluhan: ${ticketNumber}`);
  }
  if (orderNumber) {
    lines.push(`No. Pesanan: ${orderNumber}`);
  }

  if (recentUserPoints.length > 0) {
    const joined = recentUserPoints.map((point) => truncateText(point, 120)).join(' | ');
    lines.push(`Detail Pelanggan: ${truncateText(joined, 280)}`);
  } else {
    lines.push('Detail Pelanggan: Membutuhkan bantuan langsung admin.');
  }

  if (lastAssistant) {
    const plainAssistant = stripMarkdownForWhatsApp(lastAssistant.text);
    const firstParagraph = plainAssistant.split('\n')[0] ?? plainAssistant;
    lines.push(`Ringkasan Asisten AI: ${truncateText(firstParagraph, 220)}`);
  }

  const note = params.customerNote?.trim();
  if (note) {
    lines.push(`Catatan Tambahan: ${truncateText(note, 200)}`);
  }

  lines.push('', 'Mohon bantuannya untuk tindak lanjut ya, terima kasih.');
  return lines.join('\n');
}

export function buildAdminHandoffWhatsAppUrl(summaryText: string, envOverride?: string): string {
  const adminDigits = getAdminHandoffWaNumber(envOverride);
  return `https://wa.me/${adminDigits}?text=${encodeURIComponent(summaryText)}`;
}

export function buildAdminReplyWhatsAppDraft(ticket: {
  readonly ticketNumber: string;
  readonly customerName: string;
  readonly orderNumber: string | null;
  readonly summary: string;
}): string {
  const name = ticket.customerName.trim() || 'Kak';
  const orderClause = ticket.orderNumber ? ` untuk pesanan ${ticket.orderNumber}` : '';
  const shortTopic = truncateText(ticket.summary, 140);
  return [
    `Halo ${name},`,
    `Kami dari Admin Catering Si Kembar Jogja menindaklanjuti laporan tiket ${ticket.ticketNumber}${orderClause}.`,
    '',
    `Terkait kendala: "${shortTopic}"`,
    '',
    'Mohon maaf atas ketidaknyamanannya. Saat ini tim kami sedang memeriksa langsung agar bisa segera diselesaikan. Ada detail tambahan yang ingin disampaikan?',
  ].join('\n');
}

export function buildCustomerReplyWhatsAppUrl(
  rawPhone: string | null | undefined,
  message: string,
): string | null {
  const digits = normalizeIndonesianWaDigits(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
