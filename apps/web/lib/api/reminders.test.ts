import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProcessDueRemindersSummary, ReminderLogDto } from '@smart-catering/types';
import { apiClient } from './client';
import {
  REMINDER_CHANNEL_META,
  REMINDER_STATUS_META,
  REMINDER_TYPE_META,
  applyReadReminderUpdates,
  countFailedReminders,
  countUnreadReminders,
  formatProcessDueSummaryMessage,
  getAvailableReminderChannels,
  getAvailableReminderTypes,
  listReminders,
  markAllRemindersAsRead,
  markReminderAsRead,
  processDueReminders,
} from './reminders';

function makeReminder(overrides: Partial<ReminderLogDto> = {}): ReminderLogDto {
  return {
    id: 'rem-1',
    idempotencyKey: 'H_MINUS_1:ord-1:IN_APP:usr-1',
    type: 'H_MINUS_1',
    channel: 'IN_APP',
    recipient: 'usr-1',
    title: 'Pengingat Pesanan H-1: ORD-202612-0001',
    message: 'Pesanan 100 porsi dijadwalkan besok pukul 09:30.',
    status: 'SENT',
    retryCount: 0,
    lastError: null,
    sentAt: '2026-12-10T08:00:00.000Z',
    readAt: null,
    isRead: false,
    createdAt: '2026-12-10T08:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
    ...overrides,
  };
}

function makeSummary(
  overrides: Partial<ProcessDueRemindersSummary> = {},
): ProcessDueRemindersSummary {
  const emptyChannel = {
    sent: 0,
    retriedSent: 0,
    failed: 0,
    skippedAlreadySent: 0,
    skippedMaxRetries: 0,
    skippedUnconfigured: 0,
  };
  return {
    referenceDate: '2026-12-11',
    dryRun: false,
    retryFailedOnly: false,
    emailConfigured: false,
    scanned: {
      hMinus1Orders: 1,
      unpaidInvoices: 0,
      shoppingListOrders: 1,
      weeklyFinanceSummaries: 0,
      retryableFailedLogs: 0,
    },
    counts: {
      candidates: 1,
      sent: 1,
      retriedSent: 0,
      failed: 0,
      skippedAlreadySent: 0,
      skippedMaxRetries: 0,
      skippedUnconfigured: 0,
    },
    byChannel: {
      IN_APP: emptyChannel,
      WHATSAPP: emptyChannel,
      EMAIL: emptyChannel,
    },
    ...overrides,
  };
}

describe('reminders API service & helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('BFF endpoint clients', () => {
    it('calls GET /v1/reminders with filter params and pagination fallback', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const item = makeReminder();

      getSpy.mockResolvedValueOnce({
        data: {
          data: [item],
          meta: {
            requestId: 'req-r1',
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        },
      });

      const filtered = await listReminders({
        page: 1,
        limit: 20,
        type: 'DP_REMINDER',
        channel: 'WHATSAPP',
        status: 'FAILED',
        unreadOnly: true,
      });
      expect(getSpy).toHaveBeenCalledWith('/v1/reminders', {
        params: {
          page: 1,
          limit: 20,
          type: 'DP_REMINDER',
          channel: 'WHATSAPP',
          status: 'FAILED',
          unreadOnly: 'true',
        },
      });
      expect(filtered.items).toEqual([item]);

      getSpy.mockResolvedValueOnce({
        data: {
          data: [],
          meta: { requestId: 'req-r2' },
        },
      });
      const defaultRes = await listReminders();
      expect(getSpy).toHaveBeenCalledWith('/v1/reminders', { params: {} });
      expect(defaultRes.pagination).toEqual({ page: 1, limit: 1, total: 0, totalPages: 1 });
    });

    it('calls PATCH /v1/reminders/:id/read for single and batch mark-as-read', async () => {
      const patchSpy = vi.spyOn(apiClient, 'patch');
      const readItem = makeReminder({
        id: 'rem/1',
        isRead: true,
        readAt: '2026-12-10T09:00:00.000Z',
      });

      patchSpy.mockResolvedValueOnce({
        data: { data: readItem, meta: { requestId: 'req-r3' } },
      });
      const single = await markReminderAsRead('rem/1');
      expect(patchSpy).toHaveBeenCalledWith('/v1/reminders/rem%2F1/read');
      expect(single.isRead).toBe(true);

      const emptyBatch = await markAllRemindersAsRead(['', '   ']);
      expect(emptyBatch).toEqual({ updated: [], failedIds: [] });

      const readA = makeReminder({ id: 'rem-a', isRead: true, readAt: '2026-12-10T09:05:00.000Z' });
      patchSpy.mockResolvedValueOnce({
        data: { data: readA, meta: { requestId: 'req-r4' } },
      });
      patchSpy.mockRejectedValueOnce(new Error('Network error'));

      const batch = await markAllRemindersAsRead(['rem-a', 'rem-a', 'rem-b']);
      expect(batch.updated).toEqual([readA]);
      expect(batch.failedIds).toEqual(['rem-b']);
    });

    it('calls POST /v1/reminders/process-due for ADMIN manual trigger and retry-failed mode', async () => {
      const postSpy = vi.spyOn(apiClient, 'post');
      const summary = makeSummary({ retryFailedOnly: true });

      postSpy.mockResolvedValueOnce({
        data: { data: summary, meta: { requestId: 'req-r5' } },
      });
      const retried = await processDueReminders({ retryFailedOnly: true });
      expect(postSpy).toHaveBeenCalledWith('/v1/reminders/process-due', {
        retryFailedOnly: true,
      });
      expect(retried.retryFailedOnly).toBe(true);

      postSpy.mockResolvedValueOnce({
        data: { data: makeSummary(), meta: { requestId: 'req-r6' } },
      });
      await processDueReminders({
        referenceDate: '2026-12-11',
        types: ['H_MINUS_1', 'DP_REMINDER'],
        channels: ['IN_APP', 'WHATSAPP'],
        dryRun: true,
      });
      expect(postSpy).toHaveBeenLastCalledWith('/v1/reminders/process-due', {
        referenceDate: '2026-12-11',
        types: ['H_MINUS_1', 'DP_REMINDER'],
        channels: ['IN_APP', 'WHATSAPP'],
        dryRun: true,
      });

      postSpy.mockResolvedValueOnce({
        data: { data: makeSummary(), meta: { requestId: 'req-r7' } },
      });
      await processDueReminders();
      expect(postSpy).toHaveBeenLastCalledWith('/v1/reminders/process-due', {});
    });
  });

  describe('RBAC filters, counters, and summary formatters', () => {
    it('enforces ADMIN vs STAFF visible reminder types and channels', () => {
      const adminTypes = getAvailableReminderTypes('ADMIN');
      expect(adminTypes).toContain('DP_REMINDER');
      expect(adminTypes).toContain('WEEKLY_FINANCE_SUMMARY');
      expect(getAvailableReminderChannels('ADMIN')).toEqual(['IN_APP', 'WHATSAPP', 'EMAIL']);

      const staffTypes = getAvailableReminderTypes('STAFF');
      expect(staffTypes).toEqual(['H_MINUS_1', 'SHOPPING_LIST', 'GENERAL']);
      expect(staffTypes).not.toContain('DP_REMINDER');
      expect(staffTypes).not.toContain('WEEKLY_FINANCE_SUMMARY');
      expect(getAvailableReminderChannels('STAFF')).toEqual(['IN_APP']);

      expect(REMINDER_TYPE_META.DP_REMINDER.adminOnly).toBe(true);
      expect(REMINDER_TYPE_META.H_MINUS_1.adminOnly).toBe(false);
      expect(REMINDER_CHANNEL_META.WHATSAPP.label).toBe('WhatsApp');
      expect(REMINDER_STATUS_META.FAILED.label).toBe('Gagal Kirim');
    });

    it('counts unread and failed items and applies immutable read updates', () => {
      const items = [
        makeReminder({ id: 'rem-1', isRead: false, status: 'SENT' }),
        makeReminder({ id: 'rem-2', isRead: true, status: 'FAILED' }),
        makeReminder({ id: 'rem-3', isRead: false, status: 'FAILED' }),
      ];

      expect(countUnreadReminders(items)).toBe(2);
      expect(countFailedReminders(items)).toBe(2);
      expect(applyReadReminderUpdates(items, [])).toBe(items);

      const updated = applyReadReminderUpdates(items, [
        makeReminder({ id: 'rem-1', isRead: true, readAt: '2026-12-10T10:00:00.000Z' }),
      ]);
      expect(countUnreadReminders(updated)).toBe(1);
      expect(updated[0]?.isRead).toBe(true);
      expect(updated[2]?.isRead).toBe(false);
    });

    it('formats process-due summary messages for retry-failed and full runs', () => {
      expect(
        formatProcessDueSummaryMessage(
          makeSummary({
            retryFailedOnly: true,
            counts: {
              candidates: 0,
              sent: 0,
              retriedSent: 0,
              failed: 0,
              skippedAlreadySent: 0,
              skippedMaxRetries: 0,
              skippedUnconfigured: 0,
            },
          }),
        ),
      ).toContain('Tidak ada notifikasi gagal');

      expect(
        formatProcessDueSummaryMessage(
          makeSummary({
            retryFailedOnly: true,
            counts: {
              candidates: 0,
              sent: 0,
              retriedSent: 0,
              failed: 0,
              skippedAlreadySent: 0,
              skippedMaxRetries: 2,
              skippedUnconfigured: 0,
            },
          }),
        ),
      ).toContain('batas maksimal percobaan');

      expect(
        formatProcessDueSummaryMessage(
          makeSummary({
            retryFailedOnly: true,
            counts: {
              candidates: 0,
              sent: 0,
              retriedSent: 2,
              failed: 1,
              skippedAlreadySent: 0,
              skippedMaxRetries: 1,
              skippedUnconfigured: 0,
            },
          }),
        ),
      ).toBe(
        'Hasil kirim ulang: 2 notifikasi berhasil dikirim ulang, 1 masih gagal, 1 melewati batas percobaan.',
      );

      expect(
        formatProcessDueSummaryMessage(
          makeSummary({
            retryFailedOnly: false,
            counts: {
              candidates: 0,
              sent: 0,
              retriedSent: 0,
              failed: 0,
              skippedAlreadySent: 3,
              skippedMaxRetries: 0,
              skippedUnconfigured: 0,
            },
          }),
        ),
      ).toContain('Tidak ada pengingat baru');

      expect(
        formatProcessDueSummaryMessage(
          makeSummary({
            retryFailedOnly: false,
            counts: {
              candidates: 4,
              sent: 2,
              retriedSent: 1,
              failed: 1,
              skippedAlreadySent: 0,
              skippedMaxRetries: 0,
              skippedUnconfigured: 0,
            },
          }),
        ),
      ).toBe(
        'Proses pengingat (2026-12-11): 2 pengingat baru terkirim, 1 pengingat gagal berhasil dikirim ulang, 1 pengiriman gagal.',
      );
    });
  });
});
