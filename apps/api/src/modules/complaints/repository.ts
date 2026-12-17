import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AdminRecipientRecord,
  ComplaintTicketRecord,
  ComplaintsRepository,
  CreateComplaintRecordInput,
  EnqueueEscalationNotificationInput,
  EnqueueEscalationNotificationResult,
  QueryComplaintsFilter,
} from './types.js';

export class PrismaComplaintsRepository implements ComplaintsRepository {
  public async findByIdempotencyKey(idempotencyKey: string): Promise<ComplaintTicketRecord | null> {
    const db = getDb();
    const row = await db.complaintTicket.findUnique({
      where: { idempotencyKey },
      include: { order: { select: { orderNumber: true } } },
    });
    if (!row) {
      return null;
    }
    return Object.freeze({
      ...row,
      orderNumber: row.order?.orderNumber ?? null,
    });
  }

  public async findOrderByIdentifier(
    params: Readonly<{
      orderId?: string | undefined;
      orderNumber?: string | undefined;
      customerId?: string | undefined;
      verifiedPhoneVariants?: readonly string[] | undefined;
    }>,
  ): Promise<Readonly<{ id: string; orderNumber: string; customerId: string | null }> | null> {
    const db = getDb();
    const andClauses: Prisma.OrderWhereInput[] = [];
    if (params.orderId) {
      andClauses.push({ id: params.orderId });
    } else if (params.orderNumber) {
      andClauses.push({ orderNumber: { equals: params.orderNumber, mode: 'insensitive' } });
    } else {
      return null;
    }

    const ownershipClauses: Prisma.OrderWhereInput[] = [];
    if (params.customerId) {
      ownershipClauses.push({ customerId: params.customerId });
    }
    if (params.verifiedPhoneVariants && params.verifiedPhoneVariants.length > 0) {
      ownershipClauses.push({ customerPhone: { in: [...params.verifiedPhoneVariants] } });
      ownershipClauses.push({ customer: { phone: { in: [...params.verifiedPhoneVariants] } } });
    }
    if (ownershipClauses.length > 0) {
      andClauses.push({ OR: ownershipClauses });
    }

    const row = await db.order.findFirst({
      where: { AND: andClauses },
      select: { id: true, orderNumber: true, customerId: true },
    });
    return row ? Object.freeze({ ...row }) : null;
  }

  public async createTicket(input: CreateComplaintRecordInput): Promise<ComplaintTicketRecord> {
    const db = getDb();
    const row = await db.complaintTicket.create({
      data: {
        ticketNumber: input.ticketNumber,
        idempotencyKey: input.idempotencyKey,
        orderId: input.orderId,
        customerId: input.customerId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        channel: input.channel,
        category: input.category,
        summary: input.summary,
        sentiment: input.sentiment,
        needsAttention: input.needsAttention,
        isSynthetic: input.isSynthetic,
      },
      include: { order: { select: { orderNumber: true } } },
    });
    return Object.freeze({
      ...row,
      orderNumber: row.order?.orderNumber ?? null,
    });
  }

  public async attachNotificationLogId(ticketId: string, notificationLogId: string): Promise<void> {
    const db = getDb();
    await db.complaintTicket.update({
      where: { id: ticketId },
      data: { notificationLogId },
    });
  }

  public async findNotificationStatusById(
    notificationLogId: string,
  ): Promise<'PENDING' | 'SENT' | 'FAILED' | null> {
    const db = getDb();
    const row = await db.notificationLog.findUnique({
      where: { id: notificationLogId },
      select: { status: true },
    });
    return row?.status ?? null;
  }

  public async findEscalationNotificationStatuses(
    ticketNumber: string,
  ): Promise<
    readonly Readonly<{ id: string; channel: string; status: 'PENDING' | 'SENT' | 'FAILED' }>[]
  > {
    const db = getDb();
    const rows = await db.notificationLog.findMany({
      where: {
        type: 'COMPLAINT_ESCALATION',
        idempotencyKey: { startsWith: `complaint_escalation:${ticketNumber}:` },
      },
      select: { id: true, channel: true, status: true },
    });
    return rows.map((row) => Object.freeze({ ...row }));
  }

  public async findActiveAdminRecipients(): Promise<readonly AdminRecipientRecord[]> {
    const db = getDb();
    const rows = await db.user.findMany({
      where: { role: 'ADMIN', isActive: true },
      select: { id: true, username: true, name: true, whatsappNumber: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => Object.freeze({ ...row }));
  }

  public async enqueueEscalationNotification(
    input: EnqueueEscalationNotificationInput,
  ): Promise<EnqueueEscalationNotificationResult> {
    const db = getDb();
    const row = await db.notificationLog.upsert({
      where: { idempotencyKey: input.idempotencyKey },
      create: {
        idempotencyKey: input.idempotencyKey,
        type: 'COMPLAINT_ESCALATION',
        channel: input.channel,
        recipient: input.recipient,
        title: input.title,
        message: input.message,
        status: 'PENDING',
      },
      update: {},
      select: { id: true, status: true },
    });
    return Object.freeze({ id: row.id, status: row.status });
  }

  public async listTickets(
    filter: QueryComplaintsFilter,
  ): Promise<readonly ComplaintTicketRecord[]> {
    const db = getDb();
    const andClauses: Prisma.ComplaintTicketWhereInput[] = [];

    if (filter.ticketNumber) {
      andClauses.push({
        ticketNumber: { contains: filter.ticketNumber, mode: 'insensitive' },
      });
    }
    if (filter.status) {
      andClauses.push({ status: filter.status });
    }
    if (filter.category) {
      andClauses.push({ category: filter.category });
    }

    const ownershipClauses: Prisma.ComplaintTicketWhereInput[] = [];
    if (filter.customerId) {
      ownershipClauses.push({ customerId: filter.customerId });
    }
    if (filter.verifiedPhoneVariants && filter.verifiedPhoneVariants.length > 0) {
      ownershipClauses.push({ customerPhone: { in: [...filter.verifiedPhoneVariants] } });
      ownershipClauses.push({ customer: { phone: { in: [...filter.verifiedPhoneVariants] } } });
    }
    if (ownershipClauses.length > 0) {
      andClauses.push({ OR: ownershipClauses });
    }

    const rows = await db.complaintTicket.findMany({
      where: andClauses.length > 0 ? { AND: andClauses } : {},
      include: { order: { select: { orderNumber: true } } },
      orderBy: { createdAt: 'desc' },
      take: filter.limit,
    });

    return rows.map((row) =>
      Object.freeze({
        ...row,
        orderNumber: row.order?.orderNumber ?? null,
      }),
    );
  }
}
