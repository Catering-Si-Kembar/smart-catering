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
export const MAX_WAHA_HISTORY_CONTENT_LENGTH = 2_000;

export function clampWahaHistoryContent(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_WAHA_HISTORY_CONTENT_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_WAHA_HISTORY_CONTENT_LENGTH - 1).trimEnd()}…`;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function buildWhatsappSessionTitle(
  raw: string | null | undefined,
  fallback: string,
  rolePrefix?: string | null,
): string {
  const prefix = rolePrefix ? `[${rolePrefix}] ` : '';
  const compact = (raw ?? '').replace(/\s+/g, ' ').trim();
  const base = compact.length === 0 ? fallback : compact;
  const maxBodyLen = Math.max(10, SESSION_TITLE_MAX_LENGTH - prefix.length);
  const body = base.length > maxBodyLen ? `${base.slice(0, maxBodyLen - 1)}…` : base;
  return `${prefix}${body}`;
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
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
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

    if (customer) {
      return Object.freeze({
        customerId: customer.id,
        name: customer.name,
        phone: normalized,
      });
    }

    // PR #135 Point 4: Orders created via normal flow often store phone only in Order.customerPhone
    // without creating a separate Customer row; recognize them as verified CUSTOMER scoped by phone.
    const order = await db.order.findFirst({
      where: {
        customerPhone: { in: [...variants] },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        customerId: true,
        customerName: true,
        customer: {
          select: { phone: true },
        },
      },
    });

    if (!order) {
      return null;
    }

    const customerPhoneNormalized = normalizeWhatsappNumber(order.customer?.phone);
    const bindCustomerId =
      order.customerId !== null && customerPhoneNormalized === normalized ? order.customerId : null;

    return Object.freeze({
      customerId: bindCustomerId,
      name: order.customerName,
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
 * Provides restart-safe inboundMessageId deduplication, principal + role isolated INTERNAL
 * sessions (preventing ADMIN -> STAFF history/workflow leakage on phone transfer or role change),
 * clamped history turns (<= 2000 chars), workflowStateJson persistence, and E13 workflow cleanup.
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

    // PR #135 Blocker 2: Isolate INTERNAL sessions strictly by (audience, channel, userId, role).
    // Never reuse another user's session when a WhatsApp number is reassigned, and always start
    // a clean session when an account's role changes (e.g. ADMIN -> STAFF).
    if (input.audience === 'INTERNAL' && input.userId) {
      const roleTag = input.userRole ?? 'STAFF';
      const rolePrefix = `[${roleTag}]`;

      // Clear any stale INTERNAL workflow state belonging to other users who previously used this number,
      // or belonging to this user under a different role.
      await db.chatSession.updateMany({
        where: {
          audience: 'INTERNAL',
          channel: 'WHATSAPP',
          OR: [
            {
              whatsappNumber: input.whatsappNumber,
              NOT: { userId: input.userId },
            },
            {
              userId: input.userId,
              OR: [{ title: null }, { NOT: { title: { startsWith: rolePrefix } } }],
            },
          ],
        },
        data: { workflowStateJson: Prisma.DbNull },
      });

      const existingInternal = await db.chatSession.findFirst({
        where: {
          audience: 'INTERNAL',
          channel: 'WHATSAPP',
          userId: input.userId,
          title: { startsWith: rolePrefix },
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          audience: true,
          whatsappNumber: true,
          userId: true,
          workflowStateJson: true,
        },
      });

      if (existingInternal) {
        if (existingInternal.whatsappNumber !== input.whatsappNumber) {
          await db.chatSession.update({
            where: { id: existingInternal.id },
            data: { whatsappNumber: input.whatsappNumber },
          });
        }
        return Object.freeze({
          id: existingInternal.id,
          audience: existingInternal.audience,
          whatsappNumber: input.whatsappNumber,
          userId: existingInternal.userId,
          userRole: roleTag,
          workflowStateJson: existingInternal.workflowStateJson ?? null,
        });
      }

      const createdInternal = await db.chatSession.create({
        data: {
          audience: 'INTERNAL',
          channel: 'WHATSAPP',
          whatsappNumber: input.whatsappNumber,
          userId: input.userId,
          customerId: null,
          customerPhone: null,
          title: buildWhatsappSessionTitle(input.title, 'WhatsApp Internal', roleTag),
        },
        select: {
          id: true,
          audience: true,
          whatsappNumber: true,
          userId: true,
          workflowStateJson: true,
        },
      });

      return Object.freeze({
        id: createdInternal.id,
        audience: createdInternal.audience,
        whatsappNumber: createdInternal.whatsappNumber ?? input.whatsappNumber,
        userId: createdInternal.userId,
        userRole: roleTag,
        workflowStateJson: createdInternal.workflowStateJson ?? null,
      });
    }

    const existingExternal = await db.chatSession.findFirst({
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
        customerId: true,
        customerPhone: true,
        workflowStateJson: true,
      },
    });

    if (existingExternal) {
      const shouldSyncExternal =
        (input.customerId !== undefined && existingExternal.customerId !== input.customerId) ||
        (input.customerPhone !== undefined &&
          existingExternal.customerPhone !== input.customerPhone);
      if (shouldSyncExternal) {
        await db.chatSession.update({
          where: { id: existingExternal.id },
          data: {
            ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
            ...(input.customerPhone !== undefined ? { customerPhone: input.customerPhone } : {}),
          },
        });
      }
      return Object.freeze({
        id: existingExternal.id,
        audience: existingExternal.audience,
        whatsappNumber: existingExternal.whatsappNumber ?? input.whatsappNumber,
        workflowStateJson: existingExternal.workflowStateJson ?? null,
      });
    }

    const createdExternal = await db.chatSession.create({
      data: {
        audience: input.audience,
        channel: 'WHATSAPP',
        whatsappNumber: input.whatsappNumber,
        userId: null,
        customerId: input.customerId ?? null,
        customerPhone: input.customerPhone ?? input.whatsappNumber,
        title: buildWhatsappSessionTitle(input.title, 'WhatsApp Pelanggan'),
      },
      select: {
        id: true,
        audience: true,
        whatsappNumber: true,
        workflowStateJson: true,
      },
    });

    return Object.freeze({
      id: createdExternal.id,
      audience: createdExternal.audience,
      whatsappNumber: createdExternal.whatsappNumber ?? input.whatsappNumber,
      workflowStateJson: createdExternal.workflowStateJson ?? null,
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
      if (row.reply === null) {
        continue;
      }
      // PR #135 Blocker 1: Clamp both user and assistant history turns to <= 2000 chars
      // so oversized messages never cause FastAPI 422 validation loops.
      const userContent = clampWahaHistoryContent(row.message);
      const assistantContent = clampWahaHistoryContent(row.reply);
      if (userContent.length === 0 || assistantContent.length === 0) {
        continue;
      }
      turns.push({ role: 'user', content: userContent });
      turns.push({ role: 'assistant', content: assistantContent });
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
