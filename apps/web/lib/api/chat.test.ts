import { afterEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import type { ChatHistoryEntry, ChatSessionSummary } from '@smart-catering/types';
import { apiClient, publicApiClient } from './client';
import {
  CHAT_MESSAGE_TIMEOUT_MS,
  buildSourceMetadataDisplay,
  formatAgentLabel,
  formatChatErrorFeedback,
  formatIntentLabel,
  formatLatencyLabel,
  formatToolCalledLabel,
  formatValidatedAtLabel,
  formatValidationStatusMeta,
  historyEntriesToChatMessages,
  listChatSessionMessages,
  listChatSessions,
  mergeSessionAfterSend,
  sendChatMessage,
  sendExternalChatMessage,
  sendInternalChatMessage,
} from './chat';

function createAxiosStatusError(status: number, detail = 'Upstream error'): AxiosError {
  return new AxiosError(detail, 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    statusText: String(status),
    headers: { 'x-request-id': 'req-chat-err' },
    config: { headers: new AxiosHeaders() },
    data: {
      type: 'about:blank',
      title: 'Error',
      status,
      detail,
      instance: '/api/v1/chat/messages',
      requestId: 'req-chat-err',
    },
  });
}

describe('chat API service & helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('BFF endpoint clients', () => {
    it('calls GET /v1/chat/sessions with pagination params and default fallback meta', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const session: ChatSessionSummary = {
        id: 'ses-1',
        title: 'Aturan DP Katering',
        channel: 'WEB',
        messageCount: 2,
        createdAt: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-10T08:05:00.000Z',
      };

      getSpy.mockResolvedValueOnce({
        data: {
          data: [session],
          meta: {
            requestId: 'req-1',
            pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
          },
        },
      });
      const res = await listChatSessions({ page: 1, limit: 25 });
      expect(getSpy).toHaveBeenCalledWith('/v1/chat/sessions', { params: { page: 1, limit: 25 } });
      expect(res.items).toEqual([session]);
      expect(res.pagination.total).toBe(1);

      getSpy.mockResolvedValueOnce({
        data: {
          data: [],
          meta: { requestId: 'req-2' },
        },
      });
      const emptyRes = await listChatSessions();
      expect(getSpy).toHaveBeenCalledWith('/v1/chat/sessions', { params: {} });
      expect(emptyRes.items).toEqual([]);
      expect(emptyRes.pagination).toEqual({ page: 1, limit: 1, total: 0, totalPages: 1 });
    });

    it('calls GET /v1/chat/sessions/:sessionId/messages with encoded sessionId', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const entry: ChatHistoryEntry = {
        id: 'log-1',
        message: 'Berapa DP minimal?',
        reply: 'DP minimal adalah 60% dari total pesanan.',
        isRelevant: true,
        toolsCalled: ['search_catering_knowledge'],
        sources: [
          {
            source: 'sop-dp.md',
            category: 'sop',
            version: 'v1.2',
            validatedAt: '2026-12-01',
            validationStatus: 'verified',
            chunkId: 'chunk-1',
            referenceId: 'DOC-DP-01',
          },
        ],
        isFallback: false,
        latencyMs: 850,
        createdAt: '2026-12-10T08:01:00.000Z',
      };

      getSpy.mockResolvedValueOnce({
        data: {
          data: [entry],
          meta: { requestId: 'req-3' },
        },
      });
      const result = await listChatSessionMessages('ses/1', { page: 2, limit: 50 });
      expect(getSpy).toHaveBeenCalledWith('/v1/chat/sessions/ses%2F1/messages', {
        params: { page: 2, limit: 50 },
      });
      expect(result.items).toHaveLength(1);
      expect(result.pagination.page).toBe(2);

      getSpy.mockResolvedValueOnce({
        data: {
          data: [],
          meta: {
            requestId: 'req-4',
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
          },
        },
      });
      const minimal = await listChatSessionMessages('ses-2');
      expect(minimal.pagination.limit).toBe(20);
    });

    it('calls POST /v1/chat/messages with trimmed text, optional sessionId, and extended timeout', async () => {
      const postSpy = vi.spyOn(apiClient, 'post');

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            sessionId: 'ses-new',
            reply: 'DP minimal 60%.',
            isRelevant: true,
            toolsCalled: ['search_catering_knowledge'],
            sources: [],
            isFallback: false,
            latencyMs: 1200,
          },
          meta: { requestId: 'req-5' },
        },
      });

      const firstReply = await sendChatMessage({ message: '  Apa aturan DP?  ' });
      expect(postSpy).toHaveBeenCalledWith(
        '/v1/chat/messages',
        { message: 'Apa aturan DP?' },
        { timeout: CHAT_MESSAGE_TIMEOUT_MS },
      );
      expect(firstReply.sessionId).toBe('ses-new');

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            sessionId: 'ses-new',
            reply: 'Jadwal besok aman.',
            isRelevant: true,
            toolsCalled: ['get_production_schedule'],
            sources: [],
            isFallback: false,
            latencyMs: 900,
          },
          meta: { requestId: 'req-6' },
        },
      });

      await sendChatMessage({ message: 'Jadwal besok?', sessionId: 'ses-new' });
      expect(postSpy).toHaveBeenLastCalledWith(
        '/v1/chat/messages',
        { message: 'Jadwal besok?', sessionId: 'ses-new' },
        { timeout: CHAT_MESSAGE_TIMEOUT_MS },
      );
    });
  });

  describe('metadata, tools, and timeline formatting helpers', () => {
    it('maps known tool names and falls back cleanly for unknown or empty tools', () => {
      expect(formatToolCalledLabel('search_catering_knowledge')).toBe('Basis Pengetahuan Katering');
      expect(formatToolCalledLabel('get_order_details')).toBe('Data Pesanan');
      expect(formatToolCalledLabel('get_production_schedule')).toBe('Jadwal Produksi');
      expect(formatToolCalledLabel('get_invoice_and_payment_status')).toBe(
        'Status Tagihan & Pembayaran',
      );
      expect(formatToolCalledLabel('calculate_menu_ingredients')).toBe('Kalkulator Bahan & Resep');
      expect(formatToolCalledLabel('custom_kitchen_tool')).toBe('custom kitchen tool');
      expect(formatToolCalledLabel('   ')).toBe('Referensi Sistem');
    });

    it('formats all 4 validated source metadata fields consistently', () => {
      expect(formatValidationStatusMeta('verified')).toEqual({
        label: 'Tervalidasi',
        tone: 'verified',
      });
      expect(formatValidationStatusMeta('draft')).toEqual({ label: 'Draf', tone: 'draft' });
      expect(formatValidationStatusMeta(null)).toEqual({
        label: 'Belum diverifikasi',
        tone: 'unknown',
      });

      expect(formatValidatedAtLabel(null)).toBe('Belum tercatat');
      expect(formatValidatedAtLabel('   ')).toBe('Belum tercatat');
      expect(formatValidatedAtLabel('2026-12-01')).toContain('1 Des 2026');
      expect(formatValidatedAtLabel('2026-12-01T08:30:00.000Z')).toContain('WIB');
      expect(formatValidatedAtLabel('not-a-date')).toBe('not-a-date');

      const fullDisplay = buildSourceMetadataDisplay({
        source: 'resep-ayam-lengkuas.md',
        category: 'resep',
        version: 'v2.0',
        validatedAt: '2026-12-05',
        validationStatus: 'verified',
        chunkId: 'chk-01',
        referenceId: 'DOC-001',
      });
      expect(fullDisplay).toEqual({
        source: 'resep-ayam-lengkuas.md',
        category: 'resep',
        version: 'v2.0',
        validatedAt: expect.stringContaining('5 Des 2026'),
        validationStatusLabel: 'Tervalidasi',
        validationStatusTone: 'verified',
        referenceId: 'DOC-001',
      });

      const sparseDisplay = buildSourceMetadataDisplay({
        source: ' ',
        category: ' ',
        version: null,
        validatedAt: null,
        validationStatus: null,
        chunkId: null,
        referenceId: null,
      });
      expect(sparseDisplay).toEqual({
        source: 'Dokumen Referensi',
        category: 'umum',
        version: 'Belum tercatat',
        validatedAt: 'Belum tercatat',
        validationStatusLabel: 'Belum diverifikasi',
        validationStatusTone: 'unknown',
        referenceId: null,
      });
    });

    it('formats latency cleanly for ms, seconds, and invalid values', () => {
      expect(formatLatencyLabel(450)).toBe('450 md');
      expect(formatLatencyLabel(1500)).toBe('1,5 dtk');
      expect(formatLatencyLabel(null)).toBeNull();
      expect(formatLatencyLabel(undefined)).toBeNull();
      expect(formatLatencyLabel(-10)).toBeNull();
    });

    it('converts chat history entries into user and assistant timeline messages including fallback turns', () => {
      const entries: readonly ChatHistoryEntry[] = [
        {
          id: 'h-1',
          message: 'Berapa DP?',
          reply: 'DP minimal 60%.',
          isRelevant: true,
          toolsCalled: ['search_catering_knowledge'],
          sources: [],
          isFallback: false,
          latencyMs: 600,
          createdAt: '2026-12-10T08:00:00.000Z',
        },
        {
          id: 'h-2',
          message: 'Cek jadwal?',
          reply: null,
          isRelevant: null,
          toolsCalled: [],
          sources: [],
          isFallback: true,
          latencyMs: 15000,
          createdAt: '2026-12-10T08:05:00.000Z',
        },
        {
          id: 'h-3',
          message: 'Pending only',
          reply: null,
          isRelevant: null,
          toolsCalled: [],
          sources: [],
          isFallback: false,
          latencyMs: null,
          createdAt: '2026-12-10T08:06:00.000Z',
        },
      ];

      const timeline = historyEntriesToChatMessages(entries);
      expect(timeline).toHaveLength(5);
      expect(timeline[0]).toMatchObject({ id: 'h-1-user', sender: 'user', text: 'Berapa DP?' });
      expect(timeline[1]).toMatchObject({
        id: 'h-1-assistant',
        sender: 'assistant',
        text: 'DP minimal 60%.',
        isFallback: false,
      });
      expect(timeline[3]).toMatchObject({
        id: 'h-2-assistant',
        sender: 'assistant',
        isFallback: true,
      });
      expect(timeline[3]?.text).toContain('tidak tersedia');
      expect(timeline[4]).toMatchObject({ id: 'h-3-user', sender: 'user', text: 'Pending only' });
    });

    it('formats HTTP 429, 503, 504, 404, 422, timeout, and generic chat errors clearly', () => {
      const rateLimit = formatChatErrorFeedback(createAxiosStatusError(429));
      expect(rateLimit.status).toBe(429);
      expect(rateLimit.tone).toBe('warning');
      expect(rateLimit.retryable).toBe(false);

      const unavailable = formatChatErrorFeedback(createAxiosStatusError(503));
      expect(unavailable.status).toBe(503);
      expect(unavailable.retryable).toBe(true);
      expect(unavailable.detail).toContain('Jadwal');

      const externalUnavailable = formatChatErrorFeedback(
        createAxiosStatusError(503),
        '/api/v1/chat/external/messages',
        { audience: 'external' },
      );
      expect(externalUnavailable.status).toBe(503);
      expect(externalUnavailable.detail).not.toContain('Jadwal');
      expect(externalUnavailable.detail).not.toContain('Tagihan');
      expect(CHAT_MESSAGE_TIMEOUT_MS).toBe(45_000);

      const timeout = formatChatErrorFeedback(createAxiosStatusError(504));
      expect(timeout.status).toBe(504);
      expect(timeout.retryable).toBe(true);

      const axiosTimeout = new AxiosError('timeout of 20000ms exceeded', 'ECONNABORTED');
      const clientTimeout = formatChatErrorFeedback(axiosTimeout);
      expect(clientTimeout.status).toBe(504);
      expect(clientTimeout.retryable).toBe(true);

      const notFound = formatChatErrorFeedback(createAxiosStatusError(404));
      expect(notFound.status).toBe(404);
      expect(notFound.retryable).toBe(false);

      const validation = formatChatErrorFeedback(createAxiosStatusError(422));
      expect(validation.status).toBe(422);
      expect(validation.retryable).toBe(false);

      const serverError = formatChatErrorFeedback(createAxiosStatusError(500));
      expect(serverError.status).toBe(500);
      expect(serverError.retryable).toBe(true);
    });

    it('merges newly created or updated sessions at the top of the session list', () => {
      const existing: readonly ChatSessionSummary[] = [
        {
          id: 'ses-old',
          title: 'Sesi Lama',
          channel: 'WEB',
          messageCount: 3,
          createdAt: '2026-12-09T08:00:00.000Z',
          updatedAt: '2026-12-09T08:00:00.000Z',
        },
        {
          id: 'ses-mid',
          title: 'Sesi Kedua',
          channel: 'WEB',
          messageCount: 1,
          createdAt: '2026-12-09T09:00:00.000Z',
          updatedAt: '2026-12-09T09:00:00.000Z',
        },
      ];

      const longQuestion =
        'Berapa kebutuhan bahan baku lengkap untuk 250 box Nasi Box Ayam Goreng Lengkuas dan Rendang besok pagi?';
      const added = mergeSessionAfterSend(
        existing,
        'ses-new',
        longQuestion,
        '2026-12-10T10:00:00.000Z',
      );
      expect(added).toHaveLength(3);
      expect(added[0]?.id).toBe('ses-new');
      expect(added[0]?.title?.length).toBeLessThanOrEqual(60);
      expect(added[0]?.title?.endsWith('…')).toBe(true);

      const promoted = mergeSessionAfterSend(
        added,
        'ses-mid',
        'Pertanyaan lanjutan',
        '2026-12-10T10:05:00.000Z',
      );
      expect(promoted).toHaveLength(3);
      expect(promoted[0]?.id).toBe('ses-mid');
      expect(promoted[0]?.messageCount).toBe(2);

      const fallbackTitle = mergeSessionAfterSend(
        [],
        'ses-blank',
        '   ',
        '2026-12-10T10:06:00.000Z',
      );
      expect(fallbackTitle[0]?.title).toBe('Percakapan Baru');
    });

    it('supports AI V2 internal & external chat endpoints and label formatters (AI-14)', async () => {
      const postSpy = vi.spyOn(apiClient, 'post');

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            sessionId: 'ses-int-1',
            reply: 'Jadwal besok 100 porsi.',
            isRelevant: true,
            toolsCalled: ['get_production_schedule'],
            sources: [],
            isFallback: false,
            latencyMs: 320,
            intent: 'business_operations',
            agentId: 'operations_agent',
            status: 'completed',
          },
          meta: { requestId: 'req-int' },
        },
      });
      const intRes = await sendInternalChatMessage({ message: '  Jadwal besok?  ' });
      expect(postSpy).toHaveBeenCalledWith(
        '/v1/chat/internal/messages',
        { message: 'Jadwal besok?' },
        { timeout: CHAT_MESSAGE_TIMEOUT_MS },
      );
      expect(intRes.agentId).toBe('operations_agent');

      const publicPostSpy = vi.spyOn(publicApiClient, 'post');
      publicPostSpy.mockResolvedValueOnce({
        data: {
          data: {
            sessionId: 'ext_abcdef1234567890',
            reply: 'Estimasi 100 porsi Rp 2.500.000.',
            status: 'completed',
            needsClarification: false,
            pendingConfirmation: null,
            sources: [],
            isFallback: false,
            isCustomerVerified: true,
            verifiedOrderNumber: 'ORD-20261215-001',
          },
          meta: { requestId: 'req-ext' },
        },
      });
      const extRes = await sendExternalChatMessage({
        message: '  Cek pesanan saya  ',
        verification: { orderNumber: ' ORD-20261215-001 ', phone: ' 081234567890 ' },
      });
      expect(publicPostSpy).toHaveBeenCalledWith(
        '/v1/chat/external/messages',
        {
          message: 'Cek pesanan saya',
          verification: { orderNumber: 'ORD-20261215-001', phone: '081234567890' },
        },
        { timeout: CHAT_MESSAGE_TIMEOUT_MS },
      );
      expect(extRes.isCustomerVerified).toBe(true);

      expect(formatAgentLabel('transaction_agent')).toBe('Agen Transaksi & Pesanan');
      expect(formatAgentLabel(null)).toBeNull();
      expect(formatIntentLabel('complaint')).toBe('Keluhan Pelanggan');
      expect(formatIntentLabel(undefined)).toBeNull();
      expect(formatToolCalledLabel('estimate_order_price')).toBe('Kalkulator Estimasi Harga');
    });
  });
});
