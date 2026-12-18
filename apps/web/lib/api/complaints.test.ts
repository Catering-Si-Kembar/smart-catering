import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import {
  COMPLAINT_CATEGORY_META,
  COMPLAINT_STATUS_META,
  listAdminComplaints,
  updateAdminComplaint,
  type AdminComplaintCountsDto,
  type AdminComplaintTicketDto,
} from './complaints';

const SAMPLE_TICKET: AdminComplaintTicketDto = {
  id: 'cmp_1',
  ticketNumber: 'CMP-202612-AA11',
  idempotencyKey: 'idem_1',
  orderId: 'ord_1',
  orderNumber: 'ORD-20261215-001',
  customerId: 'cust_1',
  customerName: 'Ibu Rina',
  customerPhone: '+6281234567890',
  channel: 'WHATSAPP',
  category: 'DELIVERY',
  summary: 'Pesanan terlambat 15 menit.',
  sentiment: 'NEGATIVE',
  needsAttention: true,
  status: 'OPEN',
  notificationLogId: 'notif_1',
  isSynthetic: false,
  createdAt: '2026-12-18T01:00:00.000Z',
  updatedAt: '2026-12-18T01:00:00.000Z',
};

const SAMPLE_COUNTS: AdminComplaintCountsDto = {
  all: 1,
  open: 1,
  inReview: 0,
  resolved: 0,
  closed: 0,
  priority: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('complaints BFF API client', () => {
  it('exposes metadata labels for every complaint status and category', () => {
    expect(COMPLAINT_STATUS_META.OPEN.label).toBe('Terbuka');
    expect(COMPLAINT_STATUS_META.IN_REVIEW.label).toBe('Ditinjau');
    expect(COMPLAINT_STATUS_META.RESOLVED.label).toBe('Selesai');
    expect(COMPLAINT_STATUS_META.CLOSED.label).toBe('Ditutup');
    expect(COMPLAINT_CATEGORY_META.DELIVERY.label).toBe('Pengiriman');
    expect(COMPLAINT_CATEGORY_META.FOOD_QUALITY.label).toBe('Kualitas Makanan');
    expect(COMPLAINT_CATEGORY_META.PAYMENT.label).toBe('Pembayaran');
    expect(COMPLAINT_CATEGORY_META.GENERAL.label).toBe('Umum');
  });

  it('lists complaints with full query parameters and returns pagination metadata', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        data: { items: [SAMPLE_TICKET], counts: SAMPLE_COUNTS },
        meta: {
          requestId: 'req-1',
          pagination: { page: 2, limit: 15, total: 16, totalPages: 2 },
        },
      },
    } as never);

    const result = await listAdminComplaints({
      status: 'OPEN',
      category: 'DELIVERY',
      needsAttention: true,
      includeSynthetic: false,
      search: '  Rina  ',
      page: 2,
      limit: 15,
    });

    expect(getSpy).toHaveBeenCalledWith('/v1/complaints', {
      params: {
        status: 'OPEN',
        category: 'DELIVERY',
        needsAttention: 'true',
        includeSynthetic: 'false',
        search: 'Rina',
        page: '2',
        limit: '15',
      },
    });
    expect(result.items).toEqual([SAMPLE_TICKET]);
    expect(result.counts).toEqual(SAMPLE_COUNTS);
    expect(result.pagination).toEqual({ page: 2, limit: 15, total: 16, totalPages: 2 });
  });

  it('handles default params, false booleans, and missing server pagination gracefully', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        data: { items: [], counts: { ...SAMPLE_COUNTS, all: 0, open: 0, priority: 0 } },
        meta: { requestId: 'req-2' },
      },
    } as never);

    const result = await listAdminComplaints({
      needsAttention: false,
      includeSynthetic: true,
      search: '   ',
    });

    expect(getSpy).toHaveBeenCalledWith('/v1/complaints', {
      params: {
        needsAttention: 'false',
        includeSynthetic: 'true',
      },
    });
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
  });

  it('updates complaint status and priority via PATCH', async () => {
    const updated: AdminComplaintTicketDto = {
      ...SAMPLE_TICKET,
      status: 'RESOLVED',
      needsAttention: false,
    };
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      data: {
        data: updated,
        meta: { requestId: 'req-3' },
      },
    } as never);

    const res = await updateAdminComplaint('cmp_1', { status: 'RESOLVED', needsAttention: false });

    expect(patchSpy).toHaveBeenCalledWith('/v1/complaints/cmp_1', {
      status: 'RESOLVED',
      needsAttention: false,
    });
    expect(res.status).toBe('RESOLVED');
    expect(res.needsAttention).toBe(false);
  });
});
