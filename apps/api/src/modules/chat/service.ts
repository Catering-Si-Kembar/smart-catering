import type { Request as ExpressRequest } from 'express';
import type {
  ChatHistoryEntry,
  ChatSessionSummary,
  ChatSourceItem,
  RagChatData,
  RagChatHistoryItem,
  RagChatRequest,
  RagSourceItem,
  SendChatMessageData,
} from '@smart-catering/types';
import type { AiCallContext } from '../../integrations/ai-service/client.js';
import { createNotFoundError } from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import {
  DEFAULT_CHAT_RATE_LIMIT,
  DEFAULT_CHAT_RATE_WINDOW_MS,
  SlidingWindowRateLimiter,
} from './rate-limit.js';
import { PrismaChatRepository } from './repository.js';
import type { ChatLogRecord, ChatPage, ChatRepository, ChatSessionRecord } from './types.js';
import type { PublicUser } from '../auth/types.js';

/** Up to 8 recent turns (16 messages) are forwarded to FastAPI for multi-turn context (FS-07). */
export const MAX_HISTORY_LOGS = 8;
/** Mirrors FastAPI NonEmptyText max_length (2000) for RagChatHistoryItem.content (AI-05). */
export const MAX_CHAT_HISTORY_CONTENT_LENGTH = 2000;
export const CHAT_AI_TIMEOUT_MS = 15_000;
const SESSION_TITLE_MAX_LENGTH = 60;

export interface ChatAiClient {
  ragChat(payload: RagChatRequest, call?: AiCallContext): Promise<RagChatData>;
}

export interface ChatRateLimiter {
  consume(key: string): void;
}

export interface ChatServiceDependencies {
  repository?: ChatRepository | undefined;
  aiClient: ChatAiClient;
  rateLimiter?: ChatRateLimiter | undefined;
  now?: (() => number) | undefined;
  timeoutMs?: number | undefined;
}

export type SendChatMessageCommand = Readonly<{
  user: Pick<PublicUser, 'id' | 'role'>;
  message: string;
  sessionId?: string | undefined;
  request?: ExpressRequest | undefined;
}>;

function toSourceItem(source: RagSourceItem): ChatSourceItem {
  return Object.freeze({
    source: source.source,
    category: source.category,
    version: source.version ?? null,
    validatedAt: source.validated_at ?? null,
    validationStatus: source.validation_status ?? null,
    chunkId: source.chunk_id ?? null,
    referenceId: source.reference_id ?? null,
  });
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function normalizeStoredSources(value: unknown): readonly ChatSourceItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: ChatSourceItem[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const candidate = entry as Record<string, unknown>;
    const source = asNullableString(candidate['source']);
    const category = asNullableString(candidate['category']);
    if (source === null || category === null) {
      continue;
    }
    const status = candidate['validationStatus'];
    items.push(
      Object.freeze({
        source,
        category,
        version: asNullableString(candidate['version']),
        validatedAt: asNullableString(candidate['validatedAt']),
        validationStatus: status === 'verified' || status === 'draft' ? status : null,
        chunkId: asNullableString(candidate['chunkId']),
        referenceId: asNullableString(candidate['referenceId']),
      }),
    );
  }
  return items;
}

function normalizeStoredStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === 'string');
}

export function toSessionSummary(record: ChatSessionRecord): ChatSessionSummary {
  return Object.freeze({
    id: record.id,
    title: record.title,
    channel: record.channel,
    messageCount: record.messageCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

export function toHistoryEntry(record: ChatLogRecord): ChatHistoryEntry {
  return Object.freeze({
    id: record.id,
    message: record.message,
    reply: record.reply,
    isRelevant: record.isRelevant,
    toolsCalled: normalizeStoredStringArray(record.toolsCalled),
    sources: normalizeStoredSources(record.sourcesJson),
    isFallback: record.isFallback,
    latencyMs: record.latencyMs,
    createdAt: record.createdAt.toISOString(),
  });
}

function buildSessionTitle(message: string): string {
  const compact = message.replace(/\s+/g, ' ').trim();
  return compact.length > SESSION_TITLE_MAX_LENGTH
    ? `${compact.slice(0, SESSION_TITLE_MAX_LENGTH - 1)}…`
    : compact;
}

function clampHistoryContent(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_CHAT_HISTORY_CONTENT_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_CHAT_HISTORY_CONTENT_LENGTH - 1).trimEnd()}…`;
}

function buildHistory(logs: readonly ChatLogRecord[]): RagChatHistoryItem[] {
  const history: RagChatHistoryItem[] = [];
  for (const log of logs) {
    if (log.isFallback || log.reply === null || log.isRelevant === false) {
      continue;
    }
    const userContent = clampHistoryContent(log.message);
    const assistantContent = clampHistoryContent(log.reply);
    if (userContent.length === 0 || assistantContent.length === 0) {
      continue;
    }
    history.push({ role: 'user', content: userContent });
    history.push({ role: 'assistant', content: assistantContent });
  }
  return history;
}

export class ChatService {
  private readonly repository: ChatRepository;
  private readonly aiClient: ChatAiClient;
  private readonly rateLimiter: ChatRateLimiter;
  private readonly now: () => number;
  private readonly timeoutMs: number;

  public constructor(dependencies: ChatServiceDependencies) {
    this.repository = dependencies.repository ?? new PrismaChatRepository();
    this.aiClient = dependencies.aiClient;
    this.now = dependencies.now ?? (() => Date.now());
    this.rateLimiter =
      dependencies.rateLimiter ??
      new SlidingWindowRateLimiter({
        limit: DEFAULT_CHAT_RATE_LIMIT,
        windowMs: DEFAULT_CHAT_RATE_WINDOW_MS,
        now: this.now,
      });
    this.timeoutMs = dependencies.timeoutMs ?? CHAT_AI_TIMEOUT_MS;
  }

  public async sendMessage(command: SendChatMessageCommand): Promise<SendChatMessageData> {
    const message = command.message.trim();
    this.rateLimiter.consume(command.user.id);

    let session: ChatSessionRecord;
    let history: RagChatHistoryItem[] = [];

    if (command.sessionId !== undefined) {
      const existing = await this.repository.findSessionForUser(command.sessionId, command.user.id);
      if (!existing) {
        throw createNotFoundError('Chat session was not found.');
      }
      session = existing;
      history = buildHistory(await this.repository.listRecentLogs(session.id, MAX_HISTORY_LOGS));
    } else {
      session = await this.repository.createSession({
        userId: command.user.id,
        title: buildSessionTitle(message),
      });
    }

    const startedAt = this.now();
    let aiData: RagChatData;

    try {
      aiData = await this.aiClient.ragChat(
        {
          message,
          conversation_id: session.id,
          // Role/identity always come from the verified JWT, never from the request body.
          user_role: command.user.role,
          user_id: command.user.id,
          history,
        },
        {
          ...(command.request !== undefined ? { request: command.request } : {}),
          timeoutMs: this.timeoutMs,
        },
      );
    } catch (error) {
      await this.repository.createLog({
        sessionId: session.id,
        userId: command.user.id,
        message,
        reply: null,
        isRelevant: null,
        toolsCalled: [],
        sources: [],
        latencyMs: Math.max(0, this.now() - startedAt),
        isFallback: true,
      });
      throw error;
    }

    const latencyMs = Math.max(0, this.now() - startedAt);
    const sources = aiData.sources.map(toSourceItem);
    const toolsCalled = [...aiData.tools_called];

    await this.repository.createLog({
      sessionId: session.id,
      userId: command.user.id,
      message,
      reply: aiData.reply,
      isRelevant: aiData.is_relevant,
      toolsCalled,
      sources,
      latencyMs,
      isFallback: aiData.is_fallback,
    });

    return Object.freeze({
      sessionId: session.id,
      reply: aiData.reply,
      isRelevant: aiData.is_relevant,
      toolsCalled,
      sources,
      isFallback: aiData.is_fallback,
      latencyMs,
    });
  }

  public async listSessions(
    userId: string,
    pagination: PaginationQuery,
  ): Promise<ChatPage<ChatSessionSummary>> {
    const page = await this.repository.listSessionsForUser(userId, {
      offset: pagination.offset,
      limit: pagination.limit,
    });
    return Object.freeze({ items: page.items.map(toSessionSummary), total: page.total });
  }

  public async listSessionMessages(
    userId: string,
    sessionId: string,
    pagination: PaginationQuery,
  ): Promise<ChatPage<ChatHistoryEntry>> {
    // Sessions are private to their owner; other users get 404 to avoid existence leaks.
    const session = await this.repository.findSessionForUser(sessionId, userId);
    if (!session) {
      throw createNotFoundError('Chat session was not found.');
    }
    const page = await this.repository.listLogs(session.id, {
      offset: pagination.offset,
      limit: pagination.limit,
    });
    return Object.freeze({ items: page.items.map(toHistoryEntry), total: page.total });
  }

  public async deleteSession(userId: string, sessionId: string): Promise<void> {
    const deleted = await this.repository.deleteSessionForUser(sessionId, userId);
    if (!deleted) {
      throw createNotFoundError('Chat session was not found.');
    }
  }

  public async deleteAllSessions(userId: string): Promise<{ deletedCount: number }> {
    const deletedCount = await this.repository.deleteAllSessionsForUser(userId);
    return { deletedCount };
  }
}
