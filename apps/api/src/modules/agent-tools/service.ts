import { createForbiddenError, createValidationError } from '../../lib/errors.js';
import { PrismaAgentToolsRepository } from './repository.js';
import {
  DEFAULT_AGENT_INVOICES_LIMIT,
  DEFAULT_AGENT_ORDERS_LIMIT,
  DEFAULT_AGENT_SCHEDULE_LIMIT,
  parseEndOfUtcDay,
  parseStartOfUtcDay,
  type AgentInvoicesQueryInput,
  type AgentOrdersQueryInput,
  type AgentScheduleQueryInput,
} from './schemas.js';
import type {
  AgentActorContext,
  AgentInvoiceDto,
  AgentOrderDto,
  AgentScheduleItemDto,
  AgentToolsRepository,
  InvoiceToolRecord,
  OrderToolRecord,
} from './types.js';

export type SecurityAuditEvent = Readonly<{
  event: 'agent_tool_rbac_denied';
  tool: 'orders' | 'schedule' | 'invoices';
  actorRole: string | null;
  actorId: string | null;
  requestId: string;
  instance: string;
  reason: string;
}>;

export type SecurityAuditLogger = (entry: SecurityAuditEvent) => void;

const defaultSecurityAuditLogger: SecurityAuditLogger = (entry) => {
  console.warn(JSON.stringify(entry));
};

export interface AgentToolsServiceDependencies {
  repository?: AgentToolsRepository | undefined;
  securityAuditLogger?: SecurityAuditLogger | undefined;
}

function toIsoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function validateDateRange(startDate?: string, endDate?: string): void {
  if (startDate !== undefined && endDate !== undefined && startDate > endDate) {
    throw createValidationError([
      { path: 'endDate', code: 'invalid_value', message: 'Invalid value' },
    ]);
  }
}

function toOrderDto(record: OrderToolRecord, includeFinancials: boolean): AgentOrderDto {
  const totalPortions = record.items.reduce((sum, item) => sum + item.portion, 0);
  const items = record.items.map((item) =>
    Object.freeze(
      includeFinancials
        ? {
            menuName: item.menuName,
            portion: item.portion,
            notes: item.notes,
            unitPrice: item.unitPrice,
            subtotal: item.subtotal,
          }
        : {
            menuName: item.menuName,
            portion: item.portion,
            notes: item.notes,
          },
    ),
  );

  return Object.freeze(
    includeFinancials
      ? {
          id: record.id,
          orderNumber: record.orderNumber,
          customerName: record.customerName,
          eventDate: toIsoDateOnly(record.eventDate),
          eventTime: record.eventTime,
          deliveryAddress: record.deliveryAddress,
          notes: record.notes,
          status: record.status,
          totalPortions,
          totalAmount: record.totalAmount,
          items,
        }
      : {
          id: record.id,
          orderNumber: record.orderNumber,
          customerName: record.customerName,
          eventDate: toIsoDateOnly(record.eventDate),
          eventTime: record.eventTime,
          deliveryAddress: record.deliveryAddress,
          notes: record.notes,
          status: record.status,
          totalPortions,
          items,
        },
  );
}

function toScheduleDto(record: OrderToolRecord): AgentScheduleItemDto {
  const totalPortions = record.items.reduce((sum, item) => sum + item.portion, 0);
  return Object.freeze({
    id: record.id,
    orderNumber: record.orderNumber,
    customerName: record.customerName,
    eventDate: toIsoDateOnly(record.eventDate),
    eventTime: record.eventTime,
    deliveryAddress: record.deliveryAddress,
    notes: record.notes,
    status: record.status,
    totalPortions,
    items: record.items.map((item) =>
      Object.freeze({
        menuName: item.menuName,
        portion: item.portion,
        notes: item.notes,
      }),
    ),
  });
}

function toInvoiceDto(record: InvoiceToolRecord): AgentInvoiceDto {
  const remainingAmount = Math.max(0, record.totalAmount - record.paidAmount);
  return Object.freeze({
    id: record.id,
    invoiceNumber: record.invoiceNumber,
    orderId: record.orderId,
    orderNumber: record.order.orderNumber,
    customerName: record.order.customerName,
    eventDate: toIsoDateOnly(record.order.eventDate),
    orderStatus: record.order.status,
    totalAmount: record.totalAmount,
    minDpPercentage: record.minDpPercentage,
    minDpAmount: record.minDpAmount,
    paidAmount: record.paidAmount,
    remainingAmount,
    paymentStatus: record.paymentStatus,
    issuedAt: record.issuedAt.toISOString(),
    dueDate: record.dueDate ? record.dueDate.toISOString() : null,
    payments: record.payments.map((payment) =>
      Object.freeze({
        id: payment.id,
        paymentType: payment.paymentType,
        amount: payment.amount,
        method: payment.method,
        paidAt: payment.paidAt.toISOString(),
        notes: payment.notes,
      }),
    ),
  });
}

export class AgentToolsService {
  private readonly repository: AgentToolsRepository;
  private readonly auditLogger: SecurityAuditLogger;

  public constructor(dependencies: AgentToolsServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaAgentToolsRepository();
    this.auditLogger = dependencies.securityAuditLogger ?? defaultSecurityAuditLogger;
  }

  public logRbacDenial(event: SecurityAuditEvent): void {
    this.auditLogger(event);
  }

  public async lookupOrders(
    actor: AgentActorContext,
    query: AgentOrdersQueryInput,
  ): Promise<readonly AgentOrderDto[]> {
    validateDateRange(query.startDate, query.endDate);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_ORDERS_LIMIT;
    const rows = await this.repository.findOrders({
      q: query.q?.trim(),
      startDate: query.startDate !== undefined ? parseStartOfUtcDay(query.startDate) : undefined,
      endDate: query.endDate !== undefined ? parseEndOfUtcDay(query.endDate) : undefined,
      status: query.status,
      limit,
    });
    const includeFinancials = actor.role === 'ADMIN';
    return rows.map((row) => toOrderDto(row, includeFinancials));
  }

  public async lookupSchedule(
    query: AgentScheduleQueryInput,
  ): Promise<readonly AgentScheduleItemDto[]> {
    validateDateRange(query.startDate, query.endDate);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_SCHEDULE_LIMIT;
    const rows = await this.repository.findSchedule({
      startDate: query.startDate !== undefined ? parseStartOfUtcDay(query.startDate) : undefined,
      endDate: query.endDate !== undefined ? parseEndOfUtcDay(query.endDate) : undefined,
      status: query.status,
      limit,
    });
    return rows.map(toScheduleDto);
  }

  public async lookupInvoices(
    actor: AgentActorContext,
    query: AgentInvoicesQueryInput,
    auditContext: Readonly<{ requestId: string; instance: string }>,
  ): Promise<readonly AgentInvoiceDto[]> {
    if (actor.role !== 'ADMIN') {
      this.auditLogger({
        event: 'agent_tool_rbac_denied',
        tool: 'invoices',
        actorRole: actor.role,
        actorId: actor.actorId,
        requestId: auditContext.requestId,
        instance: auditContext.instance,
        reason: 'Non-ADMIN role attempted to query financial invoice agent tool.',
      });
      throw createForbiddenError(
        'Only ADMIN users are authorized to access invoice and payment details.',
      );
    }

    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_INVOICES_LIMIT;
    const rows = await this.repository.findInvoices({
      q: query.q?.trim(),
      paymentStatus: query.paymentStatus,
      limit,
    });
    return rows.map(toInvoiceDto);
  }
}
