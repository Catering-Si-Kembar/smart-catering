import { createForbiddenError, createValidationError } from '../../lib/errors.js';
import { AnalyticsService, buildInsightRequest, type AnalyticsFilter } from '../analytics/index.js';
import {
  ComplaintsService,
  type ComplaintEscalationResultDto,
  type ComplaintTicketDto,
  type CreateComplaintBodyInput,
  type ListComplaintsQueryInput,
} from '../complaints/index.js';
import {
  calculateIngredientsForMenuItems,
  type CalculableMenuRecord,
} from '../menus/calculator.js';
import { PrismaAgentToolsRepository } from './repository.js';
import {
  DEFAULT_AGENT_INGREDIENTS_LIMIT,
  DEFAULT_AGENT_INVOICES_LIMIT,
  DEFAULT_AGENT_MENUS_LIMIT,
  DEFAULT_AGENT_ORDERS_LIMIT,
  DEFAULT_AGENT_SCHEDULE_LIMIT,
  DEFAULT_ORDER_ESTIMATE_DP_PERCENTAGE,
  parseEndOfUtcDay,
  parseStartOfUtcDay,
  type AgentIngredientsQueryInput,
  type AgentInvoicesQueryInput,
  type AgentKpiQueryInput,
  type AgentMenusQueryInput,
  type AgentOrderEstimateBodyInput,
  type AgentOrdersQueryInput,
  type AgentScheduleQueryInput,
} from './schemas.js';
import type {
  AgentActorAudience,
  AgentActorContext,
  AgentBusinessKpiDto,
  AgentIngredientCalculationDto,
  AgentInvoiceDto,
  AgentMenuCatalogItemDto,
  AgentOrderDto,
  AgentOrderEstimateDto,
  AgentOrderEstimateItemDto,
  AgentOrderEstimateUnmatchedDto,
  AgentScheduleItemDto,
  AgentToolsRepository,
  InvoiceToolRecord,
  OrderToolRecord,
} from './types.js';

export type AgentToolAuditName =
  | 'orders'
  | 'schedule'
  | 'invoices'
  | 'ingredients'
  | 'menus'
  | 'order-estimate'
  | 'complaints'
  | 'kpi';

export type SecurityAuditEvent = Readonly<{
  event: 'agent_tool_rbac_denied';
  tool: AgentToolAuditName;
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
  analyticsService?: Pick<AnalyticsService, 'getOverview'> | undefined;
  complaintsService?: ComplaintsService | undefined;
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

export function buildIndonesianPhoneVariants(rawPhone: string): readonly string[] {
  const trimmed = rawPhone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) {
    return Object.freeze([]);
  }
  const variants = new Set<string>([trimmed, digits]);
  if (digits.startsWith('62') && digits.length >= 9) {
    variants.add(`0${digits.slice(2)}`);
    variants.add(`+${digits}`);
  } else if (digits.startsWith('0') && digits.length >= 8) {
    variants.add(`62${digits.slice(1)}`);
    variants.add(`+62${digits.slice(1)}`);
  }
  return Object.freeze([...variants]);
}

function resolveActorAudience(actor: AgentActorContext): AgentActorAudience {
  if (actor.audience !== undefined) {
    return actor.audience;
  }
  return actor.role === 'ADMIN' || actor.role === 'STAFF' ? 'INTERNAL' : 'EXTERNAL';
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
  private readonly analyticsService: Pick<AnalyticsService, 'getOverview'>;
  private readonly complaintsService: ComplaintsService;
  private readonly auditLogger: SecurityAuditLogger;
  private readonly now: () => Date;

  public constructor(dependencies: AgentToolsServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaAgentToolsRepository();
    this.analyticsService = dependencies.analyticsService ?? new AnalyticsService();
    this.complaintsService = dependencies.complaintsService ?? new ComplaintsService();
    this.auditLogger = dependencies.securityAuditLogger ?? defaultSecurityAuditLogger;
    this.now = dependencies.now ?? (() => new Date());
  }

  public logRbacDenial(event: SecurityAuditEvent): void {
    this.auditLogger(event);
  }

  public async lookupOrders(
    actor: AgentActorContext,
    query: AgentOrdersQueryInput,
    auditContext?: Readonly<{ requestId: string; instance: string }>,
  ): Promise<readonly AgentOrderDto[]> {
    validateDateRange(query.startDate, query.endDate);
    const audience = resolveActorAudience(actor);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_ORDERS_LIMIT;

    if (audience === 'EXTERNAL') {
      const customerId = actor.customerId?.trim() || undefined;
      const phoneVariants = actor.verifiedPhone
        ? buildIndonesianPhoneVariants(actor.verifiedPhone)
        : [];
      if (actor.role !== 'CUSTOMER' || (!customerId && phoneVariants.length === 0)) {
        this.auditLogger({
          event: 'agent_tool_rbac_denied',
          tool: 'orders',
          actorRole: actor.role,
          actorId: actor.actorId,
          requestId: auditContext?.requestId ?? 'unknown',
          instance: auditContext?.instance ?? '/api/v1/internal/agent-tools/orders',
          reason:
            'External caller attempted order lookup without verified CUSTOMER ownership identity.',
        });
        throw createForbiddenError(
          'Verified customer identity (X-Customer-Id or X-Verified-Phone) is required to access orders.',
        );
      }

      const rows = await this.repository.findOrders({
        q: query.q?.trim(),
        startDate: query.startDate !== undefined ? parseStartOfUtcDay(query.startDate) : undefined,
        endDate: query.endDate !== undefined ? parseEndOfUtcDay(query.endDate) : undefined,
        status: query.status,
        customerId,
        verifiedPhoneVariants: phoneVariants.length > 0 ? phoneVariants : undefined,
        limit,
      });
      return rows.map((row) => toOrderDto(row, true));
    }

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
    const audience = resolveActorAudience(actor);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_INVOICES_LIMIT;

    if (audience === 'EXTERNAL') {
      const customerId = actor.customerId?.trim() || undefined;
      const phoneVariants = actor.verifiedPhone
        ? buildIndonesianPhoneVariants(actor.verifiedPhone)
        : [];
      if (actor.role !== 'CUSTOMER' || (!customerId && phoneVariants.length === 0)) {
        this.auditLogger({
          event: 'agent_tool_rbac_denied',
          tool: 'invoices',
          actorRole: actor.role,
          actorId: actor.actorId,
          requestId: auditContext.requestId,
          instance: auditContext.instance,
          reason:
            'External caller attempted invoice lookup without verified CUSTOMER ownership identity.',
        });
        throw createForbiddenError(
          'Verified customer identity (X-Customer-Id or X-Verified-Phone) is required to access invoices.',
        );
      }

      const rows = await this.repository.findInvoices({
        q: query.q?.trim(),
        paymentStatus: query.paymentStatus,
        customerId,
        verifiedPhoneVariants: phoneVariants.length > 0 ? phoneVariants : undefined,
        limit,
      });
      return rows.map(toInvoiceDto);
    }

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

    const rows = await this.repository.findInvoices({
      q: query.q?.trim(),
      paymentStatus: query.paymentStatus,
      limit,
    });
    return rows.map(toInvoiceDto);
  }

  public async lookupMenus(
    actor: AgentActorContext,
    query: AgentMenusQueryInput,
  ): Promise<readonly AgentMenuCatalogItemDto[]> {
    if (!this.repository.findMenuCatalog) {
      return [];
    }
    const audience = resolveActorAudience(actor);
    const limit = query.limit !== undefined ? Number(query.limit) : DEFAULT_AGENT_MENUS_LIMIT;
    const isActive =
      audience === 'EXTERNAL'
        ? true
        : query.isActive !== undefined
          ? query.isActive === 'true'
          : true;

    return this.repository.findMenuCatalog({
      q: query.q?.trim(),
      category: query.category?.trim(),
      isActive,
      limit,
    });
  }

  public async calculateOrderEstimate(
    actor: AgentActorContext,
    body: AgentOrderEstimateBodyInput,
  ): Promise<AgentOrderEstimateDto> {
    const audience = resolveActorAudience(actor);
    if (
      audience === 'EXTERNAL' &&
      body.minDpPercentage !== undefined &&
      body.minDpPercentage < DEFAULT_ORDER_ESTIMATE_DP_PERCENTAGE
    ) {
      throw createValidationError(
        [{ path: 'minDpPercentage', code: 'invalid_value', message: 'Invalid value' }],
        `Minimum DP percentage for external order estimates must be at least ${DEFAULT_ORDER_ESTIMATE_DP_PERCENTAGE}%.`,
      );
    }
    const minDpPercentage = body.minDpPercentage ?? DEFAULT_ORDER_ESTIMATE_DP_PERCENTAGE;
    const matchedItems: AgentOrderEstimateItemDto[] = [];
    const unmatchedItems: AgentOrderEstimateUnmatchedDto[] = [];

    for (const item of body.items) {
      const menu = this.repository.findActiveMenuByIdOrQuery
        ? await this.repository.findActiveMenuByIdOrQuery({
            menuId: item.menuId,
            menuQuery: item.menuQuery,
          })
        : null;

      if (!menu) {
        unmatchedItems.push(
          Object.freeze({
            menuId: item.menuId ?? null,
            menuQuery: item.menuQuery ?? null,
            portions: item.portions,
            reason: 'Active menu matching criteria was not found.',
          }),
        );
        continue;
      }

      const subtotal = menu.price * item.portions;
      matchedItems.push(
        Object.freeze({
          menuId: menu.id,
          menuName: menu.name,
          category: menu.category,
          unitPrice: menu.price,
          portions: item.portions,
          subtotal,
          isSynthetic: menu.isSynthetic,
        }),
      );
    }

    const totalPortions = matchedItems.reduce((sum, item) => sum + item.portions, 0);
    const totalAmount = matchedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const minDpAmount = Math.ceil((totalAmount * minDpPercentage) / 100);
    const remainingAmount = Math.max(0, totalAmount - minDpAmount);

    return Object.freeze({
      isReadOnlyEstimate: true,
      currency: 'IDR',
      items: Object.freeze(matchedItems),
      unmatchedItems: Object.freeze(unmatchedItems),
      totalPortions,
      totalAmount,
      minDpPercentage,
      minDpAmount,
      remainingAmount,
    });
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

  public async lookupBusinessKpi(
    actor: AgentActorContext,
    query: AgentKpiQueryInput,
    auditContext: Readonly<{ requestId: string; instance: string }>,
  ): Promise<AgentBusinessKpiDto> {
    const audience = resolveActorAudience(actor);
    if (audience !== 'INTERNAL' || actor.role !== 'ADMIN') {
      this.auditLogger({
        event: 'agent_tool_rbac_denied',
        tool: 'kpi',
        actorRole: actor.role,
        actorId: actor.actorId,
        requestId: auditContext.requestId,
        instance: auditContext.instance,
        reason: `Role ${actor.role} (${audience}) attempted to query ADMIN-only business KPI tool.`,
      });
      throw createForbiddenError(
        'Only ADMIN users are authorized to access business KPI and sales summaries.',
      );
    }

    validateDateRange(query.dateFrom, query.dateTo);
    const filter: AnalyticsFilter = {
      dateFrom: query.dateFrom !== undefined ? parseStartOfUtcDay(query.dateFrom) : undefined,
      dateTo: query.dateTo !== undefined ? parseEndOfUtcDay(query.dateTo) : undefined,
      includeSynthetic: query.includeSynthetic === 'true',
    };
    const overview = await this.analyticsService.getOverview(filter);
    const insightRequest = buildInsightRequest(overview);
    return Object.freeze({
      overview,
      insightRequest,
    });
  }

  public async createComplaintTicket(
    actor: AgentActorContext,
    body: CreateComplaintBodyInput,
  ): Promise<ComplaintEscalationResultDto> {
    return this.complaintsService.createComplaintTicket(actor, body);
  }

  public async listComplaintTickets(
    actor: AgentActorContext,
    query: ListComplaintsQueryInput,
  ): Promise<readonly ComplaintTicketDto[]> {
    return this.complaintsService.listComplaintTickets(actor, query);
  }
}
