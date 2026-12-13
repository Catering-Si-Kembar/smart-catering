import type { ApiSuccess } from '@smart-catering/types';
import { apiClient } from './client';
import { extractFilenameFromContentDisposition } from './finance';

/**
 * Client for the ADMIN analytics endpoints planned in FS-08 (#8) and used by
 * /analitik (FS-12, #52).
 *
 * Only the parts whose wire format is fixed by the #8 contract live here:
 * the multipart upload (`POST /api/v1/analytics/upload`) and the PDF report
 * download (`GET /api/v1/analytics/report/pdf`). Overview, forecast and
 * insight DTOs are added once #8 defines their response shapes.
 */

/** Multipart field name for the uploaded file. Keep in sync with the FS-08 upload handler. */
export const ANALYTICS_UPLOAD_FIELD = 'file';

export const ANALYTICS_UPLOAD_EXTENSIONS = ['.csv', '.xlsx'] as const;

/** Value for `<input type="file" accept>`. */
export const ANALYTICS_UPLOAD_ACCEPT = [
  ...ANALYTICS_UPLOAD_EXTENSIONS,
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',');

/**
 * Uploads go through the Next.js BFF. Vercel functions reject request bodies
 * above 4.5 MB, so the client stops at 4 MB to leave room for multipart overhead.
 */
export const MAX_ANALYTICS_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Uploads and report generation can be slower than the default 10 s client timeout. */
export const ANALYTICS_LONG_REQUEST_TIMEOUT_MS = 60_000;

export interface AnalyticsUploadFileLike {
  readonly name: string;
  readonly size: number;
}

/**
 * Validates a file before upload. Returns an Indonesian message for the UI,
 * or null when the file can be sent. The server still validates columns and
 * answers 422 (RFC 9457) for schema errors.
 */
export function validateAnalyticsUploadFile(file: AnalyticsUploadFileLike | null): string | null {
  if (!file) {
    return 'Pilih berkas .csv atau .xlsx terlebih dahulu.';
  }
  const lowerName = file.name.trim().toLowerCase();
  if (!ANALYTICS_UPLOAD_EXTENSIONS.some((extension) => lowerName.endsWith(extension))) {
    return 'Format berkas tidak didukung. Gunakan berkas .csv atau .xlsx.';
  }
  if (file.size <= 0) {
    return 'Berkas kosong. Periksa kembali isi berkas sebelum diunggah.';
  }
  if (file.size > MAX_ANALYTICS_UPLOAD_BYTES) {
    return 'Ukuran berkas melebihi 4 MB. Pecah data menjadi beberapa berkas yang lebih kecil.';
  }
  return null;
}

/**
 * Sends the file as multipart/form-data. The browser sets the boundary, so no
 * Content-Type header is passed here. The response body is returned as-is
 * until #8 fixes the upload summary DTO.
 */
export async function uploadAnalyticsData(file: File): Promise<unknown> {
  const validationError = validateAnalyticsUploadFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const form = new FormData();
  form.append(ANALYTICS_UPLOAD_FIELD, file, file.name);

  const response = await apiClient.post<ApiSuccess<unknown>>('/v1/analytics/upload', form, {
    timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
  });
  return response.data.data;
}

export interface AnalyticsReportQuery {
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
}

export interface AnalyticsReportPdfResult {
  readonly blob: Blob;
  readonly filename: string;
}

export function buildAnalyticsReportFallbackFilename(query: AnalyticsReportQuery = {}): string {
  const range = [query.dateFrom, query.dateTo].filter(Boolean).join('_sd_');
  return range ? `laporan-analitik-${range}.pdf` : 'laporan-analitik.pdf';
}

/** Downloads the analytics + AI Business Insight PDF report. */
export async function fetchAnalyticsReportPdf(
  query: AnalyticsReportQuery = {},
): Promise<AnalyticsReportPdfResult> {
  const params: Record<string, string> = {};
  if (query.dateFrom) params.dateFrom = query.dateFrom;
  if (query.dateTo) params.dateTo = query.dateTo;

  const response = await apiClient.get<Blob>('/v1/analytics/report/pdf', {
    params,
    responseType: 'blob',
    timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
    headers: {
      Accept: 'application/pdf, application/problem+json',
    },
  });

  const disposition =
    typeof response.headers['content-disposition'] === 'string'
      ? response.headers['content-disposition']
      : undefined;

  return {
    blob: response.data,
    filename: extractFilenameFromContentDisposition(
      disposition,
      buildAnalyticsReportFallbackFilename(query),
    ),
  };
}
