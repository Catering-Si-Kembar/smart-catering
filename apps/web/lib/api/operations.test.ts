import { afterEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { apiClient } from './client';
import {
  calculateMenuIngredients,
  createMenu,
  getMenuById,
  listMenus,
  normalizeCalculationWarnings,
  normalizeMenuDto,
  normalizeMenuRecipeItem,
  updateMenu,
  updateMenuRecipe,
} from './menus';
import {
  createOrder,
  getOrderById,
  getOrderSchedule,
  listOrders,
  updateOrder,
  updateOrderStatus,
} from './orders';
import {
  calculateDpPresetAmount,
  createInvoice,
  extractFilenameFromContentDisposition,
  fetchInvoicePdfBlob,
  getInvoiceById,
  getInvoicePdfPath,
  listInvoices,
  parseBlobApiError,
  recordPayment,
} from './finance';

describe('operational API service modules', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('menus API', () => {
    it('normalizes nested Prisma recipe items, flat recipe items, and warnings', () => {
      const nested = normalizeMenuRecipeItem(
        {
          id: 'rec-1',
          ingredientId: 'ing-1',
          quantityPerPortion: '150.5',
          notes: 'beras premium',
          ingredient: {
            id: 'ing-1',
            name: 'Beras Putih',
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
        },
        0,
      );
      expect(nested).toEqual({
        id: 'rec-1',
        ingredientId: 'ing-1',
        name: 'Beras Putih',
        quantityPerPortion: 150.5,
        baseUnit: 'gram',
        shoppingUnit: 'kg',
        conversionFactor: 1000,
        notes: 'beras premium',
      });

      const fallback = normalizeMenuRecipeItem({ quantityPerPortion: 'invalid' }, 2);
      expect(fallback.name).toBe('Bahan Tanpa Nama');
      expect(fallback.quantityPerPortion).toBe(0);
      expect(fallback.baseUnit).toBe('gram');

      const menu = normalizeMenuDto({
        id: 'm-1',
        name: 'Nasi Box Ayam',
        category: 'Nasi Box',
        price: 25_000,
        recipe: [{ ingredientName: 'Ayam', quantityPerPortion: 125, baseUnit: 'gram' }],
        isConfirmedByPic: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
      expect(menu.hasRecipe).toBe(true);
      expect(menu.recipeCount).toBe(1);
      expect(menu.isConfirmedByPic).toBe(true);

      const noRecipe = normalizeMenuDto({
        id: 'm-2',
        name: 'Snack Box',
        category: 'Snack Box',
        price: 15_000,
      });
      expect(noRecipe.hasRecipe).toBe(false);
      expect(noRecipe.recipeItems).toEqual([]);

      expect(
        normalizeCalculationWarnings([
          'Menu Snack belum memiliki resep',
          { menuId: 'm-2', menuName: 'Snack Box', message: 'Resep kosong' },
          '   ',
        ]),
      ).toEqual([
        { message: 'Menu Snack belum memiliki resep' },
        { menuId: 'm-2', menuName: 'Snack Box', message: 'Resep kosong' },
      ]);
      expect(normalizeCalculationWarnings(undefined)).toEqual([]);
    });

    it('calls list, detail, create, update, recipe upsert, and ingredient calculation endpoints', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const postSpy = vi.spyOn(apiClient, 'post');
      const patchSpy = vi.spyOn(apiClient, 'patch');
      const putSpy = vi.spyOn(apiClient, 'put');

      getSpy.mockResolvedValueOnce({
        data: {
          data: [{ id: 'm-1', name: 'Nasi Box Ayam', category: 'Nasi Box', price: 25_000 }],
          meta: { requestId: 'req-1' },
        },
      });
      const listed = await listMenus({
        page: 1,
        limit: 10,
        search: 'Ayam',
        category: 'Nasi Box',
        isActive: true,
        hasRecipe: true,
      });
      expect(listed.items).toHaveLength(1);
      expect(listed.pagination.total).toBe(1);
      expect(getSpy).toHaveBeenCalledWith('/v1/menus', {
        params: {
          page: 1,
          limit: 10,
          search: 'Ayam',
          category: 'Nasi Box',
          isActive: 'true',
          hasRecipe: 'true',
        },
      });

      getSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'm-1', name: 'Nasi Box Ayam', category: 'Nasi Box', price: 25_000 },
          meta: { requestId: 'req-2' },
        },
      });
      const detail = await getMenuById('m-1');
      expect(detail.id).toBe('m-1');

      postSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'm-2', name: 'Nasi Box Rendang', category: 'Nasi Box', price: 35_000 },
          meta: { requestId: 'req-3' },
        },
      });
      const created = await createMenu({
        name: '  Nasi Box Rendang ',
        category: 'Nasi Box',
        price: 35_000,
        description: ' Rendang sapi ',
      });
      expect(created.name).toBe('Nasi Box Rendang');

      patchSpy.mockResolvedValueOnce({
        data: {
          data: {
            id: 'm-2',
            name: 'Nasi Box Rendang Spesial',
            category: 'Nasi Box',
            price: 38_000,
            isActive: false,
          },
          meta: { requestId: 'req-4' },
        },
      });
      const updated = await updateMenu('m-2', {
        name: 'Nasi Box Rendang Spesial',
        category: 'Nasi Box',
        price: 38_000,
        description: '',
        isActive: false,
      });
      expect(updated.price).toBe(38_000);

      patchSpy.mockResolvedValueOnce({
        data: {
          data: {
            id: 'm-1',
            name: 'Nasi Box Ayam',
            category: 'Nasi Box',
            price: 25_000,
            isActive: true,
            isConfirmedByPic: true,
          },
          meta: { requestId: 'req-4b' },
        },
      });
      const confirmed = await updateMenu('m-1', { isConfirmedByPic: true });
      expect(patchSpy).toHaveBeenLastCalledWith('/v1/menus/m-1', { isConfirmedByPic: true });
      expect(confirmed.isConfirmedByPic).toBe(true);

      putSpy.mockResolvedValueOnce({
        data: {
          data: {
            id: 'm-1',
            name: 'Nasi Box Ayam',
            category: 'Nasi Box',
            price: 25_000,
            recipeItems: [{ name: 'Beras Putih', quantityPerPortion: 150, baseUnit: 'gram' }],
          },
          meta: { requestId: 'req-5' },
        },
      });
      const withRecipe = await updateMenuRecipe('m-1', [
        {
          ingredientId: 'ing-1',
          name: 'Beras Putih',
          quantityPerPortion: 150,
          baseUnit: 'gram',
          shoppingUnit: 'kg',
          conversionFactor: 1000,
          notes: 'Pulen',
        },
      ]);
      expect(withRecipe.hasRecipe).toBe(true);

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            ingredients: [
              {
                ingredientId: 'ing-1',
                name: 'Beras Putih',
                baseAmount: 15_000,
                baseUnit: 'gram',
                displayAmount: 15,
                displayUnit: 'kg',
              },
            ],
            warnings: [],
          },
          meta: { requestId: 'req-6' },
        },
      });
      const calc = await calculateMenuIngredients([{ menuId: 'm-1', portion: 100 }]);
      expect(calc.summary).toEqual({ totalPortions: 100, uniqueIngredientsCount: 1 });
      expect(calc.ingredients[0]?.displayAmount).toBe(15);
    });
  });

  describe('orders API', () => {
    it('calls list, schedule, detail, create, update, and status transition endpoints', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const postSpy = vi.spyOn(apiClient, 'post');
      const patchSpy = vi.spyOn(apiClient, 'patch');

      getSpy.mockResolvedValueOnce({
        data: {
          data: [{ id: 'ord-1', orderNumber: 'ORD-202612-0001', totalPortions: 100 }],
          meta: { requestId: 'req-1' },
        },
      });
      const orders = await listOrders({
        page: 1,
        limit: 10,
        status: 'DRAFT',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
        search: 'Rahmawati',
        sortBy: 'eventDate',
        sortOrder: 'asc',
      });
      expect(orders.items).toHaveLength(1);
      expect(orders.pagination.total).toBe(1);

      getSpy.mockResolvedValueOnce({
        data: {
          data: [{ id: 'ord-1', orderNumber: 'ORD-202612-0001', totalPortions: 100, items: [] }],
          meta: {
            requestId: 'req-2',
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        },
      });
      const schedule = await getOrderSchedule({
        page: 1,
        limit: 20,
        status: 'CONFIRMED',
        includeCancelled: false,
        dateFrom: '2026-12-08',
        dateTo: '2026-12-14',
        search: 'Ibu',
      });
      expect(schedule.items).toHaveLength(1);

      getSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'ord-1', orderNumber: 'ORD-202612-0001' },
          meta: { requestId: 'req-3' },
        },
      });
      expect((await getOrderById('ord-1')).id).toBe('ord-1');

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            id: 'ord-1',
            orderNumber: 'ORD-202612-0001',
            status: 'DRAFT',
            totalAmount: 2_500_000,
            invoice: { id: 'inv-1', invoiceNumber: 'INV-202612-0001', paymentStatus: 'UNPAID' },
          },
          meta: { requestId: 'req-4' },
        },
      });
      const created = await createOrder({
        customerId: 'cust-1',
        customerName: ' Ibu Rahmawati ',
        customerPhone: '081234567890',
        eventDate: '2026-12-15T10:00:00+07:00',
        eventTime: '10:00',
        deliveryAddress: 'Jl. Kaliurang KM 6',
        notes: 'Jangan pedas',
        items: [{ menuId: 'm-1', portion: 100, notes: 'Sambal pisah' }],
      });
      expect(created.orderNumber).toBe('ORD-202612-0001');
      // Verify client never sends unitPrice or totalAmount
      const sentBody = postSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(sentBody).not.toHaveProperty('totalAmount');
      expect(sentBody).not.toHaveProperty('unitPrice');

      patchSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'ord-1', customerName: 'Ibu Rahmawati Update' },
          meta: { requestId: 'req-5' },
        },
      });
      const updated = await updateOrder('ord-1', {
        customerName: 'Ibu Rahmawati Update',
        customerPhone: '',
        eventDate: '2026-12-16T10:00:00+07:00',
        eventTime: '10:00',
        deliveryAddress: 'Jl. Baru',
        notes: '',
        items: [{ menuId: 'm-1', portion: 120 }],
      });
      expect(updated.customerName).toBe('Ibu Rahmawati Update');

      patchSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'ord-1', status: 'CONFIRMED' },
          meta: { requestId: 'req-6' },
        },
      });
      const transitioned = await updateOrderStatus('ord-1', {
        status: 'CONFIRMED',
        allowWithoutDp: true,
        reason: 'Persetujuan pemilik',
      });
      expect(transitioned.status).toBe('CONFIRMED');
    });
  });

  describe('finance API & PDF helpers', () => {
    it('extracts PDF filename from Content-Disposition headers safely', () => {
      expect(
        extractFilenameFromContentDisposition(
          'inline; filename="invoice-INV-202612-0001.pdf"',
          'fallback.pdf',
        ),
      ).toBe('invoice-INV-202612-0001.pdf');

      expect(
        extractFilenameFromContentDisposition(
          "attachment; filename*=UTF-8''invoice-INV%20001.pdf",
          'fallback.pdf',
        ),
      ).toBe('invoice-INV 001.pdf');

      expect(extractFilenameFromContentDisposition(undefined, 'fallback.pdf')).toBe('fallback.pdf');
      expect(getInvoicePdfPath('inv_01')).toBe('/api/v1/finance/invoices/inv_01/pdf');
    });

    it('parses RFC 9457 JSON errors embedded inside Blob responses', async () => {
      const problemPayload = JSON.stringify({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'Admin access required',
        instance: '/api/v1/finance/invoices/inv-1/pdf',
        requestId: 'req-blob-403',
      });
      const blob = new Blob([problemPayload], { type: 'application/problem+json' });
      const error = new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 403,
        statusText: 'Forbidden',
        headers: { 'x-request-id': 'req-hdr' },
        config: { headers: new AxiosHeaders() },
        data: blob,
      });

      const parsed = await parseBlobApiError(error, '/api/v1/finance/invoices/inv-1/pdf');
      expect(parsed.status).toBe(403);
      expect(parsed.title).toBe('Forbidden');
      expect(parsed.requestId).toBe('req-blob-403');

      const nonBlob = await parseBlobApiError(new Error('Network down'), '/fallback');
      expect(nonBlob.status).toBe(500);
      expect(nonBlob.detail).toBe('Network down');
    });

    it('calls listInvoices, getInvoiceById, createInvoice, recordPayment, and fetchInvoicePdfBlob', async () => {
      const getSpy = vi.spyOn(apiClient, 'get');
      const postSpy = vi.spyOn(apiClient, 'post');
      const patchSpy = vi.spyOn(apiClient, 'patch');

      getSpy.mockResolvedValueOnce({
        data: {
          data: [{ id: 'inv-1', invoiceNumber: 'INV-202612-0001', remainingBalance: 2_500_000 }],
          meta: { requestId: 'req-1' },
        },
      });
      const listed = await listInvoices({
        page: 1,
        limit: 10,
        paymentStatus: 'UNPAID',
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
      });
      expect(listed.items).toHaveLength(1);

      getSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'inv-1', invoiceNumber: 'INV-202612-0001', items: [], payments: [] },
          meta: { requestId: 'req-2' },
        },
      });
      expect((await getInvoiceById('inv-1')).id).toBe('inv-1');

      postSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'inv-1', invoiceNumber: 'INV-202612-0001' },
          meta: { requestId: 'req-3' },
        },
      });
      const issued = await createInvoice({
        orderId: 'ord-1',
        minDpPercentage: 0.6,
        dueDate: '2026-12-14',
      });
      expect(issued.invoiceNumber).toBe('INV-202612-0001');

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            paymentId: 'pay-1',
            invoiceId: 'inv-1',
            orderId: 'ord-1',
            orderStatus: 'CONFIRMED',
            paymentType: 'DOWN_PAYMENT',
            amountPaid: 1_500_000,
            totalPaid: 1_500_000,
            remainingBalance: 1_000_000,
            invoiceStatus: 'PARTIALLY_PAID',
          },
          meta: { requestId: 'req-4' },
        },
      });
      const dpResult = await recordPayment({
        invoiceId: 'inv-1',
        paymentType: 'DOWN_PAYMENT',
        amount: 1_500_000,
        method: 'TRANSFER_BCA',
        paidAt: '2026-12-08T10:00:00+07:00',
        notes: 'DP sesuai kesepakatan',
        receiptUrl: null,
      });
      expect(dpResult.orderStatus).toBe('CONFIRMED');
      expect(dpResult.remainingBalance).toBe(1_000_000);

      const pdfBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
      getSpy.mockResolvedValueOnce({
        data: pdfBlob,
        headers: { 'content-disposition': 'inline; filename="invoice-INV-202612-0001.pdf"' },
      });
      const pdfResult = await fetchInvoicePdfBlob('inv-1', 'INV-202612-0001');
      expect(pdfResult.filename).toBe('invoice-INV-202612-0001.pdf');
      expect(pdfResult.blob).toBe(pdfBlob);

      // Default / minimal params branches across all 3 modules
      getSpy.mockResolvedValueOnce({
        data: { data: [], meta: { requestId: 'req-empty-m' } },
      });
      expect((await listMenus()).items).toEqual([]);

      getSpy.mockResolvedValueOnce({
        data: { data: [], meta: { requestId: 'req-empty-o' } },
      });
      expect((await listOrders()).items).toEqual([]);

      getSpy.mockResolvedValueOnce({
        data: { data: [], meta: { requestId: 'req-empty-s' } },
      });
      expect((await getOrderSchedule()).items).toEqual([]);

      getSpy.mockResolvedValueOnce({
        data: { data: [], meta: { requestId: 'req-empty-i' } },
      });
      expect((await listInvoices()).items).toEqual([]);

      postSpy.mockResolvedValueOnce({
        data: {
          data: { id: 'ord-min', orderNumber: 'ORD-202612-0002', status: 'DRAFT' },
          meta: { requestId: 'req-min-o' },
        },
      });
      expect(
        (
          await createOrder({
            customerName: 'Pemesan Minimal',
            eventDate: '2026-12-20T09:00:00+07:00',
            deliveryAddress: 'Jl. Malioboro 1',
            items: [{ menuId: 'm-1', portion: 10 }],
          })
        ).id,
      ).toBe('ord-min');

      patchSpy.mockResolvedValueOnce({
        data: { data: { id: 'ord-min' }, meta: { requestId: 'req-upd-min' } },
      });
      await updateOrder('ord-min', {});

      patchSpy.mockResolvedValueOnce({
        data: { data: { id: 'ord-min', status: 'CANCELLED' }, meta: { requestId: 'req-st-min' } },
      });
      await updateOrderStatus('ord-min', { status: 'CANCELLED' });

      postSpy.mockResolvedValueOnce({
        data: { data: { id: 'inv-min' }, meta: { requestId: 'req-inv-min' } },
      });
      await createInvoice({ orderId: 'ord-min' });

      postSpy.mockResolvedValueOnce({
        data: {
          data: {
            paymentId: 'pay-min',
            invoiceId: 'inv-min',
            orderId: 'ord-min',
            orderStatus: 'CONFIRMED',
            paymentType: 'FINAL_PAYMENT',
            amountPaid: 100_000,
            totalPaid: 100_000,
            remainingBalance: 0,
            invoiceStatus: 'PAID',
          },
          meta: { requestId: 'req-pay-min' },
        },
      });
      await recordPayment({
        invoiceId: 'inv-min',
        paymentType: 'FINAL_PAYMENT',
        amount: 100_000,
        method: 'CASH',
      });

      getSpy.mockResolvedValueOnce({
        data: pdfBlob,
        headers: {},
      });
      expect((await fetchInvoicePdfBlob('inv-min')).filename).toBe('invoice-inv-min.pdf');
    });
  });
});

describe('calculateDpPresetAmount', () => {
  it('returns whole-Rupiah amounts capped at the remaining balance', () => {
    expect(calculateDpPresetAmount(2_500_000, 2_500_000, 30)).toBe(750_000);
    expect(calculateDpPresetAmount(333_333, 333_333, 50)).toBe(166_667);
    expect(calculateDpPresetAmount(2_500_000, 400_000, 60)).toBe(400_000);
  });
});
