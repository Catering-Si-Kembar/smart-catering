import type { ApiSuccess, PaginationMeta } from '@smart-catering/types';
import { apiClient } from './client';

export type ComplaintStatusValue = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED';
export type ComplaintCategoryValue = 'DELIVERY' | 'FOOD_QUALITY' | 'PAYMENT' | 'GENERAL';

export interface AdminComplaintTicketDto {
  readonly id: string;
  readonly ticketNumber: string;
  readonly idempotencyKey: string;
  readonly orderId: string | null;
  readonly orderNumber: string | null;
  readonly customerId: string | null;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly channel: string;
  readonly category: ComplaintCategoryValue;
  readonly summary: string;
  readonly sentiment: string | null;
  readonly needsAttention: boolean;
  readonly status: ComplaintStatusValue;
  readonly notificationLogId: string | null;
  readonly isSynthetic: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminComplaintCountsDto {
  readonly all: number;
  readonly open: number;
  readonly inReview: number;
  readonly resolved: number;
  readonly closed: number;
  readonly priority: number;
}

export interface ListAdminComplaintsParams {
  readonly status?: ComplaintStatusValue;
  readonly category?: ComplaintCategoryValue;
  readonly needsAttention?: boolean;
  readonly includeSynthetic?: boolean;
  readonly search?: string;
  readonly page?: number;
  readonly limit?: number;
}

export interface ListAdminComplaintsResult {
  readonly items: readonly AdminComplaintTicketDto[];
  readonly counts: AdminComplaintCountsDto;
  readonly pagination: PaginationMeta;
}

export const COMPLAINT_STATUS_META: Readonly<
  Record<
    ComplaintStatusValue,
    {
      readonly label: string;
      readonly dotClass: string;
      readonly badgeClass: string;
    }
  >
> = {
  OPEN: {
    label: 'Terbuka',
    dotClass: 'bg-[#b91c1c]',
    badgeClass: 'bg-[#fef2f2] text-[#991b1b] ring-1 ring-[#991b1b]/15',
  },
  IN_REVIEW: {
    label: 'Ditinjau',
    dotClass: 'bg-[#d97706]',
    badgeClass: 'bg-[#fffbeb] text-[#92400e] ring-1 ring-[#b45309]/15',
  },
  RESOLVED: {
    label: 'Selesai',
    dotClass: 'bg-[#15803d]',
    badgeClass: 'bg-[#f0fdf4] text-[#166534] ring-1 ring-[#166534]/15',
  },
  CLOSED: {
    label: 'Ditutup',
    dotClass: 'bg-[#78716c]',
    badgeClass: 'bg-[#f5f3ef] text-[#57534e] ring-1 ring-[#1c1917]/10',
  },
};

export const COMPLAINT_CATEGORY_META: Readonly<
  Record<ComplaintCategoryValue, { readonly label: string }>
> = {
  DELIVERY: { label: 'Pengiriman' },
  FOOD_QUALITY: { label: 'Kualitas Makanan' },
  PAYMENT: { label: 'Pembayaran' },
  GENERAL: { label: 'Umum' },
};

export async function listAdminComplaints(
  params: ListAdminComplaintsParams = {},
): Promise<ListAdminComplaintsResult> {
  const query: Record<string, string> = {};
  if (params.status) query.status = params.status;
  if (params.category) query.category = params.category;
  if (params.needsAttention !== undefined) {
    query.needsAttention = params.needsAttention ? 'true' : 'false';
  }
  if (params.includeSynthetic !== undefined) {
    query.includeSynthetic = params.includeSynthetic ? 'true' : 'false';
  }
  if (params.search?.trim()) {
    query.search = params.search.trim();
  }
  if (params.page !== undefined) query.page = String(params.page);
  if (params.limit !== undefined) query.limit = String(params.limit);

  const response = await apiClient.get<
    ApiSuccess<{
      readonly items: readonly AdminComplaintTicketDto[];
      readonly counts: AdminComplaintCountsDto;
    }>
  >('/v1/complaints', { params: query });

  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? 20,
    total: response.data.data.items.length,
    totalPages: 1,
  };

  return {
    items: response.data.data.items,
    counts: response.data.data.counts,
    pagination,
  };
}

export async function updateAdminComplaint(
  id: string,
  payload: Readonly<{
    status?: ComplaintStatusValue;
    needsAttention?: boolean;
  }>,
): Promise<AdminComplaintTicketDto> {
  const response = await apiClient.patch<ApiSuccess<AdminComplaintTicketDto>>(
    `/v1/complaints/${encodeURIComponent(id)}`,
    payload,
  );
  return response.data.data;
}
