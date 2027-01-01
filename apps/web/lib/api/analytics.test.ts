import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAnalyticsQueryParams,
  fetchAnalyticsOverview,
  formatInsightLatency,
  generateAnalyticsInsight,
  parseInsightBullet,
  resolveAnalyticsGroupBy,
  resolveAnalyticsPeriod,
  ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
  ANALYTICS_UPLOAD_FIELD,
  MAX_ANALYTICS_UPLOAD_BYTES,
  buildAnalyticsReportFallbackFilename,
  fetchAnalyticsReportPdf,
  formatAnalyticsUploadError,
  uploadAnalyticsData,
  validateAnalyticsUploadFile,
} from './analytics';
import { apiClient } from './client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('analytics API client (FS-12)', () => {
  it('validates file presence, extension, emptiness, and size before upload', () => {
    expect(validateAnalyticsUploadFile(null)).toContain('Pilih berkas');
    expect(validateAnalyticsUploadFile({ name: 'data.pdf', size: 10 })).toContain(
      'Format berkas tidak didukung',
    );
    expect(validateAnalyticsUploadFile({ name: 'data.csv', size: 0 })).toContain('Berkas kosong');
    expect(
      validateAnalyticsUploadFile({ name: 'data.xlsx', size: MAX_ANALYTICS_UPLOAD_BYTES + 1 }),
    ).toContain('melebihi 4 MB');
    expect(validateAnalyticsUploadFile({ name: 'Penjualan.CSV', size: 120 })).toBeNull();
    expect(
      validateAnalyticsUploadFile({ name: 'rekap.xlsx', size: MAX_ANALYTICS_UPLOAD_BYTES }),
    ).toBeNull();
  });

  it('uploads the file as multipart FormData without forcing a JSON content type', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { data: { ordersCreated: 2 }, meta: { requestId: 'req-1' } },
    });
    const file = new File(['tanggal,menu,porsi\n'], 'penjualan.csv', { type: 'text/csv' });

    const result = await uploadAnalyticsData(file);

    expect(result).toEqual({ ordersCreated: 2 });
    const [url, body, config] = postSpy.mock.calls[0]!;
    expect(url).toBe('/v1/analytics/upload');
    expect(body).toBeInstanceOf(FormData);
    const sent = (body as FormData).get(ANALYTICS_UPLOAD_FIELD) as File;
    expect(sent.name).toBe('penjualan.csv');
    expect((body as FormData).get('isSynthetic')).toBe('false');
    expect(config).toEqual({ timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS });
  });

  it('sends the synthetic flag when the admin marks the file as simulation data', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { data: {}, meta: { requestId: 'req-2' } },
    });
    await uploadAnalyticsData(new File(['a'], 'rekap.xlsx'), { isSynthetic: true });
    expect((postSpy.mock.calls[0]![1] as FormData).get('isSynthetic')).toBe('true');
  });

  it('shows the row-level 422 detail and falls back to the generic messages', () => {
    const base = {
      type: 'about:blank' as const,
      title: 'Unprocessable Content',
      instance: '/api/v1/analytics/upload',
      requestId: 'req-3',
    };
    expect(
      formatAnalyticsUploadError({
        ...base,
        status: 422,
        detail: 'File tidak diimpor. Baris 3: porsi harus lebih dari 0.',
        errors: [{ path: 'rows[3].porsi', code: 'invalid_value', message: 'Invalid value' }],
      }),
    ).toBe('File tidak diimpor. Baris 3: porsi harus lebih dari 0.');
    expect(formatAnalyticsUploadError({ ...base, status: 403, detail: 'x' })).toContain(
      'tidak memiliki izin',
    );
  });

  it('refuses to send an invalid file', async () => {
    const postSpy = vi.spyOn(apiClient, 'post');
    await expect(uploadAnalyticsData(new File(['x'], 'laporan.pdf'))).rejects.toThrow(
      'Format berkas tidak didukung',
    );
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('downloads the PDF report as a blob with the server filename or a dated fallback', async () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: pdf,
        headers: { 'content-disposition': 'attachment; filename="laporan-desember.pdf"' },
      })
      .mockResolvedValueOnce({ data: pdf, headers: {} });

    const named = await fetchAnalyticsReportPdf({ dateFrom: '2026-12-01', dateTo: '2026-12-13' });
    expect(named.filename).toBe('laporan-desember.pdf');
    expect(named.blob).toBe(pdf);
    expect(getSpy).toHaveBeenNthCalledWith(1, '/v1/analytics/report/pdf', {
      params: { dateFrom: '2026-12-01', dateTo: '2026-12-13' },
      responseType: 'blob',
      timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
      headers: { Accept: 'application/pdf, application/problem+json' },
    });

    const fallback = await fetchAnalyticsReportPdf({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-13',
    });
    expect(fallback.filename).toBe('laporan-analitik-2026-12-01_sd_2026-12-13.pdf');
    expect(buildAnalyticsReportFallbackFilename()).toBe('laporan-analitik.pdf');
  });
});

describe('analytics overview & insight client (FS-12)', () => {
  it('resolves period presets to whole calendar months, across year boundaries', () => {
    expect(resolveAnalyticsPeriod('this-month', '2026-12-13')).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    });
    expect(resolveAnalyticsPeriod('last-month', '2027-01-05')).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    });
    expect(resolveAnalyticsPeriod('last-3-months', '2027-02-10')).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2027-02-28',
    });
    expect(resolveAnalyticsPeriod('all', '2026-12-13')).toEqual({});
    expect(resolveAnalyticsPeriod('today', '2026-12-13')).toEqual({
      dateFrom: '2026-12-13',
      dateTo: '2026-12-13',
    });
    expect(resolveAnalyticsPeriod('this-week', '2026-12-13')).toEqual({
      dateFrom: '2026-12-07',
      dateTo: '2026-12-13',
    });
    expect(resolveAnalyticsPeriod('this-week', '2026-12-09')).toEqual({
      dateFrom: '2026-12-07',
      dateTo: '2026-12-13',
    });
  });

  it('maps daily presets to day-level trends and leaves longer periods on monthly buckets', () => {
    expect(resolveAnalyticsGroupBy('today')).toBe('day');
    expect(resolveAnalyticsGroupBy('this-week')).toBe('day');
    expect(resolveAnalyticsGroupBy('this-month')).toBeUndefined();
    expect(resolveAnalyticsGroupBy('all')).toBeUndefined();
  });

  it('sends only the filters that are set', () => {
    expect(buildAnalyticsQueryParams()).toEqual({});
    expect(
      buildAnalyticsQueryParams({
        dateFrom: '2026-12-01',
        dateTo: '2026-12-31',
        includeSynthetic: false,
        paymentStatus: 'PAID',
        status: 'DELIVERED',
        includeInsight: false,
      }),
    ).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      paymentStatus: 'PAID',
      status: 'DELIVERED',
      includeInsight: 'false',
    });
    expect(buildAnalyticsQueryParams({ includeSynthetic: true })).toEqual({
      includeSynthetic: 'true',
    });
    expect(buildAnalyticsQueryParams({ groupBy: 'week' })).toEqual({ groupBy: 'week' });
  });

  it('fetches the overview and requests the insight with the long timeout', async () => {
    const overview = { kpis: { totalOrders: 3 } };
    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: { data: overview, meta: { requestId: 'r1' } } });
    await expect(
      fetchAnalyticsOverview({ dateFrom: '2026-12-01', dateTo: '2026-12-31' }),
    ).resolves.toBe(overview);
    expect(getSpy).toHaveBeenCalledWith('/v1/analytics/overview', {
      params: { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
    });

    const result = { request: {}, insight: { executive_summary: 'Ringkas', is_fallback: true } };
    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: { data: result, meta: { requestId: 'r2' } } });
    await expect(
      generateAnalyticsInsight({ dateFrom: '2026-12-01', includeSynthetic: true }),
    ).resolves.toBe(result);
    expect(postSpy).toHaveBeenCalledWith(
      '/v1/analytics/insights',
      { dateFrom: '2026-12-01', includeSynthetic: true },
      { timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS },
    );
  });

  it('parses structured Label: Body insight bullets and formats latency cleanly', () => {
    expect(parseInsightBullet('Keuangan & DP: Follow up H-1 untuk 3 invoice belum lunas.')).toEqual(
      {
        label: 'Keuangan & DP',
        body: 'Follow up H-1 untuk 3 invoice belum lunas.',
      },
    );
    expect(parseInsightBullet('Total omzet mencapai Rp24.500.000 pada pukul 10:00.')).toEqual({
      label: null,
      body: 'Total omzet mencapai Rp24.500.000 pada pukul 10:00.',
    });
    expect(formatInsightLatency(450)).toBe('450 md');
    expect(formatInsightLatency(3240)).toContain('dtk');
    expect(formatInsightLatency(-1)).toBeNull();
  });
});
