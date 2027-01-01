import type { ApiSuccess, PaginationMeta } from '@smart-catering/types';
import type { OrderStatus, PaymentStatus } from '@/lib/formatters';
import { apiClient } from './client';
import type { PaginatedResult } from './menus';

export interface IngredientRequirementDto {
  readonly ingredientId: string;
  readonly name: string;
  readonly baseAmount: number;
  readonly baseUnit: string;
  readonly displayAmount: number;
  readonly displayUnit: string;
}

export interface OrderRecipeWarningDto {
  readonly menuId: string | null;
  readonly menuName: string;
  readonly message: string;
}

export interface OrderItemDto {
  readonly id: string;
  readonly menuId: string | null;
  readonly menuName: string;
  readonly portion: number;
  readonly notes: string | null;
  readonly unitPrice?: number;
  readonly subtotal?: number;
}

export interface OrderInvoiceRefDto {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly paymentStatus: PaymentStatus;
  readonly totalAmount?: number;
  readonly minDpPercentage?: number;
  readonly minDpAmount?: number;
  readonly paidAmount?: number;
  readonly remainingBalance?: number;
  readonly issuedAt?: string;
  readonly dueDate?: string | null;
}

export interface OrderSummaryDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerId: string | null;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatus;
  readonly totalAmount?: number;
  readonly totalPortions: number;
  readonly itemCount: number;
  readonly invoice: OrderInvoiceRefDto | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrderDetailDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerId: string | null;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatus;
  readonly totalAmount?: number;
  readonly totalPortions: number;
  readonly items: readonly OrderItemDto[];
  readonly invoice: OrderInvoiceRefDto | null;
  readonly ingredients: readonly IngredientRequirementDto[];
  readonly recipeWarnings: readonly OrderRecipeWarningDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrderScheduleItemDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatus;
  readonly totalAmount?: number;
  readonly totalPortions: number;
  readonly items: readonly OrderItemDto[];
  readonly invoice: OrderInvoiceRefDto | null;
  readonly ingredients: readonly IngredientRequirementDto[];
  readonly recipeWarnings: readonly OrderRecipeWarningDto[];
}

export interface CatalogOrderItemPayload {
  readonly menuId: string;
  readonly menuName?: undefined;
  readonly unitPrice?: undefined;
  readonly portion: number;
  readonly notes?: string | null;
}

export interface ManualOrderItemPayload {
  readonly menuId?: null | undefined;
  readonly menuName: string;
  readonly unitPrice: number;
  readonly portion: number;
  readonly notes?: string | null;
}

export type OrderItemPayload = CatalogOrderItemPayload | ManualOrderItemPayload;

function serializeOrderItem(item: OrderItemPayload): Record<string, unknown> {
  const base = {
    portion: item.portion,
    ...(item.notes?.trim() ? { notes: item.notes.trim() } : {}),
  };
  if ('menuName' in item && item.menuName !== undefined) {
    return {
      ...base,
      menuId: null,
      menuName: item.menuName.trim(),
      unitPrice: item.unitPrice,
    };
  }
  return {
    ...base,
    menuId: item.menuId,
  };
}

export interface CreateOrderPayload {
  readonly customerId?: string | null;
  readonly customerName: string;
  readonly customerPhone?: string | null;
  readonly eventDate: string;
  readonly eventTime?: string;
  readonly deliveryAddress: string;
  readonly notes?: string | null;
  readonly items: readonly OrderItemPayload[];
}

export interface UpdateOrderPayload {
  readonly customerName?: string;
  readonly customerPhone?: string | null;
  readonly eventDate?: string;
  readonly eventTime?: string;
  readonly deliveryAddress?: string;
  readonly notes?: string | null;
  readonly items?: readonly OrderItemPayload[];
}

export interface UpdateOrderStatusPayload {
  readonly status: OrderStatus;
  readonly allowWithoutDp?: boolean;
  readonly reason?: string;
}

export interface ListOrdersParams {
  readonly page?: number;
  readonly limit?: number;
  readonly status?: OrderStatus;
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly search?: string;
  readonly sortBy?: 'eventDate' | 'createdAt' | 'updatedAt' | 'orderNumber';
  readonly sortOrder?: 'asc' | 'desc';
}

export interface OrderScheduleParams {
  readonly page?: number;
  readonly limit?: number;
  readonly status?: OrderStatus;
  readonly includeCancelled?: boolean;
  readonly dateFrom?: string;
  readonly dateTo?: string;
  readonly search?: string;
}

export async function listOrders(
  params: ListOrdersParams = {},
): Promise<PaginatedResult<OrderSummaryDto>> {
  const query: Record<string, string | number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.status) query.status = params.status;
  if (params.dateFrom) query.dateFrom = params.dateFrom;
  if (params.dateTo) query.dateTo = params.dateTo;
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.sortBy) query.sortBy = params.sortBy;
  if (params.sortOrder) query.sortOrder = params.sortOrder;

  const response = await apiClient.get<ApiSuccess<readonly OrderSummaryDto[]>>('/v1/orders', {
    params: query,
  });

  const items = response.data.data;
  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? Math.max(items.length, 1),
    total: items.length,
    totalPages: 1,
  };

  return { items, pagination };
}

export async function getOrderSchedule(
  params: OrderScheduleParams = {},
): Promise<PaginatedResult<OrderScheduleItemDto>> {
  const query: Record<string, string | number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.status) query.status = params.status;
  if (params.includeCancelled !== undefined) {
    query.includeCancelled = String(params.includeCancelled);
  }
  if (params.dateFrom) query.dateFrom = params.dateFrom;
  if (params.dateTo) query.dateTo = params.dateTo;
  if (params.search?.trim()) query.search = params.search.trim();

  const response = await apiClient.get<ApiSuccess<readonly OrderScheduleItemDto[]>>(
    '/v1/orders/schedule',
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

export async function getOrderById(orderId: string): Promise<OrderDetailDto> {
  const response = await apiClient.get<ApiSuccess<OrderDetailDto>>(
    `/v1/orders/${encodeURIComponent(orderId)}`,
  );
  return response.data.data;
}

export async function createOrder(payload: CreateOrderPayload): Promise<OrderDetailDto> {
  const body: Record<string, unknown> = {
    customerName: payload.customerName.trim(),
    customerPhone: payload.customerPhone?.trim() ? payload.customerPhone.trim() : null,
    eventDate: payload.eventDate,
    deliveryAddress: payload.deliveryAddress.trim(),
    notes: payload.notes?.trim() ? payload.notes.trim() : null,
    items: payload.items.map(serializeOrderItem),
  };

  if (payload.eventTime?.trim()) {
    body.eventTime = payload.eventTime.trim();
  }
  if (payload.customerId) {
    body.customerId = payload.customerId;
  }

  const response = await apiClient.post<ApiSuccess<OrderDetailDto>>('/v1/orders', body);
  return response.data.data;
}

export async function updateOrder(
  orderId: string,
  payload: UpdateOrderPayload,
): Promise<OrderDetailDto> {
  const body: Record<string, unknown> = {};
  if (payload.customerName !== undefined) body.customerName = payload.customerName.trim();
  if (payload.customerPhone !== undefined) {
    body.customerPhone = payload.customerPhone?.trim() ? payload.customerPhone.trim() : null;
  }
  if (payload.eventDate !== undefined) body.eventDate = payload.eventDate;
  if (payload.eventTime !== undefined) body.eventTime = payload.eventTime.trim();
  if (payload.deliveryAddress !== undefined) body.deliveryAddress = payload.deliveryAddress.trim();
  if (payload.notes !== undefined) {
    body.notes = payload.notes?.trim() ? payload.notes.trim() : null;
  }
  if (payload.items !== undefined) {
    body.items = payload.items.map(serializeOrderItem);
  }

  const response = await apiClient.patch<ApiSuccess<OrderDetailDto>>(
    `/v1/orders/${encodeURIComponent(orderId)}`,
    body,
  );
  return response.data.data;
}

export async function updateOrderStatus(
  orderId: string,
  payload: UpdateOrderStatusPayload,
): Promise<OrderDetailDto> {
  const body: Record<string, unknown> = {
    status: payload.status,
  };
  if (payload.allowWithoutDp !== undefined) {
    body.allowWithoutDp = payload.allowWithoutDp;
  }
  if (payload.reason?.trim()) {
    body.reason = payload.reason.trim();
  }

  const response = await apiClient.patch<ApiSuccess<OrderDetailDto>>(
    `/v1/orders/${encodeURIComponent(orderId)}/status`,
    body,
  );
  return response.data.data;
}
