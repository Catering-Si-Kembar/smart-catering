import type { InsightGenerateRequest } from '@smart-catering/types';
import type { AnalyticsOverviewDto } from '../analytics/types.js';
import type { UserRole } from '../auth/types.js';
import type {
  CalculatedIngredientDto,
  MenuCalculationWarningDto,
  MenuIngredientRecord,
} from '../menus/types.js';

export type OrderStatusValue =
  'DRAFT' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED' | 'CANCELLED';

export type PaymentStatusValue = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
export type PaymentTypeValue = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export const ORDER_STATUS_VALUES: readonly OrderStatusValue[] = Object.freeze([
  'DRAFT',
  'CONFIRMED',
  'IN_PREPARATION',
  'READY',
  'DELIVERED',
  'CANCELLED',
]);

export const PAYMENT_STATUS_VALUES: readonly PaymentStatusValue[] = Object.freeze([
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
]);

export type AgentActorAudience = 'INTERNAL' | 'EXTERNAL';
export type AgentActorRole = UserRole | 'CUSTOMER' | 'GUEST';

export type AgentActorContext = Readonly<{
  audience?: AgentActorAudience | undefined;
  role: AgentActorRole;
  actorId: string | null;
  customerId?: string | null | undefined;
  verifiedPhone?: string | null | undefined;
}>;

export type OrderItemRecord = Readonly<{
  menuName: string;
  unitPrice: number;
  portion: number;
  subtotal: number;
  notes: string | null;
}>;

export type OrderToolRecord = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  eventDate: Date;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatusValue;
  totalAmount: number;
  isSynthetic: boolean;
  items: readonly OrderItemRecord[];
}>;

export type PaymentToolRecord = Readonly<{
  id: string;
  paymentType: PaymentTypeValue;
  amount: number;
  method: string;
  paidAt: Date;
  notes: string | null;
}>;

export type InvoiceToolRecord = Readonly<{
  id: string;
  invoiceNumber: string;
  orderId: string;
  totalAmount: number;
  minDpPercentage: number;
  minDpAmount: number;
  paidAmount: number;
  paymentStatus: PaymentStatusValue;
  issuedAt: Date;
  dueDate: Date | null;
  order: Readonly<{
    orderNumber: string;
    customerName: string;
    eventDate: Date;
    status: OrderStatusValue;
    isSynthetic: boolean;
  }>;
  payments: readonly PaymentToolRecord[];
}>;

export type AgentOrderItemDto = Readonly<{
  menuName: string;
  portion: number;
  notes: string | null;
  unitPrice?: number;
  subtotal?: number;
}>;

export type AgentOrderDto = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatusValue;
  totalPortions: number;
  totalAmount?: number;
  isSynthetic: boolean;
  items: readonly AgentOrderItemDto[];
}>;

export type AgentScheduleItemDto = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string | null;
  status: OrderStatusValue;
  totalPortions: number;
  isSynthetic: boolean;
  items: readonly Readonly<{
    menuName: string;
    portion: number;
    notes: string | null;
  }>[];
}>;

export type AgentInvoicePaymentDto = Readonly<{
  id: string;
  paymentType: PaymentTypeValue;
  amount: number;
  method: string;
  paidAt: string;
  notes: string | null;
}>;

export type AgentInvoiceDto = Readonly<{
  id: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  eventDate: string;
  orderStatus: OrderStatusValue;
  totalAmount: number;
  minDpPercentage: number;
  minDpAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatusValue;
  issuedAt: string;
  dueDate: string | null;
  isSynthetic: boolean;
  payments: readonly AgentInvoicePaymentDto[];
}>;

export type QueryOrdersFilter = Readonly<{
  q?: string | undefined;
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  status?: OrderStatusValue | undefined;
  customerId?: string | undefined;
  verifiedPhoneVariants?: readonly string[] | undefined;
  limit: number;
}>;

export type QueryScheduleFilter = Readonly<{
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  status?: OrderStatusValue | undefined;
  limit: number;
}>;

export type QueryInvoicesFilter = Readonly<{
  q?: string | undefined;
  paymentStatus?: PaymentStatusValue | undefined;
  customerId?: string | undefined;
  verifiedPhoneVariants?: readonly string[] | undefined;
  limit: number;
}>;

export type QueryMenuCatalogFilter = Readonly<{
  q?: string | undefined;
  category?: string | undefined;
  isActive?: boolean | undefined;
  limit: number;
}>;

export type MenuCatalogToolRecord = Readonly<{
  id: string;
  name: string;
  category: string;
  price: number;
  description: string | null;
  isActive: boolean;
  recipeConfirmedByPic: boolean;
  isSynthetic: boolean;
}>;

export type AgentMenuCatalogItemDto = MenuCatalogToolRecord;

export type AgentOrderEstimateItemDto = Readonly<{
  menuId: string;
  menuName: string;
  category: string;
  unitPrice: number;
  portions: number;
  subtotal: number;
  isSynthetic: boolean;
}>;

export type AgentOrderEstimateUnmatchedDto = Readonly<{
  menuId: string | null;
  menuQuery: string | null;
  portions: number;
  reason: string;
}>;

export type AgentOrderEstimateDto = Readonly<{
  isReadOnlyEstimate: true;
  currency: 'IDR';
  items: readonly AgentOrderEstimateItemDto[];
  unmatchedItems: readonly AgentOrderEstimateUnmatchedDto[];
  totalPortions: number;
  totalAmount: number;
  minDpPercentage: number;
  minDpAmount: number;
  remainingAmount: number;
}>;

export type MenuRecipeToolItemRecord = Readonly<{
  quantityPerPortion: number;
  ingredient: MenuIngredientRecord;
}>;

export type MenuRecipeToolRecord = Readonly<{
  id: string;
  name: string;
  category: string;
  recipeConfirmedByPic: boolean;
  isSynthetic: boolean;
  recipeItems: readonly MenuRecipeToolItemRecord[];
}>;

export type AgentIngredientCalculationDto = Readonly<{
  menuId: string;
  menuName: string;
  category: string;
  portions: number;
  recipeConfirmedByPic: boolean;
  isSynthetic: boolean;
  ingredients: readonly CalculatedIngredientDto[];
  warnings: readonly MenuCalculationWarningDto[];
  summary: Readonly<{
    totalPortions: number;
    uniqueIngredientsCount: number;
  }>;
}>;

export type QueryIngredientsFilter = Readonly<{
  menuQuery: string;
  limit: number;
}>;

export type AgentBusinessKpiDto = Readonly<{
  overview: AnalyticsOverviewDto;
  insightRequest: InsightGenerateRequest;
}>;

export interface AgentToolsRepository {
  findOrders(filter: QueryOrdersFilter): Promise<readonly OrderToolRecord[]>;
  findSchedule(filter: QueryScheduleFilter): Promise<readonly OrderToolRecord[]>;
  findInvoices(filter: QueryInvoicesFilter): Promise<readonly InvoiceToolRecord[]>;
  findMenusWithRecipesByQuery?(
    filter: QueryIngredientsFilter,
  ): Promise<readonly MenuRecipeToolRecord[]>;
  findMenuCatalog?(filter: QueryMenuCatalogFilter): Promise<readonly MenuCatalogToolRecord[]>;
  findActiveMenuByIdOrQuery?(
    params: Readonly<{
      menuId?: string | undefined;
      menuQuery?: string | undefined;
    }>,
  ): Promise<MenuCatalogToolRecord | null>;
}
