import PDFDocument from 'pdfkit';
import type { InsightGenerateData } from '@smart-catering/types';
import { resolveBusinessLogoPath } from '../../lib/pdf-logo.js';
import type { AnalyticsOverviewDto, SentimentGroupDto, TopMenuDto } from './types.js';

const BUSINESS_NAME = 'Catering Si Kembar';
const INK = '#111827';
const MUTED = '#4B5563';
const RULE = '#D1D5DB';
const ACCENT = '#9E1B32';

export interface AnalyticsReportInput {
  readonly overview: AnalyticsOverviewDto;
  readonly period: string;
  readonly insight: InsightGenerateData | null;
  readonly insightNotice: string | null;
  readonly generatedAt: Date;
}

export function formatRupiah(amount: number): string {
  const absolute = Math.abs(Math.trunc(amount));
  const formatted = absolute.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatNumberId(value: number, decimals = 0): string {
  const [integer, fraction] = value.toFixed(decimals).split('.');
  const grouped = (integer ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? `${grouped},${fraction}` : grouped;
}

export function formatPercent(value: number | null, decimals = 2): string {
  return value === null ? '-' : `${formatNumberId(value, decimals)}%`;
}

function formatWibTimestamp(date: Date): string {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return `${wib.slice(8, 10)}/${wib.slice(5, 7)}/${wib.slice(0, 4)} ${wib.slice(11, 16)} WIB`;
}

function describeSentiment(group: SentimentGroupDto, label: string): string {
  if (group.total === 0) return `${label}: belum ada ulasan berlabel sentimen.`;
  return `${label}: ${formatPercent(group.positiveRate, 1)} positif, ${formatPercent(group.negativeRate, 1)} negatif (n=${group.total}).`;
}

function menuLine(menu: TopMenuDto, index: number): string {
  return `${index + 1}. ${menu.menuName} - ${formatNumberId(menu.orderCount)} pesanan | ${formatNumberId(menu.portions)} box | ${formatRupiah(menu.revenue)}`;
}

export function renderAnalyticsReportPdf(input: AnalyticsReportInput): Promise<Buffer> {
  const { overview, insight } = input;
  const { kpis } = overview;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: `Laporan Analitik ${BUSINESS_NAME} - ${input.period}`,
        Author: BUSINESS_NAME,
        Subject: 'Laporan Analitik & AI Business Insight',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (error: Error) => reject(error));

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;

    const rule = () => {
      doc.moveDown(0.4);
      const y = doc.y;
      doc
        .moveTo(left, y)
        .lineTo(left + width, y)
        .lineWidth(0.8)
        .strokeColor(RULE)
        .stroke();
      doc.moveDown(0.6);
    };
    const heading = (text: string) => {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(text, left, doc.y, { width });
      doc.moveDown(0.3);
    };
    const row = (label: string, value: string) => {
      const y = doc.y;
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor(MUTED)
        .text(label, left, y, { width: width * 0.55 });
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor(INK)
        .text(value, left + width * 0.55, y, { width: width * 0.45, align: 'right' });
      doc.moveDown(0.25);
    };
    const paragraph = (text: string, color = INK) => {
      doc.font('Helvetica').fontSize(10).fillColor(color).text(text, left, doc.y, { width });
      doc.moveDown(0.2);
    };

    // Header
    const logoPath = resolveBusinessLogoPath();
    const headerTextX = logoPath ? left + 56 : left;
    const headerTextWidth = logoPath ? width - 56 : width;
    if (logoPath) {
      doc.image(logoPath, left, 46, { width: 46, height: 46 });
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor(INK)
      .text(BUSINESS_NAME, headerTextX, 48, { width: headerTextWidth });
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor(ACCENT)
      .text('Laporan Analitik Bisnis & AI Business Insight', headerTextX, doc.y, {
        width: headerTextWidth,
      });
    doc.x = left;
    if (logoPath && doc.y < 100) {
      doc.y = 100;
    }
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(MUTED)
      .text(`Periode tanggal acara: ${input.period}`, left)
      .text(`Dibuat: ${formatWibTimestamp(input.generatedAt)}`)
      .text(
        `Data simulasi: ${overview.filter.includeSynthetic ? 'disertakan' : 'tidak disertakan'}` +
          (overview.filter.status ? ` | Status pesanan: ${overview.filter.status}` : '') +
          (overview.filter.paymentStatus
            ? ` | Status bayar: ${overview.filter.paymentStatus}`
            : ''),
      );
    if (overview.dataNotice.message) {
      doc.moveDown(0.3);
      paragraph(`Catatan data: ${overview.dataNotice.message}`, ACCENT);
    }
    rule();

    // KPI #1-#4
    heading('Ringkasan KPI');
    row('Total pesanan', `${formatNumberId(kpis.totalOrders)} pesanan`);
    row('Total porsi', `${formatNumberId(kpis.totalPortions)} box`);
    row('Total omzet (nilai pesanan)', formatRupiah(kpis.revenue.orderBased));
    row('Kas masuk aktual', formatRupiah(kpis.revenue.cashCollected));
    row(
      'Rata-rata porsi per pesanan',
      `${formatNumberId(kpis.averagePortionsPerOrder.mean, 2)} box (median ${formatNumberId(kpis.averagePortionsPerOrder.median, 1)})`,
    );
    row('Pesanan selesai terkirim', `${formatNumberId(kpis.completedOrders)} pesanan`);

    // KPI #5
    heading('Menu Terfavorit');
    doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text('Berdasarkan volume porsi');
    if (kpis.topMenus.byPortionVolume.length === 0) paragraph('Belum ada data pesanan.', MUTED);
    kpis.topMenus.byPortionVolume.forEach((menu, i) => paragraph(menuLine(menu, i)));
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text('Berdasarkan frekuensi pesanan');
    if (kpis.topMenus.byOrderCount.length === 0) paragraph('Belum ada data pesanan.', MUTED);
    kpis.topMenus.byOrderCount.forEach((menu, i) => paragraph(menuLine(menu, i)));

    // KPI #6
    heading('Pembayaran & Piutang');
    row(
      'Pesanan lunas',
      `${formatNumberId(kpis.payment.paidOrders)} (${formatPercent(kpis.payment.paidOrderRate)})`,
    );
    row(
      'Pesanan belum lunas',
      `${formatNumberId(kpis.payment.partiallyPaidOrders + kpis.payment.unpaidOrders)} (${formatPercent(kpis.payment.receivableOrderRate)})`,
    );
    row('Sisa piutang', formatRupiah(kpis.payment.outstandingReceivables));
    row('Rasio pengumpulan kas', formatPercent(kpis.payment.collectionRate));
    row(
      'Pelunasan tepat waktu (H-1)',
      kpis.payment.onTimeFinalPayment.rate === null
        ? 'belum ada data tenggat'
        : `${formatPercent(kpis.payment.onTimeFinalPayment.rate)} (${kpis.payment.onTimeFinalPayment.onTime}/${kpis.payment.onTimeFinalPayment.withDueDate})`,
    );
    if (kpis.cancelledWithPayment.orders > 0) {
      paragraph(
        `Catatan: ${kpis.cancelledWithPayment.orders} pesanan dibatalkan dengan DP ${formatRupiah(kpis.cancelledWithPayment.amount)} (tidak dihitung sebagai omzet).`,
        MUTED,
      );
    }

    // Trend
    heading('Tren Bulanan (tanggal acara)');
    if (overview.trend.length === 0) paragraph('Belum ada data pesanan.', MUTED);
    for (const point of overview.trend) {
      row(
        point.period,
        `${formatNumberId(point.orders)} pesanan | ${formatNumberId(point.portions)} box | ${formatRupiah(point.revenue)}`,
      );
    }

    // KPI #7
    heading('Sentimen Pelanggan');
    paragraph(describeSentiment(overview.sentiment.primary, 'Ulasan pelanggan'));
    if (overview.sentiment.synthetic.total > 0) {
      paragraph(
        describeSentiment(overview.sentiment.synthetic, 'Data simulasi (is_synthetic = true)'),
        MUTED,
      );
    }

    // AI-06
    heading('AI Business Insight');
    if (insight) {
      if (insight.is_fallback) {
        paragraph('Ringkasan otomatis (narasi cadangan, bukan hasil model bahasa).', ACCENT);
      }
      paragraph(insight.executive_summary);
      if (insight.key_highlights.length > 0) {
        doc.moveDown(0.2);
        doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text('Sorotan utama');
        insight.key_highlights.forEach((item) => paragraph(`- ${item}`));
      }
      if (insight.operational_recommendations.length > 0) {
        doc.moveDown(0.2);
        doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text('Rekomendasi operasional');
        insight.operational_recommendations.forEach((item) => paragraph(`- ${item}`));
      }
      paragraph(`Model: ${insight.model_used}`, MUTED);
    } else {
      paragraph(input.insightNotice ?? 'Narasi AI Business Insight tidak disertakan.', MUTED);
    }

    rule();
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(MUTED)
      .text(
        'Angka dihitung sesuai kontrak KPI DS-02 (data/dictionary/kpi_definitions.md) dan merupakan hasil teramati pada data yang tersedia, bukan klaim dampak bisnis. Narasi AI adalah alat bantu dan perlu ditinjau pengelola.',
        left,
        doc.y,
        { width },
      );

    doc.end();
  });
}
