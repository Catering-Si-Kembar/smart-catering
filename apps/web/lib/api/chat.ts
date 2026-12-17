import type {
  AgentRoute,
  AgentStatus,
  ApiSuccess,
  ChatHistoryEntry,
  ChatPendingConfirmationSummary,
  ChatSessionSummary,
  ChatSourceItem,
  ChatValidationStatus,
  IntentLabel,
  PaginationMeta,
  SendChatMessageData,
  SendChatMessageRequest,
  SendExternalChatMessageData,
  SendExternalChatMessageRequest,
  SpecializedAgentId,
} from '@smart-catering/types';
import { formatTanggalIndonesia, formatTanggalWaktuIndonesia } from '../formatters';
import { apiClient, formatProblemMessageId, normalizeApiError, publicApiClient } from './client';
import type { PaginatedResult } from './menus';

/** Exceeds BFF proxy (40s) and Express (30s) timeouts so upstream 504s surface cleanly. */
export const CHAT_MESSAGE_TIMEOUT_MS = 45_000;
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export interface ListChatSessionsParams {
  readonly page?: number;
  readonly limit?: number;
}

export interface ListChatSessionMessagesParams {
  readonly page?: number;
  readonly limit?: number;
}

export interface ChatTimelineMessage {
  readonly id: string;
  readonly sender: 'user' | 'assistant';
  readonly text: string;
  readonly createdAt?: string;
  readonly isRelevant?: boolean | null;
  readonly toolsCalled?: readonly string[];
  readonly sources?: readonly ChatSourceItem[];
  readonly isFallback?: boolean;
  readonly latencyMs?: number | null;
  readonly intent?: IntentLabel | null;
  readonly agentId?: SpecializedAgentId | null;
  readonly route?: AgentRoute | null;
  readonly status?: AgentStatus | null;
  readonly needsClarification?: boolean;
  readonly pendingConfirmation?: ChatPendingConfirmationSummary | null;
  readonly verificationNote?: string | null;
}

export interface ChatSourceMetadataDisplay {
  readonly source: string;
  readonly category: string;
  readonly version: string;
  readonly validatedAt: string;
  readonly validationStatusLabel: string;
  readonly validationStatusTone: 'verified' | 'draft' | 'unknown';
  readonly referenceId: string | null;
}

export interface ChatErrorFeedback {
  readonly status: number;
  readonly tone: 'warning' | 'error';
  readonly title: string;
  readonly detail: string;
  readonly retryable: boolean;
}

const TOOL_LABEL_ID: Readonly<Record<string, string>> = {
  search_catering_knowledge: 'Basis Pengetahuan Katering',
  search_menu_catalog: 'Katalog Menu Resmi',
  estimate_order_price: 'Kalkulator Estimasi Harga',
  get_order_details: 'Data Pesanan',
  get_production_schedule: 'Jadwal Produksi',
  get_invoice_and_payment_status: 'Status Tagihan & Pembayaran',
  calculate_menu_ingredients: 'Kalkulator Bahan & Resep',
  create_complaint_ticket: 'Pembuatan Tiket Keluhan',
  get_complaint_status: 'Status Tiket Keluhan',
  get_business_kpi: 'Ringkasan KPI & Penjualan',
  forecast_menu_demand: 'Prediksi Permintaan Menu',
  generate_business_insight: 'Ringkasan Insight Bisnis',
};

const AGENT_LABEL_ID: Readonly<Record<SpecializedAgentId, string>> = {
  knowledge_agent: 'Agen Pengetahuan & Resep',
  transaction_agent: 'Agen Transaksi & Pesanan',
  complaint_agent: 'Agen Penanganan Keluhan',
  operations_agent: 'Agen Operasional & Analisis',
};

const INTENT_LABEL_ID: Readonly<Record<IntentLabel, string>> = {
  product_inquiry: 'Info Menu & Kebijakan',
  transaction: 'Transaksi & Pesanan',
  complaint: 'Keluhan Pelanggan',
  business_operations: 'Operasional Bisnis',
  other: 'Percakapan Umum',
  out_of_domain: 'Di Luar Topik Katering',
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function formatAgentLabel(agentId: SpecializedAgentId | null | undefined): string | null {
  if (!agentId) {
    return null;
  }
  return AGENT_LABEL_ID[agentId] ?? null;
}

export function formatIntentLabel(intent: IntentLabel | null | undefined): string | null {
  if (!intent) {
    return null;
  }
  return INTENT_LABEL_ID[intent] ?? null;
}

export function formatToolCalledLabel(toolName: string): string {
  const trimmed = toolName.trim();
  if (!trimmed) {
    return 'Referensi Sistem';
  }
  return TOOL_LABEL_ID[trimmed] ?? trimmed.replaceAll('_', ' ');
}

export function formatValidationStatusMeta(status: ChatValidationStatus | null): {
  readonly label: string;
  readonly tone: 'verified' | 'draft' | 'unknown';
} {
  if (status === 'verified') {
    return { label: 'Tervalidasi', tone: 'verified' };
  }
  if (status === 'draft') {
    return { label: 'Draf', tone: 'draft' };
  }
  return { label: 'Belum diverifikasi', tone: 'unknown' };
}

export function formatValidatedAtLabel(validatedAt: string | null): string {
  if (!validatedAt || !validatedAt.trim()) {
    return 'Belum tercatat';
  }
  const trimmed = validatedAt.trim();
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return formatTanggalIndonesia(trimmed);
  }
  const formatted = formatTanggalWaktuIndonesia(trimmed);
  return formatted === '-' ? trimmed : formatted;
}

export function buildSourceMetadataDisplay(source: ChatSourceItem): ChatSourceMetadataDisplay {
  const validationMeta = formatValidationStatusMeta(source.validationStatus);
  return {
    source: source.source.trim() || 'Dokumen Referensi',
    category: source.category.trim() || 'umum',
    version: source.version?.trim() ? source.version.trim() : 'Belum tercatat',
    validatedAt: formatValidatedAtLabel(source.validatedAt),
    validationStatusLabel: validationMeta.label,
    validationStatusTone: validationMeta.tone,
    referenceId: source.referenceId?.trim() ? source.referenceId.trim() : null,
  };
}

export function formatLatencyLabel(latencyMs: number | null | undefined): string | null {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return null;
  }
  if (latencyMs < 1000) {
    return `${Math.round(latencyMs)} md`;
  }
  const seconds = latencyMs / 1000;
  return `${seconds.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dtk`;
}

export function historyEntriesToChatMessages(
  entries: readonly ChatHistoryEntry[],
): readonly ChatTimelineMessage[] {
  const messages: ChatTimelineMessage[] = [];

  for (const entry of entries) {
    messages.push({
      id: `${entry.id}-user`,
      sender: 'user',
      text: entry.message,
      createdAt: entry.createdAt,
    });

    const hasReply = typeof entry.reply === 'string' && entry.reply.trim().length > 0;
    if (hasReply || entry.isFallback) {
      messages.push({
        id: `${entry.id}-assistant`,
        sender: 'assistant',
        text: hasReply ? entry.reply! : 'Jawaban sebelumnya tidak tersedia.',
        createdAt: entry.createdAt,
        isRelevant: entry.isRelevant,
        toolsCalled: entry.toolsCalled,
        sources: entry.sources,
        isFallback: entry.isFallback,
        latencyMs: entry.latencyMs,
        ...(entry.intent !== undefined ? { intent: entry.intent } : {}),
        ...(entry.agentId !== undefined ? { agentId: entry.agentId } : {}),
        ...(entry.pendingConfirmation !== undefined
          ? { pendingConfirmation: entry.pendingConfirmation }
          : {}),
      });
    }
  }

  return messages;
}

export function formatChatErrorFeedback(
  error: unknown,
  fallbackInstance = '/api/v1/chat/messages',
  options?: Readonly<{ audience?: 'internal' | 'external' }>,
): ChatErrorFeedback {
  const problem = normalizeApiError(error, fallbackInstance);
  const isExternal = options?.audience === 'external';

  if (problem.status === 429) {
    return {
      status: 429,
      tone: 'warning',
      title: 'Terlalu banyak pertanyaan dalam waktu singkat',
      detail:
        'Batas pengiriman pesan sementara tercapai. Mohon tunggu sekitar 1 menit sebelum mengirim pertanyaan baru.',
      retryable: false,
    };
  }

  if (problem.status === 503) {
    return {
      status: 503,
      tone: 'warning',
      title: 'Layanan Asisten AI sedang tidak tersedia',
      detail: isExternal
        ? 'Layanan asisten sedang mengalami gangguan sementara. Silakan coba beberapa saat lagi atau hubungi tim Catering Si Kembar melalui WhatsApp.'
        : 'Server AI atau basis pengetahuan sedang mengalami gangguan sementara. Anda tetap dapat menggunakan menu Jadwal, Pesanan, Menu, dan Tagihan seperti biasa.',
      retryable: true,
    };
  }

  if (problem.status === 504) {
    return {
      status: 504,
      tone: 'warning',
      title: 'Permintaan ke Asisten AI melebihi batas waktu',
      detail:
        'Layanan AI memerlukan waktu terlalu lama untuk memproses jawaban. Silakan coba kirim ulang pertanyaan Anda.',
      retryable: true,
    };
  }

  if (problem.status === 404) {
    return {
      status: 404,
      tone: 'error',
      title: 'Sesi percakapan tidak ditemukan',
      detail: 'Sesi yang dipilih sudah tidak tersedia. Mulai percakapan baru untuk melanjutkan.',
      retryable: false,
    };
  }

  if (problem.status === 422) {
    return {
      status: 422,
      tone: 'error',
      title: 'Format pertanyaan belum sesuai',
      detail: `Pastikan pertanyaan tidak kosong dan maksimal ${MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')} karakter.`,
      retryable: false,
    };
  }

  return {
    status: problem.status,
    tone: 'error',
    title: 'Gagal terhubung ke Asisten AI',
    detail: formatProblemMessageId(problem),
    retryable: problem.status >= 500,
  };
}

export function mergeSessionAfterSend(
  sessions: readonly ChatSessionSummary[],
  sessionId: string,
  userMessage: string,
  timestampIso: string = new Date().toISOString(),
): readonly ChatSessionSummary[] {
  const existing = sessions.find((item) => item.id === sessionId);
  const compact = userMessage.replace(/\s+/g, ' ').trim();
  const derivedTitle = compact.length > 60 ? `${compact.slice(0, 59)}…` : compact;

  const updatedSession: ChatSessionSummary = existing
    ? {
        ...existing,
        messageCount: existing.messageCount + 1,
        updatedAt: timestampIso,
      }
    : {
        id: sessionId,
        title: derivedTitle || 'Percakapan Baru',
        channel: 'WEB',
        messageCount: 1,
        createdAt: timestampIso,
        updatedAt: timestampIso,
      };

  return [updatedSession, ...sessions.filter((item) => item.id !== sessionId)];
}

export async function listChatSessions(
  params: ListChatSessionsParams = {},
): Promise<PaginatedResult<ChatSessionSummary>> {
  const query: Record<string, number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;

  const response = await apiClient.get<ApiSuccess<readonly ChatSessionSummary[]>>(
    '/v1/chat/sessions',
    { params: query },
  );

  const items = response.data.data;
  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? Math.max(items.length, 1),
    total: items.length,
    totalPages: 1,
  };

  return { items, pagination };
}

export async function listChatSessionMessages(
  sessionId: string,
  params: ListChatSessionMessagesParams = {},
): Promise<PaginatedResult<ChatHistoryEntry>> {
  const query: Record<string, number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;

  const response = await apiClient.get<ApiSuccess<readonly ChatHistoryEntry[]>>(
    `/v1/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
    { params: query },
  );

  const items = response.data.data;
  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? Math.max(items.length, 1),
    total: items.length,
    totalPages: 1,
  };

  return { items, pagination };
}

export async function sendChatMessage(
  payload: SendChatMessageRequest,
): Promise<SendChatMessageData> {
  const trimmedMessage = payload.message.trim();
  const body: SendChatMessageRequest = payload.sessionId
    ? { message: trimmedMessage, sessionId: payload.sessionId }
    : { message: trimmedMessage };

  const response = await apiClient.post<ApiSuccess<SendChatMessageData>>(
    '/v1/chat/messages',
    body,
    {
      timeout: CHAT_MESSAGE_TIMEOUT_MS,
    },
  );

  return response.data.data;
}

export async function sendInternalChatMessage(
  payload: SendChatMessageRequest,
): Promise<SendChatMessageData> {
  const trimmedMessage = payload.message.trim();
  const body: SendChatMessageRequest = payload.sessionId
    ? { message: trimmedMessage, sessionId: payload.sessionId }
    : { message: trimmedMessage };

  const response = await apiClient.post<ApiSuccess<SendChatMessageData>>(
    '/v1/chat/internal/messages',
    body,
    {
      timeout: CHAT_MESSAGE_TIMEOUT_MS,
    },
  );

  return response.data.data;
}

export async function sendExternalChatMessage(
  payload: SendExternalChatMessageRequest,
): Promise<SendExternalChatMessageData> {
  const trimmedMessage = payload.message.trim();
  const body: SendExternalChatMessageRequest = {
    message: trimmedMessage,
    ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
    ...(payload.verification
      ? {
          verification: {
            orderNumber: payload.verification.orderNumber.trim(),
            phone: payload.verification.phone.trim(),
          },
        }
      : {}),
  };

  const response = await publicApiClient.post<ApiSuccess<SendExternalChatMessageData>>(
    '/v1/chat/external/messages',
    body,
    {
      timeout: CHAT_MESSAGE_TIMEOUT_MS,
    },
  );

  return response.data.data;
}

export async function deleteChatSession(
  sessionId: string,
): Promise<{ deleted: boolean; sessionId: string }> {
  const response = await apiClient.delete<ApiSuccess<{ deleted: boolean; sessionId: string }>>(
    `/v1/chat/sessions/${encodeURIComponent(sessionId)}`,
  );
  return response.data.data;
}

export async function clearChatSessions(): Promise<{ deletedCount: number }> {
  const response =
    await apiClient.delete<ApiSuccess<{ deletedCount: number }>>('/v1/chat/sessions');
  return response.data.data;
}
