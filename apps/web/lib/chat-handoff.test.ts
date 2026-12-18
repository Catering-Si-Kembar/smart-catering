import { describe, expect, it } from 'vitest';
import type { ChatTimelineMessage } from './api/chat';
import {
  buildAdminHandoffWhatsAppUrl,
  buildAdminReplyWhatsAppDraft,
  buildCustomerHandoffSummary,
  buildCustomerReplyWhatsAppUrl,
  extractLatestOrderNumber,
  extractLatestTicketNumber,
  getAdminHandoffWaNumber,
  normalizeIndonesianWaDigits,
  shouldSuggestAdminHandoff,
} from './chat-handoff';
import { WA_NUMBER } from './catalog-data';

const SAMPLE_MESSAGES: readonly ChatTimelineMessage[] = [
  {
    id: 'm1',
    sender: 'user',
    text: 'Pesanan saya ORD-20261215-001 kemarin ayamnya kurang 5 box.',
    createdAt: '2026-12-18T01:50:00.000Z',
  },
  {
    id: 'm2',
    sender: 'assistant',
    text: 'Maaf ya Kak. Laporan sudah kami catat dengan tiket **CMP-202612-AB12** dan diteruskan ke admin Catering Si Kembar.',
    createdAt: '2026-12-18T01:50:03.000Z',
    intent: 'complaint',
  },
];

describe('chat-handoff helpers', () => {
  it('resolves admin WA number from override or landing WA_NUMBER fallback', () => {
    expect(getAdminHandoffWaNumber('')).toBe(WA_NUMBER);
    expect(getAdminHandoffWaNumber('0813-8304-0350')).toBe('6281383040350');
    expect(getAdminHandoffWaNumber('+62 812 9999 8888')).toBe('6281299998888');
  });

  it('extracts ticket and order numbers from conversation messages', () => {
    expect(extractLatestTicketNumber(SAMPLE_MESSAGES)).toBe('CMP-202612-AB12');
    expect(extractLatestOrderNumber(SAMPLE_MESSAGES)).toBe('ORD-20261215-001');
    expect(extractLatestOrderNumber(SAMPLE_MESSAGES, 'ORD-VERIFIED-09')).toBe('ORD-VERIFIED-09');
  });

  it('detects when assistant reply warrants an admin handoff CTA', () => {
    expect(shouldSuggestAdminHandoff(SAMPLE_MESSAGES[0]!)).toBe(false);
    expect(shouldSuggestAdminHandoff(SAMPLE_MESSAGES[1]!)).toBe(true);
    expect(
      shouldSuggestAdminHandoff({
        id: 'm3',
        sender: 'assistant',
        text: 'Harga Nasi Box Ayam Lengkuas Rp25.000 per box.',
        createdAt: '2026-12-18T01:51:00.000Z',
        intent: 'product_inquiry',
      }),
    ).toBe(false);
  });

  it('builds structured WhatsApp handoff summary and encoded URL', () => {
    const summary = buildCustomerHandoffSummary({
      messages: SAMPLE_MESSAGES,
      customerNote: 'Mohon segera dihubungi sebelum jam 11.',
    });
    expect(summary).toContain('No. Tiket Keluhan: CMP-202612-AB12');
    expect(summary).toContain('No. Pesanan: ORD-20261215-001');
    expect(summary).toContain('ayamnya kurang 5 box');
    expect(summary).toContain('Catatan Tambahan: Mohon segera dihubungi sebelum jam 11.');

    const url = buildAdminHandoffWhatsAppUrl(summary, '081383040350');
    expect(url.startsWith('https://wa.me/6281383040350?text=')).toBe(true);
  });

  it('normalizes customer phone and builds admin reply WA link', () => {
    expect(normalizeIndonesianWaDigits('0812-3456-7890')).toBe('6281234567890');
    expect(normalizeIndonesianWaDigits(null)).toBeNull();

    const draft = buildAdminReplyWhatsAppDraft({
      ticketNumber: 'CMP-202612-AB12',
      customerName: 'Ibu Rina',
      orderNumber: 'ORD-20261215-001',
      summary: 'Pesanan terlambat 20 menit.',
    });
    expect(draft).toContain('Ibu Rina');
    expect(draft).toContain('CMP-202612-AB12');
    expect(draft).toContain('ORD-20261215-001');

    const waUrl = buildCustomerReplyWhatsAppUrl('+62 812-3456-7890', draft);
    expect(waUrl?.startsWith('https://wa.me/6281234567890?text=')).toBe(true);
    expect(buildCustomerReplyWhatsAppUrl(null, draft)).toBeNull();
    expect(normalizeIndonesianWaDigits('81234567890')).toBe('6281234567890');
    expect(normalizeIndonesianWaDigits('123')).toBeNull();
    expect(normalizeIndonesianWaDigits('447911123456')).toBe('447911123456');
  });

  it('handles empty conversation, fallback messages, and long text truncation', () => {
    const emptySummary = buildCustomerHandoffSummary({ messages: [] });
    expect(emptySummary).toContain('Membutuhkan bantuan langsung admin.');
    expect(extractLatestTicketNumber([])).toBeNull();
    expect(extractLatestOrderNumber([])).toBeNull();

    expect(
      shouldSuggestAdminHandoff({
        id: 'fb1',
        sender: 'assistant',
        text: 'Sedang terbatas.',
        createdAt: '2026-12-18T01:55:00.000Z',
        isFallback: true,
      }),
    ).toBe(true);

    const longSummary = buildCustomerHandoffSummary({
      messages: [
        {
          id: 'u1',
          sender: 'user',
          text: 'Keluhan panjang '.repeat(30),
          createdAt: '2026-12-18T01:56:00.000Z',
        },
        {
          id: 'a1',
          sender: 'assistant',
          text: '# Ringkasan\n**Mohon maaf** `ORD-1` *segera* ' + 'ditindaklanjuti '.repeat(25),
          createdAt: '2026-12-18T01:56:02.000Z',
        },
      ],
    });
    expect(longSummary).toContain('…');
  });
});
