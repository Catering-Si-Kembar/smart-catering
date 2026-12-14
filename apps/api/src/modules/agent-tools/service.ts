import { createForbiddenError, createValidationError } from '../../lib/errors.js';
import {
  calculateIngredientsForMenuItems,
  type CalculableMenuRecord,
} from '../menus/calculator.js';
import { PrismaAgentToolsRepository } from './repository.js';
import {
  DEFAULT_AGENT_INGREDIENTS_LIMIT,
  DEFAULT_AGENT_INVOICES_LIMIT,
  DEFAULT_AGENT_ORDERS_LIMIT,
  DEFAULT_AGENT_SCHEDULE_LIMIT,
  parseEndOfUtcDay,
  parseStartOfUtcDay,
  type AgentIngredientsQueryInput,
  type AgentInvoicesQueryInput,
  type AgentOrdersQueryInput,
  type AgentScheduleQueryInput,
} from './schemas.js';
import type {
  AgentActorContext,
  AgentIngredientCalculationDto,
  AgentInvoiceDto,
  AgentOrderDto,
  AgentScheduleItemDto,
  AgentToolsRepository,
  InvoiceToolRecord,
  OrderToolRecord,
} from './types.js';

export type SecurityAuditEvent = Readonly<{
  event: 'agent_tool_rbac_denied';
  tool: 'orders' | 'schedule' | 'invoices' | 'ingredients';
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

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DEFAULT_SCHEDULE_WINDOW_DAYS = 7;

export interface AgentToolsServiceDependencies {
  repository?: AgentToolsRepository | undefined;
  securityAuditLogger?: SecurityAuditLogger | undefined;
  now?: (() => Date) | undefined;
}

function toIsoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatWibDateOnly(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function addCalendarDays(ymd: string, days: number): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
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
          isSynthetic: record.isSynthetic,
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
          isSynthetic: record.isSynthetic,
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
    isSynthetic: record.isSynthetic,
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
    isSynthetic: record.order.isSynthetic,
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
  private readonly now: () => Date;

  public constructor(dependencies: AgentToolsServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaAgentToolsRepository();
    this.auditLogger = dependencies.securityAuditLogger ?? defaultSecurityAuditLogger;
    this.now = dependencies.now ?? (() => new Date());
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

    let effectiveStartDate = query.startDate;
    let effectiveEndDate = query.endDate;
    if (effectiveStartDate === undefined && effectiveEndDate === undefined) {
      effectiveStartDate = formatWibDateOnly(this.now());
      effectiveEndDate = addCalendarDays(effectiveStartDate, DEFAULT_SCHEDULE_WINDOW_DAYS);
    }

    const rows = await this.repository.findSchedule({
      startDate:
        effectiveStartDate !== undefined ? parseStartOfUtcDay(effectiveStartDate) : undefined,
      endDate: effectiveEndDate !== undefined ? parseEndOfUtcDay(effectiveEndDate) : undefined,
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

  public async calculateMenuIngredients(
    query: AgentIngredientsQueryInput,
  ): Promise<readonly AgentIngredientCalculationDto[]> {
    if (!this.repository.findMenusWithRecipesByQuery) {
      return [];
    }
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_INGREDIENTS_LIMIT;
    const portions = Number(query.portions);
    const menus = await this.repository.findMenusWithRecipesByQuery({
      menuQuery: query.menuQuery.trim(),
      limit,
    });

    return menus.map((menu) => {
      const menuMap = new Map<string, CalculableMenuRecord>([
        [
          menu.id,
          {
            id: menu.id,
            name: menu.name,
            recipeItems: menu.recipeItems,
          },
        ],
      ]);
      const calculated = calculateIngredientsForMenuItems(
        [{ menuId: menu.id, portion: portions }],
        menuMap,
      );
      return Object.freeze({
        menuId: menu.id,
        menuName: menu.name,
        category: menu.category,
        portions,
        recipeConfirmedByPic: menu.recipeConfirmedByPic,
        isSynthetic: menu.isSynthetic,
        ingredients: calculated.ingredients,
        warnings: calculated.warnings,
        summary: calculated.summary,
      });
    });
  }
}
