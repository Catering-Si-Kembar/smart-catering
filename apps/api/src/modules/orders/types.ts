export type OrderStatus =
  'DRAFT' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED' | 'CANCELLED';

export const ORDER_STATUSES: readonly OrderStatus[] = Object.freeze([
  'DRAFT',
  'CONFIRMED',
  'IN_PREPARATION',
  'READY',
  'DELIVERED',
  'CANCELLED',
]);

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export const PAYMENT_STATUSES: readonly PaymentStatus[] = Object.freeze([
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
]);

export type OrderSortBy = 'eventDate' | 'createdAt' | 'updatedAt' | 'orderNumber';
export type SortOrder = 'asc' | 'desc';

export type DecimalLike = number | string | Readonly<{ toString(): string }>;

// -----------------------------------------------------------------------------
// Domain Records (Repository / Persistence Layer)
// -----------------------------------------------------------------------------

export type IngredientRecord = Readonly<{
  id: string;
  name: string;
  baseUnit: string;
  shoppingUnit: string | null;
  conversionFactor: number | null;
}>;

export type MenuRecipeItemRecord = Readonly<{
  id: string;
  menuId: string;
  ingredientId: string;
  quantityPerPortion: DecimalLike;
  notes: string | null;
  ingredient: IngredientRecord;
}>;

export type MenuWithRecipeRecord = Readonly<{
  id: string;
  name: string;
  category: string;
  price: number;
  description: string | null;
  isActive: boolean;
  recipeItems: readonly MenuRecipeItemRecord[];
}>;

export type OrderItemRecord = Readonly<{
  id: string;
  orderId: string;
  menuId: string | null;
  menuName: string;
  unitPrice: number;
  portion: number;
  subtotal: number;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type OrderInvoiceRecord = Readonly<{
  id: string;
  invoiceNumber: string;
  orderId: string;
  totalAmount: number;
  minDpPercentage: DecimalLike;
  minDpAmount: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  issuedAt: Date;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type OrderRecord = Readonly<{
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: Date;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalAmount: number;
  isSynthetic: boolean;
  createdAt: Date;
  updatedAt: Date;
  items: readonly OrderItemRecord[];
  invoice: OrderInvoiceRecord | null;
}>;

// -----------------------------------------------------------------------------
// DTOs (API Response Layer — Frozen & RBAC-Projected)
// -----------------------------------------------------------------------------

export type IngredientRequirementDto = Readonly<{
  ingredientId: string;
  name: string;
  baseAmount: number;
  baseUnit: string;
  displayAmount: number;
  displayUnit: string;
}>;

export type RecipeWarningDto = Readonly<{
  menuId: string | null;
  menuName: string;
  message: string;
}>;

export type OrderItemAdminDto = Readonly<{
  id: string;
  menuId: string | null;
  menuName: string;
  unitPrice: number;
  portion: number;
  subtotal: number;
  notes: string | null;
}>;

export type OrderItemStaffDto = Readonly<{
  id: string;
  menuId: string | null;
  menuName: string;
  portion: number;
  notes: string | null;
}>;

export type OrderInvoiceAdminDto = Readonly<{
  id: string;
  invoiceNumber: string;
  totalAmount: number;
  minDpPercentage: number;
  minDpAmount: number;
  paidAmount: number;
  remainingBalance: number;
  paymentStatus: PaymentStatus;
  issuedAt: string;
  dueDate: string | null;
}>;

export type OrderInvoiceStaffDto = Readonly<{
  id: string;
  invoiceNumber: string;
  paymentStatus: PaymentStatus;
}>;

export type OrderAdminSummaryDto = Readonly<{
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalAmount: number;
  totalPortions: number;
  itemCount: number;
  invoice: OrderInvoiceAdminDto | null;
  createdAt: string;
  updatedAt: string;
}>;

export type OrderStaffSummaryDto = Readonly<{
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalPortions: number;
  itemCount: number;
  invoice: OrderInvoiceStaffDto | null;
  createdAt: string;
  updatedAt: string;
}>;

export type OrderSummaryDto = OrderAdminSummaryDto | OrderStaffSummaryDto;

export type OrderAdminDetailDto = Readonly<{
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalAmount: number;
  totalPortions: number;
  items: readonly OrderItemAdminDto[];
  invoice: OrderInvoiceAdminDto | null;
  ingredients: readonly IngredientRequirementDto[];
  recipeWarnings: readonly RecipeWarningDto[];
  createdAt: string;
  updatedAt: string;
}>;

export type OrderStaffDetailDto = Readonly<{
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalPortions: number;
  items: readonly OrderItemStaffDto[];
  invoice: OrderInvoiceStaffDto | null;
  ingredients: readonly IngredientRequirementDto[];
  recipeWarnings: readonly RecipeWarningDto[];
  createdAt: string;
  updatedAt: string;
}>;

export type OrderDetailDto = OrderAdminDetailDto | OrderStaffDetailDto;

export type OrderScheduleAdminItemDto = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalAmount: number;
  totalPortions: number;
  items: readonly OrderItemAdminDto[];
  invoice: OrderInvoiceAdminDto | null;
  ingredients: readonly IngredientRequirementDto[];
  recipeWarnings: readonly RecipeWarningDto[];
}>;

export type OrderScheduleStaffItemDto = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatus;
  totalPortions: number;
  items: readonly OrderItemStaffDto[];
  invoice: OrderInvoiceStaffDto | null;
  ingredients: readonly IngredientRequirementDto[];
  recipeWarnings: readonly RecipeWarningDto[];
}>;

export type OrderScheduleItemDto = OrderScheduleAdminItemDto | OrderScheduleStaffItemDto;

// -----------------------------------------------------------------------------
// Service & Repository Inputs
// -----------------------------------------------------------------------------

export type CatalogOrderItemInput = Readonly<{
  menuId: string;
  portion: number;
  notes?: string | null | undefined;
}>;

export type ManualOrderItemInput = Readonly<{
  menuId?: null | undefined;
  menuName: string;
  unitPrice: number;
  portion: number;
  notes?: string | null | undefined;
}>;

export type OrderItemInput = CatalogOrderItemInput | ManualOrderItemInput;

export type CreateOrderInput = Readonly<{
  customerId?: string | null | undefined;
  customerName: string;
  customerPhone?: string | null | undefined;
  eventDate: string;
  eventTime?: string | undefined;
  deliveryAddress: string;
  notes?: string | null | undefined;
  items: readonly OrderItemInput[];
}>;

export type UpdateOrderInput = Readonly<{
  customerId?: string | null | undefined;
  customerName?: string | undefined;
  customerPhone?: string | null | undefined;
  eventDate?: string | undefined;
  eventTime?: string | undefined;
  deliveryAddress?: string | undefined;
  notes?: string | null | undefined;
  items?: readonly OrderItemInput[] | undefined;
}>;

export type UpdateOrderStatusInput = Readonly<{
  status: OrderStatus;
  allowWithoutDp?: boolean | undefined;
  reason?: string | undefined;
}>;

export type ListOrdersFilters = Readonly<{
  status?: OrderStatus | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  search?: string | undefined;
  sortBy?: OrderSortBy | undefined;
  sortOrder?: SortOrder | undefined;
}>;

export type OrderScheduleFilters = Readonly<{
  status?: OrderStatus | undefined;
  includeCancelled?: boolean | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  search?: string | undefined;
}>;

export type ResolvedOrderItemRecordInput = Readonly<{
  menuId: string | null;
  menuName: string;
  unitPrice: number;
  portion: number;
  subtotal: number;
  notes: string | null;
}>;

export type CreateOrderRecordInput = Readonly<{
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  eventDate: Date;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  totalAmount: number;
  items: readonly ResolvedOrderItemRecordInput[];
  invoice: Readonly<{
    totalAmount: number;
    minDpPercentage: number;
    minDpAmount: number;
    issuedAt: Date;
    dueDate: Date | null;
  }>;
}>;

export type UpdateOrderInvoiceSyncInput = Readonly<{
  totalAmount?: number | undefined;
  minDpPercentage?: number | undefined;
  minDpAmount?: number | undefined;
  dueDate?: Date | undefined;
}>;

export type UpdateOrderRecordInput = Readonly<{
  customerId?: string | null | undefined;
  customerName?: string | undefined;
  customerPhone?: string | null | undefined;
  eventDate?: Date | undefined;
  eventTime?: string | undefined;
  deliveryAddress?: string | undefined;
  notes?: string | null | undefined;
  totalAmount?: number | undefined;
  items?: readonly ResolvedOrderItemRecordInput[] | undefined;
  invoiceSync?: UpdateOrderInvoiceSyncInput | undefined;
}>;

export type ListOrdersRepoQuery = Readonly<{
  offset: number;
  limit: number;
  status?: OrderStatus | undefined;
  excludeStatuses?: readonly OrderStatus[] | undefined;
  dateFrom?: Date | undefined;
  dateTo?: Date | undefined;
  search?: string | undefined;
  sortBy: OrderSortBy;
  sortOrder: SortOrder;
}>;

export interface OrdersRepository {
  findMenusWithRecipesByIds(menuIds: readonly string[]): Promise<readonly MenuWithRecipeRecord[]>;
  customerExists(customerId: string): Promise<boolean>;
  createOrderWithInvoice(input: CreateOrderRecordInput): Promise<OrderRecord>;
  findOrderById(id: string): Promise<OrderRecord | null>;
  listOrders(
    query: ListOrdersRepoQuery,
  ): Promise<Readonly<{ items: readonly OrderRecord[]; total: number }>>;
  updateDraftOrder(id: string, input: UpdateOrderRecordInput): Promise<OrderRecord>;
  updateOrderStatus(
    id: string,
    expectedStatus: OrderStatus,
    nextStatus: OrderStatus,
    notes?: string | null | undefined,
  ): Promise<OrderRecord>;
}
