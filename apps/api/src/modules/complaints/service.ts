import { randomBytes } from 'node:crypto';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  createForbiddenError,
  createNotFoundError,
  createServiceUnavailableError,
} from '../../lib/errors.js';
import { buildIndonesianPhoneVariants } from '../agent-tools/service.js';
import type { AgentActorAudience, AgentActorContext } from '../agent-tools/types.js';
import { PrismaComplaintsRepository } from './repository.js';
import {
  DEFAULT_COMPLAINTS_LIMIT,
  type AdminListComplaintsQueryInput,
  type CreateComplaintBodyInput,
  type ListComplaintsQueryInput,
  type UpdateComplaintBodyInput,
} from './schemas.js';
import type {
  AdminComplaintTicketDto,
  AdminComplaintsListResult,
  ComplaintEscalationResultDto,
  ComplaintNotificationStatus,
  ComplaintTicketDto,
  ComplaintTicketRecord,
  ComplaintsRepository,
} from './types.js';

export interface ComplaintsServiceDependencies {
  repository?: ComplaintsRepository | undefined;
  envOverride?: RuntimeEnvironment | undefined;
  now?: (() => Date) | undefined;
}

function resolveActorAudience(actor: AgentActorContext): AgentActorAudience {
  if (actor.audience !== undefined) {
    return actor.audience;
  }
  return actor.role === 'ADMIN' || actor.role === 'STAFF' ? 'INTERNAL' : 'EXTERNAL';
}

function isComplaintWritesEnabled(env: RuntimeEnvironment): boolean {
  const raw = env['AI_V2_COMPLAINT_WRITES_ENABLED']?.trim().toLowerCase();
  if (!raw) {
    return false;
  }
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function mapNotificationStatus(
  raw: 'PENDING' | 'SENT' | 'FAILED' | null,
): ComplaintNotificationStatus {
  if (raw === 'SENT') return 'sent';
  if (raw === 'FAILED') return 'failed';
  return 'queued';
}

function toComplaintDto(record: ComplaintTicketRecord): ComplaintTicketDto {
  return Object.freeze({
    id: record.id,
    ticketNumber: record.ticketNumber,
    idempotencyKey: record.idempotencyKey,
    orderId: record.orderId,
    orderNumber: record.orderNumber ?? null,
    customerId: record.customerId,
    customerName: record.customerName,
    channel: record.channel,
    category: record.category,
    summary: record.summary,
    sentiment: record.sentiment,
    needsAttention: record.needsAttention,
    status: record.status,
    notificationLogId: record.notificationLogId,
    isSynthetic: record.isSynthetic,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

function toAdminComplaintDto(record: ComplaintTicketRecord): AdminComplaintTicketDto {
  return Object.freeze({
    ...toComplaintDto(record),
    customerPhone: record.customerPhone ?? null,
  });
}

const MAX_TICKET_CREATION_ATTEMPTS = 5;

function generateTicketNumber(now: Date): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `CMP-${year}${month}-${suffix}`;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

export class ComplaintsService {
  private readonly repository: ComplaintsRepository;
  private readonly env: RuntimeEnvironment;
  private readonly now: () => Date;

  public constructor(dependencies: ComplaintsServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaComplaintsRepository();
    this.env = dependencies.envOverride ?? process.env;
    this.now = dependencies.now ?? (() => new Date());
  }

  public async createComplaintTicket(
    actor: AgentActorContext,
    input: CreateComplaintBodyInput,
  ): Promise<ComplaintEscalationResultDto> {
    if (!isComplaintWritesEnabled(this.env)) {
      throw createServiceUnavailableError(
        'AI V2 complaint ticket creation is temporarily disabled (AI_V2_COMPLAINT_WRITES_ENABLED=false).',
      );
    }

    const idempotencyKey = input.idempotencyKey.trim();
    const existing = await this.repository.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      return this.buildDuplicateEscalationResult(existing);
    }

    const audience = resolveActorAudience(actor);
    const verifiedCustomerId = audience === 'EXTERNAL' ? (actor.customerId?.trim() ?? null) : null;
    const verifiedPhone = audience === 'EXTERNAL' ? (actor.verifiedPhone?.trim() ?? null) : null;
    const phoneVariants = verifiedPhone ? buildIndonesianPhoneVariants(verifiedPhone) : [];

    let resolvedOrderId: string | null = null;
    let resolvedCustomerId: string | null = verifiedCustomerId;

    const requestedOrderId = input.orderId?.trim() || undefined;
    const requestedOrderNumber = input.orderNumber?.trim() || undefined;
    if (requestedOrderId || requestedOrderNumber) {
      if (audience === 'EXTERNAL' && !verifiedCustomerId && phoneVariants.length === 0) {
        throw createForbiddenError(
          'Verified customer identity is required to attach an order reference to a complaint.',
        );
      }
      const order = await this.repository.findOrderByIdentifier({
        orderId: requestedOrderId,
        orderNumber: requestedOrderNumber,
        customerId: audience === 'EXTERNAL' ? (verifiedCustomerId ?? undefined) : undefined,
        verifiedPhoneVariants:
          audience === 'EXTERNAL' && phoneVariants.length > 0 ? phoneVariants : undefined,
      });
      if (order) {
        resolvedOrderId = order.id;
        resolvedCustomerId = resolvedCustomerId ?? order.customerId;
      } else if (audience === 'EXTERNAL') {
        throw createForbiddenError(
          'Order reference was not found or does not belong to the verified customer.',
        );
      }
    }

    const category = input.category ?? 'GENERAL';
    const channel = input.channel ?? 'WEB';
    const needsAttention = Boolean(input.needsAttention) || category === 'FOOD_QUALITY';
    // P0-6: Unverified GUEST must never write untrusted phone strings into ownership-scoped customerPhone.
    const customerPhone =
      audience === 'EXTERNAL' ? verifiedPhone : input.customerPhone?.trim() || null;

    let created: ComplaintTicketRecord | null = null;
    for (let attempt = 0; attempt < MAX_TICKET_CREATION_ATTEMPTS; attempt += 1) {
      const ticketNumber = generateTicketNumber(this.now());
      try {
        created = await this.repository.createTicket({
          ticketNumber,
          idempotencyKey,
          orderId: resolvedOrderId,
          customerId: resolvedCustomerId,
          customerName: input.customerName.trim(),
          customerPhone,
          channel,
          category,
          summary: input.summary.trim(),
          sentiment: input.sentiment ? input.sentiment.toUpperCase() : null,
          needsAttention,
          isSynthetic: Boolean(input.isSynthetic),
        });
        break;
      } catch (error) {
        if (!isPrismaUniqueConstraintError(error)) {
          throw error;
        }
        // Check if a concurrent request already created this ticket with the same idempotencyKey.
        const racedExisting = await this.repository.findByIdempotencyKey(idempotencyKey);
        if (racedExisting) {
          return this.buildDuplicateEscalationResult(racedExisting);
        }
        if (attempt === MAX_TICKET_CREATION_ATTEMPTS - 1) {
          throw error;
        }
      }
    }

    if (!created) {
      throw new Error('Failed to create complaint ticket after unique ticket number retries.');
    }

    // Outbox notification strictly resolves active ADMIN recipients from the backend DB.
    let primaryNotificationLogId: string | null = null;
    let notificationStatus: ComplaintNotificationStatus = 'queued';
    let notificationError: string | null = null;
    const queuedChannels: ('IN_APP' | 'WHATSAPP')[] = [];

    try {
      const admins = await this.repository.findActiveAdminRecipients();
      if (admins.length === 0) {
        notificationStatus = 'failed';
        notificationError = 'No active ADMIN recipients configured in backend database.';
      } else {
        const priorityPrefix = needsAttention ? '[PRIORITAS] ' : '';
        const title = `${priorityPrefix}Eskalasi Keluhan ${created.ticketNumber} (${category})`;
        const orderNote = created.orderNumber ? ` | Order: ${created.orderNumber}` : '';
        const message =
          `Tiket ${created.ticketNumber} dari ${created.customerName} (${channel}${orderNote}): ` +
          `${created.summary.slice(0, 280)}`;

        for (const admin of admins) {
          const inAppLog = await this.repository.enqueueEscalationNotification({
            idempotencyKey: `complaint_escalation:${created.ticketNumber}:IN_APP:${admin.id}`,
            channel: 'IN_APP',
            recipient: admin.id,
            title,
            message,
          });
          if (primaryNotificationLogId === null) {
            primaryNotificationLogId = inAppLog.id;
            notificationStatus = mapNotificationStatus(inAppLog.status);
          }
          if (!queuedChannels.includes('IN_APP')) {
            queuedChannels.push('IN_APP');
          }

          if (admin.whatsappNumber && admin.whatsappNumber.trim().length > 0) {
            await this.repository.enqueueEscalationNotification({
              idempotencyKey: `complaint_escalation:${created.ticketNumber}:WHATSAPP:${admin.id}`,
              channel: 'WHATSAPP',
              recipient: admin.whatsappNumber.trim(),
              title,
              message,
            });
            if (!queuedChannels.includes('WHATSAPP')) {
              queuedChannels.push('WHATSAPP');
            }
          }
        }

        if (primaryNotificationLogId !== null) {
          await this.repository.attachNotificationLogId(created.id, primaryNotificationLogId);
        }
      }
    } catch (error) {
      notificationStatus = 'failed';
      notificationError =
        error instanceof Error
          ? error.message.slice(0, 200)
          : 'Failed to enqueue escalation notification.';
    }

    const finalTicket: ComplaintTicketRecord = primaryNotificationLogId
      ? Object.freeze({ ...created, notificationLogId: primaryNotificationLogId })
      : created;

    return Object.freeze({
      ticket: toComplaintDto(finalTicket),
      isDuplicate: false,
      notificationStatus,
      notificationLogId: primaryNotificationLogId,
      notificationChannelsQueued: Object.freeze(queuedChannels),
      partialSuccess: notificationStatus === 'failed',
      notificationError,
    });
  }

  private async buildDuplicateEscalationResult(
    existing: ComplaintTicketRecord,
  ): Promise<ComplaintEscalationResultDto> {
    if (typeof this.repository.findEscalationNotificationStatuses === 'function') {
      const logs = await this.repository.findEscalationNotificationStatuses(existing.ticketNumber);
      if (logs.length > 0) {
        const anyFailed = logs.some((log) => log.status === 'FAILED');
        const allFailed = logs.every((log) => log.status === 'FAILED');
        const allSent = logs.every((log) => log.status === 'SENT');
        const notificationStatus: ComplaintNotificationStatus = allFailed
          ? 'failed'
          : allSent
            ? 'sent'
            : anyFailed
              ? 'failed'
              : 'queued';
        return Object.freeze({
          ticket: toComplaintDto(existing),
          isDuplicate: true,
          notificationStatus,
          notificationLogId: existing.notificationLogId,
          notificationChannelsQueued: Object.freeze([]),
          partialSuccess: existing.notificationLogId === null || anyFailed,
          notificationError: anyFailed
            ? 'One or more escalation notifications failed delivery.'
            : existing.notificationLogId === null
              ? 'Previous escalation notification was not recorded.'
              : null,
        });
      }
    }

    const existingNotifStatus = existing.notificationLogId
      ? await this.repository.findNotificationStatusById(existing.notificationLogId)
      : null;
    return Object.freeze({
      ticket: toComplaintDto(existing),
      isDuplicate: true,
      notificationStatus: existing.notificationLogId
        ? mapNotificationStatus(existingNotifStatus)
        : 'failed',
      notificationLogId: existing.notificationLogId,
      notificationChannelsQueued: Object.freeze([]),
      partialSuccess: existing.notificationLogId === null || existingNotifStatus === 'FAILED',
      notificationError:
        existing.notificationLogId === null
          ? 'Previous escalation notification was not recorded.'
          : null,
    });
  }

  public async listComplaintTickets(
    actor: AgentActorContext,
    query: ListComplaintsQueryInput,
  ): Promise<readonly ComplaintTicketDto[]> {
    const audience = resolveActorAudience(actor);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_COMPLAINTS_LIMIT;

    if (audience === 'EXTERNAL') {
      const customerId = actor.customerId?.trim() || undefined;
      const phoneVariants = actor.verifiedPhone
        ? buildIndonesianPhoneVariants(actor.verifiedPhone)
        : [];
      if (actor.role !== 'CUSTOMER' || (!customerId && phoneVariants.length === 0)) {
        throw createForbiddenError(
          'Verified customer identity (X-Customer-Id or X-Verified-Phone) is required to view complaint tickets.',
        );
      }

      const rows = await this.repository.listTickets({
        ticketNumber: query.ticketNumber?.trim(),
        status: query.status,
        category: query.category,
        customerId,
        verifiedPhoneVariants: phoneVariants.length > 0 ? phoneVariants : undefined,
        limit,
      });
      return rows.map(toComplaintDto);
    }

    const rows = await this.repository.listTickets({
      ticketNumber: query.ticketNumber?.trim(),
      status: query.status,
      category: query.category,
      limit,
    });
    return rows.map(toComplaintDto);
  }

  public async listAdminComplaints(
    query: AdminListComplaintsQueryInput,
    pagination: Readonly<{ page: number; limit: number }>,
  ): Promise<AdminComplaintsListResult> {
    const includeSynthetic = query.includeSynthetic !== 'false';
    const needsAttention =
      query.needsAttention === 'true' ? true : query.needsAttention === 'false' ? false : undefined;
    const search = query.search?.trim() || undefined;

    if (typeof this.repository.listAdminTickets === 'function') {
      const result = await this.repository.listAdminTickets({
        status: query.status,
        category: query.category,
        needsAttention,
        includeSynthetic,
        search,
        page: pagination.page,
        limit: pagination.limit,
      });
      return Object.freeze({
        items: result.items.map(toAdminComplaintDto),
        total: result.total,
        counts: result.counts,
      });
    }

    const fallbackRows = await this.repository.listTickets({
      status: query.status,
      category: query.category,
      limit: pagination.limit,
    });
    const open = fallbackRows.filter((r) => r.status === 'OPEN').length;
    const inReview = fallbackRows.filter((r) => r.status === 'IN_REVIEW').length;
    const resolved = fallbackRows.filter((r) => r.status === 'RESOLVED').length;
    const closed = fallbackRows.filter((r) => r.status === 'CLOSED').length;
    const priority = fallbackRows.filter(
      (r) => r.needsAttention && (r.status === 'OPEN' || r.status === 'IN_REVIEW'),
    ).length;

    return Object.freeze({
      items: fallbackRows.map(toAdminComplaintDto),
      total: fallbackRows.length,
      counts: Object.freeze({
        all: fallbackRows.length,
        open,
        inReview,
        resolved,
        closed,
        priority,
      }),
    });
  }

  public async updateAdminComplaint(
    id: string,
    input: UpdateComplaintBodyInput,
  ): Promise<AdminComplaintTicketDto> {
    if (typeof this.repository.updateTicket !== 'function') {
      throw createServiceUnavailableError('Complaint update repository is not configured.');
    }
    const updated = await this.repository.updateTicket(id.trim(), {
      status: input.status,
      needsAttention: input.needsAttention,
    });
    if (!updated) {
      throw createNotFoundError(`Tiket keluhan dengan ID '${id}' tidak ditemukan.`);
    }
    return toAdminComplaintDto(updated);
  }
}
