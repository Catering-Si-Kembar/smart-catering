import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  createConflictError,
  createForbiddenError,
  createNotFoundError,
  createValidationError,
} from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import type { UserRole } from '../auth/types.js';
import {
  calculateMinDpAmount,
  resolveOrdersConfig,
  type OrdersConfig,
  type OrdersConfigOverrides,
} from './config.js';
import { calculateOrderIngredients, type CalculatedOrderIngredients } from './ingredients.js';
import { PrismaOrdersRepository } from './repository.js';
import { EVENT_TIME_PATTERN, isValidIsoDateTimeString, parseQueryDateBoundary } from './schemas.js';
import type {
  CreateOrderInput,
  ListOrdersFilters,
  MenuWithRecipeRecord,
  OrderAdminDetailDto,
  OrderAdminSummaryDto,
  OrderDetailDto,
  OrderInvoiceAdminDto,
  OrderInvoiceRecord,
  OrderInvoiceStaffDto,
  OrderItemAdminDto,
  OrderItemInput,
  OrderItemRecord,
  OrderItemStaffDto,
  OrderRecord,
  OrderScheduleAdminItemDto,
  OrderScheduleFilters,
  OrderScheduleItemDto,
  OrderScheduleStaffItemDto,
  OrderStaffDetailDto,
  OrderStaffSummaryDto,
  OrderStatus,
  OrderSummaryDto,
  OrdersRepository,
  ResolvedOrderItemRecordInput,
  UpdateOrderInput,
  UpdateOrderRecordInput,
  UpdateOrderStatusInput,
} from './types.js';

export type OrdersActor = Readonly<{
  id: string;
  username: string;
  role: UserRole;
}>;

export const MAX_PG_INT4 = 2_147_483_647;

const FINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set(['DELIVERED', 'CANCELLED']);

const ALLOWED_STATUS_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> =
  Object.freeze({
    DRAFT: Object.freeze(['CONFIRMED', 'CANCELLED'] as const),
    CONFIRMED: Object.freeze(['IN_PREPARATION', 'CANCELLED'] as const),
    IN_PREPARATION: Object.freeze(['READY', 'CANCELLED'] as const),
    READY: Object.freeze(['DELIVERED', 'CANCELLED'] as const),
    DELIVERED: Object.freeze([] as const),
    CANCELLED: Object.freeze([] as const),
  });

export function deriveWibEventTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const rawHour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  return `${hour}:${minute}`;
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sumPortions(items: readonly OrderItemRecord[]): number {
  let total = 0;
  for (const item of items) {
    total += item.portion;
  }
  return total;
}

function toInvoiceAdminDto(invoice: OrderInvoiceRecord): OrderInvoiceAdminDto {
  const remainingBalance = Math.max(0, invoice.totalAmount - invoice.paidAmount);
  return Object.freeze({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    totalAmount: invoice.totalAmount,
    minDpPercentage: Number(invoice.minDpPercentage),
    minDpAmount: invoice.minDpAmount,
    paidAmount: invoice.paidAmount,
    remainingBalance,
    paymentStatus: invoice.paymentStatus,
    issuedAt: invoice.issuedAt.toISOString(),
    dueDate: invoice.dueDate ? invoice.dueDate.toISOString() : null,
  });
}

function toInvoiceStaffDto(invoice: OrderInvoiceRecord): OrderInvoiceStaffDto {
  return Object.freeze({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    paymentStatus: invoice.paymentStatus,
  });
}

function toOrderItemAdminDto(item: OrderItemRecord): OrderItemAdminDto {
  return Object.freeze({
    id: item.id,
    menuId: item.menuId,
    menuName: item.menuName,
    unitPrice: item.unitPrice,
    portion: item.portion,
    subtotal: item.subtotal,
    notes: item.notes,
  });
}

function toOrderItemStaffDto(item: OrderItemRecord): OrderItemStaffDto {
  return Object.freeze({
    id: item.id,
    menuId: item.menuId,
    menuName: item.menuName,
    portion: item.portion,
    notes: item.notes,
  });
}

export function toOrderSummaryDto(order: OrderRecord, role: UserRole): OrderSummaryDto {
  const totalPortions = sumPortions(order.items);
  const itemCount = order.items.length;

  if (role === 'ADMIN') {
    const adminDto: OrderAdminSummaryDto = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customerId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      eventDate: order.eventDate.toISOString(),
      eventTime: order.eventTime,
      deliveryAddress: order.deliveryAddress,
      notes: order.notes,
      status: order.status,
      totalAmount: order.totalAmount,
      totalPortions,
      itemCount,
      invoice: order.invoice ? toInvoiceAdminDto(order.invoice) : null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    };
    return Object.freeze(adminDto);
  }

  const staffDto: OrderStaffSummaryDto = {
    id: order.id,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    eventDate: order.eventDate.toISOString(),
    eventTime: order.eventTime,
    deliveryAddress: order.deliveryAddress,
    notes: order.notes,
    status: order.status,
    totalPortions,
    itemCount,
    invoice: order.invoice ? toInvoiceStaffDto(order.invoice) : null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
  return Object.freeze(staffDto);
}

export function toOrderDetailDto(
  order: OrderRecord,
  calculated: CalculatedOrderIngredients,
  role: UserRole,
): OrderDetailDto {
  const totalPortions = sumPortions(order.items);

  if (role === 'ADMIN') {
    const adminDto: OrderAdminDetailDto = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customerId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      eventDate: order.eventDate.toISOString(),
      eventTime: order.eventTime,
      deliveryAddress: order.deliveryAddress,
      notes: order.notes,
      status: order.status,
      totalAmount: order.totalAmount,
      totalPortions,
      items: Object.freeze(order.items.map(toOrderItemAdminDto)),
      invoice: order.invoice ? toInvoiceAdminDto(order.invoice) : null,
      ingredients: calculated.ingredients,
      recipeWarnings: calculated.recipeWarnings,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    };
    return Object.freeze(adminDto);
  }

  const staffDto: OrderStaffDetailDto = {
    id: order.id,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    eventDate: order.eventDate.toISOString(),
    eventTime: order.eventTime,
    deliveryAddress: order.deliveryAddress,
    notes: order.notes,
    status: order.status,
    totalPortions,
    items: Object.freeze(order.items.map(toOrderItemStaffDto)),
    invoice: order.invoice ? toInvoiceStaffDto(order.invoice) : null,
    ingredients: calculated.ingredients,
    recipeWarnings: calculated.recipeWarnings,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
  return Object.freeze(staffDto);
}

export function toOrderScheduleItemDto(
  order: OrderRecord,
  calculated: CalculatedOrderIngredients,
  role: UserRole,
): OrderScheduleItemDto {
  const totalPortions = sumPortions(order.items);

  if (role === 'ADMIN') {
    const adminDto: OrderScheduleAdminItemDto = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      eventDate: order.eventDate.toISOString(),
      eventTime: order.eventTime,
      deliveryAddress: order.deliveryAddress,
      notes: order.notes,
      status: order.status,
      totalAmount: order.totalAmount,
      totalPortions,
      items: Object.freeze(order.items.map(toOrderItemAdminDto)),
      invoice: order.invoice ? toInvoiceAdminDto(order.invoice) : null,
      ingredients: calculated.ingredients,
      recipeWarnings: calculated.recipeWarnings,
    };
    return Object.freeze(adminDto);
  }

  const staffDto: OrderScheduleStaffItemDto = {
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    eventDate: order.eventDate.toISOString(),
    eventTime: order.eventTime,
    deliveryAddress: order.deliveryAddress,
    notes: order.notes,
    status: order.status,
    totalPortions,
    items: Object.freeze(order.items.map(toOrderItemStaffDto)),
    invoice: order.invoice ? toInvoiceStaffDto(order.invoice) : null,
    ingredients: calculated.ingredients,
    recipeWarnings: calculated.recipeWarnings,
  };
  return Object.freeze(staffDto);
}

export interface OrdersServiceDependencies {
  repository?: OrdersRepository | undefined;
  envOverride?: RuntimeEnvironment | undefined;
  config?: OrdersConfigOverrides | undefined;
  now?: (() => Date) | undefined;
}

export class OrdersService {
  private readonly repository: OrdersRepository;
  private readonly config: OrdersConfig;
  private readonly now: () => Date;

  public constructor(dependencies: OrdersServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaOrdersRepository();
    this.config = resolveOrdersConfig(dependencies.envOverride, dependencies.config);
    this.now = dependencies.now ?? (() => new Date());
  }

  private parseAndValidateFutureEventDate(rawEventDate: string): Date {
    if (!isValidIsoDateTimeString(rawEventDate)) {
      throw createValidationError(
        [{ path: 'eventDate', code: 'invalid_value', message: 'Invalid value' }],
        'Event date must be a valid ISO-8601 date-time string.',
      );
    }

    const parsed = new Date(rawEventDate);
    if (parsed.getTime() < this.now().getTime()) {
      throw createValidationError(
        [{ path: 'eventDate', code: 'invalid_value', message: 'Invalid value' }],
        'Event date must not be in the past.',
      );
    }

    return parsed;
  }

  private resolveEventTime(eventTime: string | undefined, eventDate: Date): string {
    if (eventTime === undefined) {
      return deriveWibEventTime(eventDate);
    }
    if (!EVENT_TIME_PATTERN.test(eventTime)) {
      throw createValidationError(
        [{ path: 'eventTime', code: 'invalid_value', message: 'Invalid value' }],
        'Event time must use 24-hour HH:mm format.',
      );
    }
    return eventTime;
  }

  private parseDateRange(
    rawDateFrom: string | undefined,
    rawDateTo: string | undefined,
  ): Readonly<{ dateFrom?: Date | undefined; dateTo?: Date | undefined }> {
    let dateFrom: Date | undefined;
    let dateTo: Date | undefined;

    if (rawDateFrom !== undefined) {
      const parsed = parseQueryDateBoundary(rawDateFrom, 'start');
      if (parsed === null) {
        throw createValidationError(
          [{ path: 'dateFrom', code: 'invalid_value', message: 'Invalid value' }],
          'Invalid dateFrom filter.',
        );
      }
      dateFrom = parsed;
    }

    if (rawDateTo !== undefined) {
      const parsed = parseQueryDateBoundary(rawDateTo, 'end');
      if (parsed === null) {
        throw createValidationError(
          [{ path: 'dateTo', code: 'invalid_value', message: 'Invalid value' }],
          'Invalid dateTo filter.',
        );
      }
      dateTo = parsed;
    }

    if (dateFrom !== undefined && dateTo !== undefined && dateFrom.getTime() > dateTo.getTime()) {
      throw createValidationError(
        [{ path: 'dateFrom', code: 'invalid_value', message: 'Invalid value' }],
        'dateFrom must not be after dateTo.',
      );
    }

    return Object.freeze({ dateFrom, dateTo });
  }

  private async resolveAuthoritativeItems(
    items: readonly OrderItemInput[],
    actorRole: OrdersActor['role'],
  ): Promise<
    Readonly<{
      resolvedItems: readonly ResolvedOrderItemRecordInput[];
      totalAmount: number;
      menuMap: ReadonlyMap<string, MenuWithRecipeRecord>;
    }>
  > {
    if (items.length === 0) {
      throw createValidationError(
        [{ path: 'items', code: 'invalid_value', message: 'Invalid value' }],
        'At least one menu item is required.',
      );
    }

    const uniqueMenuIds = Array.from(
      new Set(items.flatMap((item) => (item.menuId == null ? [] : [item.menuId]))),
    );
    const menus = await this.repository.findMenusWithRecipesByIds(uniqueMenuIds);
    const menuMap = new Map<string, MenuWithRecipeRecord>();
    for (const menu of menus) {
      menuMap.set(menu.id, menu);
    }

    const resolvedItems: ResolvedOrderItemRecordInput[] = [];
    let totalAmount = 0;

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      let menuId: string | null;
      let menuName: string;
      let unitPrice: number;

      if (item.menuId == null) {
        if (actorRole !== 'ADMIN') {
          throw createForbiddenError('Only ADMIN can add manual menu items with custom price.');
        }
        menuId = null;
        menuName = item.menuName.trim();
        unitPrice = item.unitPrice;
        if (!Number.isSafeInteger(unitPrice) || unitPrice < 0) {
          throw createValidationError(
            [{ path: `items.${index}.unitPrice`, code: 'invalid_value', message: 'Invalid value' }],
            'Manual menu unit price must be a non-negative integer.',
          );
        }
      } else {
        const menu = menuMap.get(item.menuId);
        if (!menu) {
          throw createNotFoundError(`Menu with id "${item.menuId}" was not found.`);
        }
        if (!menu.isActive) {
          throw createValidationError(
            [{ path: `items.${index}.menuId`, code: 'invalid_value', message: 'Invalid value' }],
            `Menu "${menu.name}" is inactive and cannot be ordered.`,
          );
        }
        menuId = menu.id;
        menuName = menu.name;
        unitPrice = menu.price;
      }

      const subtotal = unitPrice * item.portion;
      if (!Number.isSafeInteger(subtotal) || subtotal < 0 || subtotal > MAX_PG_INT4) {
        throw createValidationError(
          [{ path: 'items', code: 'invalid_value', message: 'Invalid value' }],
          'Order item subtotal exceeds maximum supported rupiah amount.',
        );
      }

      totalAmount += subtotal;
      if (!Number.isSafeInteger(totalAmount) || totalAmount > MAX_PG_INT4) {
        throw createValidationError(
          [{ path: 'items', code: 'invalid_value', message: 'Invalid value' }],
          'Order total amount exceeds maximum supported rupiah amount.',
        );
      }

      resolvedItems.push(
        Object.freeze({
          menuId,
          menuName,
          unitPrice,
          portion: item.portion,
          subtotal,
          notes: normalizeOptionalText(item.notes),
        }),
      );
    }

    return Object.freeze({
      resolvedItems: Object.freeze(resolvedItems),
      totalAmount,
      menuMap,
    });
  }

  private async loadMenuMapForOrders(
    orders: readonly OrderRecord[],
  ): Promise<ReadonlyMap<string, MenuWithRecipeRecord>> {
    const menuIds = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        if (item.menuId !== null) {
          menuIds.add(item.menuId);
        }
      }
    }

    const menus = await this.repository.findMenusWithRecipesByIds(Array.from(menuIds));
    const menuMap = new Map<string, MenuWithRecipeRecord>();
    for (const menu of menus) {
      menuMap.set(menu.id, menu);
    }
    return menuMap;
  }

  public async createOrder(input: CreateOrderInput, actor: OrdersActor): Promise<OrderDetailDto> {
    const eventDate = this.parseAndValidateFutureEventDate(input.eventDate);
    const eventTime = this.resolveEventTime(input.eventTime, eventDate);

    const customerId = input.customerId ?? null;
    if (customerId !== null) {
      const exists = await this.repository.customerExists(customerId);
      if (!exists) {
        throw createNotFoundError('Customer was not found.');
      }
    }

    const { resolvedItems, totalAmount, menuMap } = await this.resolveAuthoritativeItems(
      input.items,
      actor.role,
    );
    const minDpAmount = calculateMinDpAmount(totalAmount, this.config.minDpPercentage);
    const issuedAt = this.now();

    const created = await this.repository.createOrderWithInvoice({
      customerId,
      customerName: input.customerName.trim(),
      customerPhone: normalizeOptionalText(input.customerPhone),
      eventDate,
      eventTime,
      deliveryAddress: input.deliveryAddress.trim(),
      notes: normalizeOptionalText(input.notes),
      totalAmount,
      items: resolvedItems,
      invoice: Object.freeze({
        totalAmount,
        minDpPercentage: this.config.minDpPercentage,
        minDpAmount,
        issuedAt,
        dueDate: eventDate,
      }),
    });

    const calculated = calculateOrderIngredients(created.items, menuMap);
    return toOrderDetailDto(created, calculated, actor.role);
  }

  public async getOrderById(id: string, actor: OrdersActor): Promise<OrderDetailDto> {
    const order = await this.repository.findOrderById(id);
    if (!order) {
      throw createNotFoundError('Order was not found.');
    }

    const menuMap = await this.loadMenuMapForOrders([order]);
    const calculated = calculateOrderIngredients(order.items, menuMap);
    return toOrderDetailDto(order, calculated, actor.role);
  }

  public async listOrders(
    pagination: PaginationQuery,
    filters: ListOrdersFilters,
    actor: OrdersActor,
  ): Promise<
    Readonly<{
      items: readonly OrderSummaryDto[];
      pagination: Readonly<{ page: number; limit: number; total: number }>;
    }>
  > {
    const { dateFrom, dateTo } = this.parseDateRange(filters.dateFrom, filters.dateTo);

    const result = await this.repository.listOrders({
      offset: pagination.offset,
      limit: pagination.limit,
      status: filters.status,
      dateFrom,
      dateTo,
      search: filters.search,
      sortBy: filters.sortBy ?? 'createdAt',
      sortOrder: filters.sortOrder ?? 'desc',
    });

    return Object.freeze({
      items: Object.freeze(result.items.map((order) => toOrderSummaryDto(order, actor.role))),
      pagination: Object.freeze({
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
      }),
    });
  }

  public async getOrderSchedule(
    pagination: PaginationQuery,
    filters: OrderScheduleFilters,
    actor: OrdersActor,
  ): Promise<
    Readonly<{
      items: readonly OrderScheduleItemDto[];
      pagination: Readonly<{ page: number; limit: number; total: number }>;
    }>
  > {
    const { dateFrom, dateTo } = this.parseDateRange(filters.dateFrom, filters.dateTo);
    const excludeStatuses: readonly OrderStatus[] | undefined =
      filters.status === undefined && filters.includeCancelled !== true
        ? Object.freeze(['CANCELLED', 'DELIVERED'])
        : undefined;

    const result = await this.repository.listOrders({
      offset: pagination.offset,
      limit: pagination.limit,
      status: filters.status,
      excludeStatuses,
      dateFrom,
      dateTo,
      search: filters.search,
      sortBy: 'eventDate',
      sortOrder: 'asc',
    });

    const menuMap = await this.loadMenuMapForOrders(result.items);
    const projected = result.items.map((order) => {
      const calculated = calculateOrderIngredients(order.items, menuMap);
      return toOrderScheduleItemDto(order, calculated, actor.role);
    });

    return Object.freeze({
      items: Object.freeze(projected),
      pagination: Object.freeze({
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
      }),
    });
  }

  public async updateOrder(
    id: string,
    input: UpdateOrderInput,
    actor: OrdersActor,
  ): Promise<OrderDetailDto> {
    const existing = await this.repository.findOrderById(id);
    if (!existing) {
      throw createNotFoundError('Order was not found.');
    }

    if (existing.status !== 'DRAFT') {
      throw createConflictError(
        `Only DRAFT orders can be edited. Current order status is ${existing.status}.`,
      );
    }

    if (existing.invoice !== null && existing.invoice.paidAmount > 0) {
      throw createConflictError('Orders with recorded payments cannot be edited.');
    }

    if (input.customerId !== undefined && input.customerId !== null) {
      const exists = await this.repository.customerExists(input.customerId);
      if (!exists) {
        throw createNotFoundError('Customer was not found.');
      }
    }

    let nextEventDate: Date | undefined;
    let nextEventTime: string | undefined;

    if (input.eventDate !== undefined) {
      nextEventDate = this.parseAndValidateFutureEventDate(input.eventDate);
      nextEventTime = this.resolveEventTime(input.eventTime, nextEventDate);
    } else if (input.eventTime !== undefined) {
      nextEventTime = this.resolveEventTime(input.eventTime, existing.eventDate);
    }

    let resolvedMenuMap: ReadonlyMap<string, MenuWithRecipeRecord> | undefined;
    let updatePayload: UpdateOrderRecordInput = {
      ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
      ...(input.customerName !== undefined ? { customerName: input.customerName.trim() } : {}),
      ...(input.customerPhone !== undefined
        ? { customerPhone: normalizeOptionalText(input.customerPhone) }
        : {}),
      ...(nextEventDate !== undefined ? { eventDate: nextEventDate } : {}),
      ...(nextEventTime !== undefined ? { eventTime: nextEventTime } : {}),
      ...(input.deliveryAddress !== undefined
        ? { deliveryAddress: input.deliveryAddress.trim() }
        : {}),
      ...(input.notes !== undefined ? { notes: normalizeOptionalText(input.notes) } : {}),
    };

    if (input.items !== undefined) {
      const { resolvedItems, totalAmount, menuMap } = await this.resolveAuthoritativeItems(
        input.items,
        actor.role,
      );
      resolvedMenuMap = menuMap;

      const minDpPercentage = existing.invoice
        ? Number(existing.invoice.minDpPercentage)
        : this.config.minDpPercentage;
      const minDpAmount = calculateMinDpAmount(totalAmount, minDpPercentage);

      updatePayload = {
        ...updatePayload,
        totalAmount,
        items: resolvedItems,
        invoiceSync: Object.freeze({
          totalAmount,
          minDpPercentage,
          minDpAmount,
          ...(nextEventDate !== undefined ? { dueDate: nextEventDate } : {}),
        }),
      };
    } else if (nextEventDate !== undefined) {
      updatePayload = {
        ...updatePayload,
        invoiceSync: Object.freeze({
          dueDate: nextEventDate,
        }),
      };
    }

    const updated = await this.repository.updateDraftOrder(id, updatePayload);
    const menuMap = resolvedMenuMap ?? (await this.loadMenuMapForOrders([updated]));
    const calculated = calculateOrderIngredients(updated.items, menuMap);
    return toOrderDetailDto(updated, calculated, actor.role);
  }

  public async updateOrderStatus(
    id: string,
    input: UpdateOrderStatusInput,
    actor: OrdersActor,
  ): Promise<OrderDetailDto> {
    const existing = await this.repository.findOrderById(id);
    if (!existing) {
      throw createNotFoundError('Order was not found.');
    }

    if (FINAL_ORDER_STATUSES.has(existing.status)) {
      throw createConflictError(
        `Order with final status ${existing.status} is locked and cannot be modified.`,
      );
    }

    if (existing.status === input.status) {
      throw createConflictError(`Order is already in status ${existing.status}.`);
    }

    const allowedNext = ALLOWED_STATUS_TRANSITIONS[existing.status];
    if (!allowedNext.includes(input.status)) {
      throw createConflictError(
        `Invalid status transition from ${existing.status} to ${input.status}.`,
      );
    }

    let updatedNotes: string | null | undefined;

    if (input.status === 'CANCELLED') {
      const paidAmount = existing.invoice?.paidAmount ?? 0;
      if (paidAmount > 0 && actor.role !== 'ADMIN') {
        throw createForbiddenError(
          'Only ADMIN can cancel an order that already has recorded payments.',
        );
      }
      if (input.reason !== undefined && input.reason.trim().length > 0) {
        const cancelNote = `[Pembatalan oleh ${actor.username}]: ${input.reason.trim()}`;
        updatedNotes = existing.notes ? `${existing.notes}\n${cancelNote}` : cancelNote;
      }
    }

    if (existing.status === 'DRAFT' && input.status === 'CONFIRMED') {
      const invoice = existing.invoice;
      const dpSatisfied =
        invoice !== null &&
        (invoice.paymentStatus === 'PAID' ||
          (invoice.paymentStatus === 'PARTIALLY_PAID' && invoice.paidAmount > 0));

      if (!dpSatisfied) {
        if (input.allowWithoutDp === true) {
          if (actor.role !== 'ADMIN') {
            throw createForbiddenError(
              'Only ADMIN can confirm an order without a recorded down payment.',
            );
          }
          if (!this.config.allowAdminConfirmWithoutDp) {
            throw createConflictError(
              'Confirming an order without a down payment is disabled by configuration.',
            );
          }
          const trimmedReason = input.reason?.trim() ?? '';
          if (trimmedReason.length < 3) {
            throw createValidationError(
              [{ path: 'reason', code: 'invalid_value', message: 'Invalid value' }],
              'A reason (at least 3 characters) is required when confirming an order without down payment.',
            );
          }

          const overrideNote = `[Konfirmasi tanpa DP oleh ${actor.username}]: ${trimmedReason}`;
          updatedNotes = existing.notes ? `${existing.notes}\n${overrideNote}` : overrideNote;
        } else {
          throw createConflictError(
            'Order cannot be confirmed until a down payment has been recorded.',
          );
        }
      }
    }

    const updated = await this.repository.updateOrderStatus(
      id,
      existing.status,
      input.status,
      updatedNotes,
    );
    const menuMap = await this.loadMenuMapForOrders([updated]);
    const calculated = calculateOrderIngredients(updated.items, menuMap);
    return toOrderDetailDto(updated, calculated, actor.role);
  }
}
