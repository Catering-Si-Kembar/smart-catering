import { describe, expect, it } from 'vitest';
import type { OrderItemDto } from './api/orders';
import {
  areOrderItemsUnchanged,
  buildUpdateOrderPayload,
  hasManualOrderItem,
  type OrderItemFormRow,
} from './order-form';

const MANUAL_ITEM_STAFF_VIEW: OrderItemDto = {
  id: 'item-manual-1',
  menuId: null,
  menuName: 'Nasi Liwet Spesial',
  portion: 50,
  notes: 'Sambal dipisah',
};

const MANUAL_FORM_ROW: OrderItemFormRow = {
  rowKey: 'edit-item-item-manual-1-0',
  mode: 'manual',
  menuId: '',
  menuName: 'Nasi Liwet Spesial',
  unitPriceInput: '',
  portionInput: '50',
  notes: 'Sambal dipisah',
};

const CATALOG_ITEM: OrderItemDto = {
  id: 'item-cat-1',
  menuId: 'menu-ayam',
  menuName: 'Nasi Box Ayam',
  portion: 100,
  notes: null,
};

const CATALOG_FORM_ROW: OrderItemFormRow = {
  rowKey: 'edit-item-item-cat-1-0',
  mode: 'catalog',
  menuId: 'menu-ayam',
  menuName: '',
  unitPriceInput: '',
  portionInput: '100',
  notes: '',
};

describe('order-form helpers', () => {
  it('detects manual items in an order', () => {
    expect(hasManualOrderItem([MANUAL_ITEM_STAFF_VIEW])).toBe(true);
    expect(hasManualOrderItem([CATALOG_ITEM])).toBe(false);
  });

  it('omits items when STAFF edits deliveryAddress on an order with a manual item', () => {
    expect(areOrderItemsUnchanged([MANUAL_ITEM_STAFF_VIEW], [MANUAL_FORM_ROW])).toBe(true);

    const payload = buildUpdateOrderPayload({
      isAdmin: false,
      originalItems: [MANUAL_ITEM_STAFF_VIEW],
      formItems: [MANUAL_FORM_ROW],
      parsedItems: [],
      customerName: 'Ibu Sari',
      customerPhone: '+6281234567890',
      eventDate: '2026-12-20T04:00:00.000+07:00',
      eventTime: '11:00',
      deliveryAddress: 'Jl. Merdeka No. 99, Bandung',
      notes: null,
    });

    expect(payload).toEqual({
      customerName: 'Ibu Sari',
      customerPhone: '+6281234567890',
      eventDate: '2026-12-20T04:00:00.000+07:00',
      eventTime: '11:00',
      deliveryAddress: 'Jl. Merdeka No. 99, Bandung',
      notes: null,
    });
    expect('items' in payload).toBe(false);
  });

  it('includes items when STAFF modifies a catalog item or when ADMIN submits', () => {
    const modifiedCatalogRow: OrderItemFormRow = {
      ...CATALOG_FORM_ROW,
      portionInput: '120',
    };

    const staffPayload = buildUpdateOrderPayload({
      isAdmin: false,
      originalItems: [CATALOG_ITEM],
      formItems: [modifiedCatalogRow],
      parsedItems: [{ menuId: 'menu-ayam', portion: 120 }],
      customerName: 'Ibu Sari',
      customerPhone: null,
      eventDate: '2026-12-20T04:00:00.000+07:00',
      eventTime: '11:00',
      deliveryAddress: 'Jl. Merdeka No. 10',
      notes: null,
    });
    expect(staffPayload.items).toEqual([{ menuId: 'menu-ayam', portion: 120 }]);

    const adminPayload = buildUpdateOrderPayload({
      isAdmin: true,
      originalItems: [{ ...MANUAL_ITEM_STAFF_VIEW, unitPrice: 30000, subtotal: 1500000 }],
      formItems: [{ ...MANUAL_FORM_ROW, unitPriceInput: '30000' }],
      parsedItems: [
        {
          menuId: null,
          menuName: 'Nasi Liwet Spesial',
          unitPrice: 30000,
          portion: 50,
          notes: 'Sambal dipisah',
        },
      ],
      customerName: 'Ibu Sari',
      customerPhone: null,
      eventDate: '2026-12-20T04:00:00.000+07:00',
      eventTime: '11:00',
      deliveryAddress: 'Jl. Merdeka No. 10',
      notes: null,
    });
    expect(adminPayload.items).toHaveLength(1);
  });
});
