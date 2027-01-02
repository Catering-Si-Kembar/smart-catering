import axios from 'axios';
import type { ApiSuccess, PaginationMeta, ProblemDetails } from '@smart-catering/types';
import type { OrderStatus, PaymentStatus, PaymentType } from '@/lib/formatters';
import { apiClient, normalizeApiError } from './client';
import type { PaginatedResult } from './menus';

export interface PaymentDto {
  readonly id: string;
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: string;
  readonly notes: string | null;
  readonly receiptUrl: string | null;
  readonly createdAt: string;
}

export interface InvoiceOrderItemDto {
  readonly id: string;
  readonly menuId: string | null;
  readonly menuName: string;
  readonly unitPrice: number;
  readonly portion: number;
  readonly subtotal: number;
  readonly notes: string | null;
}

export interface InvoiceSummaryDto {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly orderStatus: OrderStatus;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly totalDpPaid: number;
  readonly remainingBalance: number;
  readonly paymentStatus: PaymentStatus;
  readonly paymentMethods?: readonly string[];
  readonly issuedAt: string;
  readonly dueDate: string | null;
  readonly dpPaidAt: string | null;
  readonly paidOffAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InvoiceDetailDto extends InvoiceSummaryDto {
  readonly deliveryAddress: string;
  readonly orderNotes: string | null;
  readonly items: readonly InvoiceOrderItemDto[];
  readonly payments: readonly PaymentDto[];
}

export interface CreateInvoicePayload {
  readonly orderId: string;
  readonly minDpPercentage?: number;
  readonly dueDate?: string | null;
}

export interface CreatePaymentPayload {
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt?: string;
  readonly notes?: string | null;
  readonly receiptUrl?: string | null;
}

export interface RecordPaymentResultDto {
  readonly paymentId: string;
  readonly invoiceId: string;
  readonly orderId: string;
  readonly orderStatus: OrderStatus;
  readonly paymentType: PaymentType;
  readonly amountPaid: number;
  readonly totalPaid: number;
  readonly remainingBalance: number;
  readonly invoiceStatus: PaymentStatus;
  readonly dpPaidAt: string | null;
  readonly paidOffAt: string | null;
}

export const DP_PRESET_PERCENTAGES = [30, 50, 60] as const;

/** Whole-Rupiah DP suggestion for a percentage of the total, capped at the remaining balance. */
export function calculateDpPresetAmount(
  totalAmount: number,
  remainingBalance: number,
  percentage: number,
): number {
  return Math.min(remainingBalance, Math.ceil((totalAmount * percentage) / 100));
}

export interface ListInvoicesParams {
  readonly page?: number;
  readonly limit?: number;
  readonly paymentStatus?: PaymentStatus;
  readonly dateFrom?: string;
  readonly dateTo?: string;
}

export interface InvoicePdfDownloadResult {
  readonly blob: Blob;
  readonly filename: string;
}

export function extractFilenameFromContentDisposition(
  headerValue: string | undefined,
  fallbackFilename: string,
): string {
  if (!headerValue) {
    return fallbackFilename;
  }
  const utf8Match = /filename\*=UTF-8''([^;\s]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1]).replace(/[/\\]/g, '');
      if (decoded) {
        return decoded;
      }
    } catch {
      // Fallback to standard filename parsing below.
    }
  }
  const basicMatch = /filename="?([^";\n]+)"?/i.exec(headerValue);
  if (basicMatch?.[1]) {
    const cleaned = basicMatch[1].trim().replace(/[/\\]/g, '');
    if (cleaned) {
      return cleaned;
    }
  }
  return fallbackFilename;
}

export function getInvoicePdfPath(invoiceId: string): string {
  return `/api/v1/finance/invoices/${encodeURIComponent(invoiceId)}/pdf`;
}

export async function listInvoices(
  params: ListInvoicesParams = {},
): Promise<PaginatedResult<InvoiceSummaryDto>> {
  const query: Record<string, string | number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.paymentStatus) query.paymentStatus = params.paymentStatus;
  if (params.dateFrom) query.dateFrom = params.dateFrom;
  if (params.dateTo) query.dateTo = params.dateTo;

  const response = await apiClient.get<ApiSuccess<readonly InvoiceSummaryDto[]>>(
    '/v1/finance/invoices',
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

export async function getInvoiceById(invoiceId: string): Promise<InvoiceDetailDto> {
  const response = await apiClient.get<ApiSuccess<InvoiceDetailDto>>(
    `/v1/finance/invoices/${encodeURIComponent(invoiceId)}`,
  );
  return response.data.data;
}

export async function createInvoice(payload: CreateInvoicePayload): Promise<InvoiceDetailDto> {
  const body: Record<string, unknown> = {
    orderId: payload.orderId.trim(),
  };
  if (payload.minDpPercentage !== undefined) {
    body.minDpPercentage = payload.minDpPercentage;
  }
  if (payload.dueDate !== undefined) {
    body.dueDate = payload.dueDate;
  }

  const response = await apiClient.post<ApiSuccess<InvoiceDetailDto>>('/v1/finance/invoices', body);
  return response.data.data;
}

export async function recordPayment(
  payload: CreatePaymentPayload,
): Promise<RecordPaymentResultDto> {
  const body: Record<string, unknown> = {
    invoiceId: payload.invoiceId,
    paymentType: payload.paymentType,
    amount: Math.round(payload.amount),
    method: payload.method.trim(),
    notes: payload.notes?.trim() ? payload.notes.trim() : null,
  };

  if (payload.paidAt) {
    body.paidAt = payload.paidAt;
  }
  if (payload.receiptUrl !== undefined) {
    body.receiptUrl = payload.receiptUrl;
  }

  const response = await apiClient.post<ApiSuccess<RecordPaymentResultDto>>(
    '/v1/finance/payments',
    body,
  );
  return response.data.data;
}

export async function parseBlobApiError(
  error: unknown,
  fallbackInstance: string,
): Promise<ProblemDetails> {
  if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
    try {
      const text = await error.response.data.text();
      const parsed = JSON.parse(text) as Partial<ProblemDetails>;
      if (parsed && typeof parsed === 'object' && typeof parsed.title === 'string') {
        return {
          type: 'about:blank',
          title: parsed.title,
          status:
            typeof parsed.status === 'number' ? parsed.status : (error.response.status ?? 500),
          detail: typeof parsed.detail === 'string' ? parsed.detail : error.message,
          instance: typeof parsed.instance === 'string' ? parsed.instance : fallbackInstance,
          requestId:
            typeof parsed.requestId === 'string'
              ? parsed.requestId
              : String(error.response.headers?.['x-request-id'] || 'unknown'),
          ...(Array.isArray(parsed.errors) ? { errors: parsed.errors } : {}),
        };
      }
    } catch {
      // Fall through to normalizeApiError below.
    }
  }
  return normalizeApiError(error, fallbackInstance);
}

export async function fetchInvoicePdfBlob(
  invoiceId: string,
  invoiceNumber?: string,
): Promise<InvoicePdfDownloadResult> {
  const response = await apiClient.get<Blob>(
    `/v1/finance/invoices/${encodeURIComponent(invoiceId)}/pdf`,
    {
      responseType: 'blob',
      headers: {
        Accept: 'application/pdf, application/problem+json',
      },
    },
  );

  const fallbackFilename = invoiceNumber
    ? `invoice-${invoiceNumber}.pdf`
    : `invoice-${invoiceId}.pdf`;
  const disposition =
    typeof response.headers['content-disposition'] === 'string'
      ? response.headers['content-disposition']
      : undefined;

  return {
    blob: response.data,
    filename: extractFilenameFromContentDisposition(disposition, fallbackFilename),
  };
}
