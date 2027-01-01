import type { OrderItemDto, OrderItemPayload, UpdateOrderPayload } from './api/orders';

export type OrderItemFormMode = 'catalog' | 'manual';

export interface OrderItemFormRow {
  readonly rowKey: string;
  readonly mode: OrderItemFormMode;
  readonly menuId: string;
  readonly menuName: string;
  readonly unitPriceInput: string;
  readonly portionInput: string;
  readonly notes: string;
}

export const MAX_MANUAL_UNIT_PRICE = 2_147_483_647;

export function hasManualOrderItem(items: readonly Pick<OrderItemDto, 'menuId'>[]): boolean {
  return items.some((item) => item.menuId === null);
}

export function areOrderItemsUnchanged(
  originalItems: readonly OrderItemDto[],
  formItems: readonly OrderItemFormRow[],
): boolean {
  if (originalItems.length !== formItems.length) {
    return false;
  }

  return originalItems.every((orig, index) => {
    const row = formItems[index];
    if (!row) return false;

    const origIsManual = orig.menuId === null;
    if (origIsManual !== (row.mode === 'manual')) {
      return false;
    }

    if (origIsManual) {
      if (orig.menuName.trim() !== row.menuName.trim()) return false;
      if (
        typeof orig.unitPrice === 'number' &&
        String(orig.unitPrice) !== row.unitPriceInput.trim()
      ) {
        return false;
      }
    } else if (orig.menuId !== row.menuId) {
      return false;
    }

    if (String(orig.portion) !== row.portionInput.trim()) {
      return false;
    }

    if ((orig.notes ?? '').trim() !== row.notes.trim()) {
      return false;
    }

    return true;
  });
}

export interface BuildUpdateOrderPayloadParams {
  readonly isAdmin: boolean;
  readonly originalItems: readonly OrderItemDto[];
  readonly formItems: readonly OrderItemFormRow[];
  readonly parsedItems: readonly OrderItemPayload[];
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
}

export function buildUpdateOrderPayload(params: BuildUpdateOrderPayloadParams): UpdateOrderPayload {
  const omitItems =
    !params.isAdmin && areOrderItemsUnchanged(params.originalItems, params.formItems);

  return {
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    eventDate: params.eventDate,
    eventTime: params.eventTime,
    deliveryAddress: params.deliveryAddress,
    notes: params.notes,
    ...(omitItems ? {} : { items: params.parsedItems }),
  };
}
