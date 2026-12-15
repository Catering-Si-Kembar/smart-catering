import { getDb, Prisma } from '@smart-catering/db';
import { buildIndonesianPhoneVariants } from '../../modules/agent-tools/service.js';
import { normalizeWhatsappNumber } from './phone.js';
import type {
  WahaChatHistoryTurn,
  WahaChatLogEntry,
  WahaChatLogPort,
  WahaExternalCustomer,
  WahaGetOrCreateSessionInput,
  WahaRegisteredUser,
  WahaSessionRecord,
  WahaUserDirectoryPort,
} from './types.js';

const DEFAULT_HISTORY_LIMIT = 6;
const SESSION_TITLE_MAX_LENGTH = 60;

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function buildWhatsappSessionTitle(raw: string | null | undefined, fallback: string): string {
  const compact = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (compact.length === 0) {
    return fallback;
  }
  return compact.length > SESSION_TITLE_MAX_LENGTH
    ? `${compact.slice(0, SESSION_TITLE_MAX_LENGTH - 1)}…`
    : compact;
}

/**
 * Live PostgreSQL-backed WAHA identity directory (AI-14).
 * Intentionally performs zero in-memory caching so unlinking or deactivating a staff
 * user revokes INTERNAL WhatsApp privileges on the very next webhook (E13).
 */
export class PrismaWahaUserDirectory implements WahaUserDirectoryPort {
  public async findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }
    const variants = buildIndonesianPhoneVariants(normalized);
    if (variants.length === 0) {
      return null;
    }

    const db = getDb();
    const user = await db.user.findFirst({
      where: {
        isActive: true,
        whatsappNumber: { in: [...variants] },
      },
      select: {
        id: true,
        role: true,
        name: true,
        whatsappNumber: true,
      },
    });

    if (!user || !user.whatsappNumber) {
      return null;
    }

    return Object.freeze({
      userId: user.id,
      role: user.role,
      whatsappNumber: normalized,
      name: user.name,
    });
  }

  public async findExternalCustomerByPhone(
    normalizedPhone: string,
  ): Promise<WahaExternalCustomer | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }
    const variants = buildIndonesianPhoneVariants(normalized);
    if (variants.length === 0) {
      return null;
    }

    const db = getDb();
    const customer = await db.customer.findFirst({
      where: {
        phone: { in: [...variants] },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        name: true,
        phone: true,
      },
    });

    if (!customer) {
      return null;
    }

    return Object.freeze({
      customerId: customer.id,
      name: customer.name,
      phone: normalized,
    });
  }

  public async countWhitelistedUsers(): Promise<number> {
    const db = getDb();
    return db.user.count({
      where: {
        isActive: true,
        whatsappNumber: { not: null },
      },
    });
  }
}

/**
 * Persistent PostgreSQL-backed WAHA ChatSession + ChatLog store (AI-14).
 * Provides restart-safe inboundMessageId deduplication, audience-isolated sessions
 * (INTERNAL vs EXTERNAL), workflowStateJson persistence, and instant internal workflow
 * cleanup on staff revocation (E13).
 */
export class PrismaWahaChatStore implements WahaChatLogPort {
  public async hasProcessedInboundMessage(inboundMessageId: string): Promise<boolean> {
    const trimmed = inboundMessageId.trim();
    if (trimmed.length === 0) {
      return false;
    }
    const db = getDb();
    const existing = await db.chatLog.findUnique({
      where: { inboundMessageId: trimmed },
      select: { id: true },
    });
    return existing !== null;
  }

  public async getOrCreateSession(input: WahaGetOrCreateSessionInput): Promise<WahaSessionRecord> {
    const db = getDb();
    const existing = await db.chatSession.findFirst({
      where: {
        audience: input.audience,
        channel: 'WHATSAPP',
        whatsappNumber: input.whatsappNumber,
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        audience: true,
        whatsappNumber: true,
        userId: true,
        customerId: true,
        customerPhone: true,
        workflowStateJson: true,
      },
    });

    if (existing) {
      const shouldSyncOwner =
        (input.userId !== undefined && existing.userId !== input.userId) ||
        (input.customerId !== undefined && existing.customerId !== input.customerId) ||
        (input.customerPhone !== undefined && existing.customerPhone !== input.customerPhone);
      if (shouldSyncOwner) {
        await db.chatSession.update({
          where: { id: existing.id },
          data: {
            ...(input.userId !== undefined ? { userId: input.userId } : {}),
            ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
            ...(input.customerPhone !== undefined ? { customerPhone: input.customerPhone } : {}),
          },
        });
      }
      return Object.freeze({
        id: existing.id,
        audience: existing.audience,
        whatsappNumber: existing.whatsappNumber ?? input.whatsappNumber,
        workflowStateJson: existing.workflowStateJson ?? null,
      });
    }

    const created = await db.chatSession.create({
      data: {
        audience: input.audience,
        channel: 'WHATSAPP',
        whatsappNumber: input.whatsappNumber,
        userId: input.audience === 'INTERNAL' ? (input.userId ?? null) : null,
        customerId: input.audience === 'EXTERNAL' ? (input.customerId ?? null) : null,
        customerPhone:
          input.audience === 'EXTERNAL' ? (input.customerPhone ?? input.whatsappNumber) : null,
        title: buildWhatsappSessionTitle(
          input.title,
          input.audience === 'INTERNAL' ? 'WhatsApp Internal' : 'WhatsApp Pelanggan',
        ),
      },
      select: {
        id: true,
        audience: true,
        whatsappNumber: true,
        workflowStateJson: true,
      },
    });

    return Object.freeze({
      id: created.id,
      audience: created.audience,
      whatsappNumber: created.whatsappNumber ?? input.whatsappNumber,
      workflowStateJson: created.workflowStateJson ?? null,
    });
  }

  public async clearInternalWorkflowStatesForPhone(whatsappNumber: string): Promise<void> {
    const normalized = normalizeWhatsappNumber(whatsappNumber);
    if (!normalized) {
      return;
    }
    const variants = buildIndonesianPhoneVariants(normalized);
    const db = getDb();
    await db.chatSession.updateMany({
      where: {
        audience: 'INTERNAL',
        channel: 'WHATSAPP',
        whatsappNumber: { in: [...variants] },
      },
      data: {
        workflowStateJson: Prisma.DbNull,
      },
    });
  }

  public async getRecentHistory(
    conversationId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<readonly WahaChatHistoryTurn[]> {
    const maxLogs = Math.max(1, Math.ceil(Math.max(0, limit) / 2));
    if (limit <= 0) {
      return [];
    }
    const db = getDb();
    const rows = await db.chatLog.findMany({
      where: {
        sessionId: conversationId,
        isFallback: false,
        reply: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      take: maxLogs,
      select: {
        message: true,
        reply: true,
      },
    });

    const turns: WahaChatHistoryTurn[] = [];
    for (const row of rows.reverse()) {
      if (row.reply !== null && row.reply.trim().length > 0) {
        turns.push({ role: 'user', content: row.message });
        turns.push({ role: 'assistant', content: row.reply });
      }
    }
    return turns.slice(-limit);
  }

  public async recordExchange(entry: WahaChatLogEntry): Promise<void> {
    const db = getDb();
    const sessionUpdateData: Prisma.ChatSessionUpdateInput = {
      updatedAt: new Date(entry.createdAt),
      ...(entry.updateWorkflowState
        ? {
            workflowStateJson:
              entry.workflowStateJson === null || entry.workflowStateJson === undefined
                ? Prisma.DbNull
                : (entry.workflowStateJson as Prisma.InputJsonValue),
          }
        : {}),
    };

    try {
      await db.$transaction([
        db.chatLog.create({
          data: {
            sessionId: entry.conversationId,
            userId: entry.userId,
            channel: 'WHATSAPP',
            message: entry.userMessage,
            reply: entry.assistantReply,
            isRelevant: entry.isRelevant,
            ...(entry.intent !== undefined ? { intent: entry.intent } : {}),
            ...(entry.confidence !== undefined ? { confidence: entry.confidence } : {}),
            ...(entry.agentId !== undefined ? { agentId: entry.agentId } : {}),
            ...(entry.skillsUsed !== undefined ? { skillsUsed: [...entry.skillsUsed] } : {}),
            toolsCalled: [...entry.toolsCalled],
            ...(entry.sources !== undefined
              ? { sourcesJson: entry.sources as unknown as Prisma.InputJsonValue }
              : {}),
            ...(entry.latencyMs !== undefined ? { latencyMs: entry.latencyMs } : {}),
            isFallback: entry.isFallback,
            deliveryStatus: entry.deliveryStatus,
            inboundMessageId: entry.inboundMessageId,
          },
        }),
        db.chatSession.update({
          where: { id: entry.conversationId },
          data: sessionUpdateData,
        }),
      ]);
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        // Concurrent duplicate webhook already persisted this inboundMessageId.
        return;
      }
      throw error;
    }
  }
}
