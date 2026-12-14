import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAnalyticsQueryParams,
  fetchAnalyticsOverview,
  formatInsightLatency,
  generateAnalyticsInsight,
  parseInsightBullet,
  resolveAnalyticsPeriod,
  ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
  ANALYTICS_UPLOAD_FIELD,
  MAX_ANALYTICS_UPLOAD_BYTES,
  buildAnalyticsReportFallbackFilename,
  fetchAnalyticsReportPdf,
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
      data: { data: { importedRows: 2 }, meta: { requestId: 'req-1' } },
    });
    const file = new File(['tanggal,menu,porsi\n'], 'penjualan.csv', { type: 'text/csv' });

    const result = await uploadAnalyticsData(file);

    expect(result).toEqual({ importedRows: 2 });
    const [url, body, config] = postSpy.mock.calls[0]!;
    expect(url).toBe('/v1/analytics/upload');
    expect(body).toBeInstanceOf(FormData);
    const sent = (body as FormData).get(ANALYTICS_UPLOAD_FIELD) as File;
    expect(sent.name).toBe('penjualan.csv');
    expect(config).toEqual({ timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS });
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
