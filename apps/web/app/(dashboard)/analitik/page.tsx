'use client';

import { useState } from 'react';
import { BarChart3, Download, TrendingUp, UtensilsCrossed } from 'lucide-react';
import { formatRupiah } from '@/lib/mock-data';
import { useSession } from '@/components/shell/session-context';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';

type PeriodKey = '7d' | '30d';

const PERIOD_DATA: Record<
  PeriodKey,
  {
    readonly label: string;
    readonly revenue: number;
    readonly portions: number;
    readonly positiveSentimentPct: number;
    readonly forecastNextWeek: number;
    readonly isSynthetic: true;
  }
> = {
  '7d': {
    label: '7 Hari Terakhir',
    revenue: 8_750_000,
    portions: 320,
    positiveSentimentPct: 86,
    forecastNextWeek: 350,
    isSynthetic: true,
  },
  '30d': {
    label: '30 Hari Terakhir',
    revenue: 34_200_000,
    portions: 1_240,
    positiveSentimentPct: 84,
    forecastNextWeek: 380,
    isSynthetic: true,
  },
};

export default function AnalyticsPage() {
  const { role } = useSession();
  const [period, setPeriod] = useState<PeriodKey>('7d');
  const [downloadNotice, setDownloadNotice] = useState(false);

  if (role !== 'ADMIN') {
    return <RestrictedNotice featureName="Dasbor Analitik Bisnis" />;
  }

  const metrics = PERIOD_DATA[period];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            Dasbor Analitik & Prediksi Permintaan
          </h1>
          <p className="text-base text-slate-700">
            Khusus Pengelola (ADMIN). Pantau ringkasan KPI, proyeksi permintaan menu, dan tren
            kepuasan pelanggan secara berkala.
          </p>
        </div>
        <Button type="button" size="lg" onClick={() => setDownloadNotice(true)} className="gap-2">
          <Download className="h-5 w-5" aria-hidden="true" />
          Unduh Laporan PDF
        </Button>
      </div>

      {downloadNotice ? (
        <StatusBanner
          tone="success"
          title={`Laporan Analitik ${metrics.label} Siap Diunduh`}
          detail={`Ringkasan performa penjualan dan proyeksi pesanan untuk ${metrics.label} siap diekspor ke format PDF.`}
          actionLabel="Tutup"
          onAction={() => setDownloadNotice(false)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter periode">
        <Button
          type="button"
          variant={period === '7d' ? 'default' : 'outline'}
          onClick={() => setPeriod('7d')}
        >
          7 Hari Terakhir
        </Button>
        <Button
          type="button"
          variant={period === '30d' ? 'default' : 'outline'}
          onClick={() => setPeriod('30d')}
        >
          30 Hari Terakhir
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-[#dad9d6] bg-white shadow-xs">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#82827c]">
                Estimasi Omzet
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#fbcc04]/20 text-[#21201c]">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-3">
              <span className="text-2xl font-extrabold tabular-nums tracking-tight text-[#21201c]">
                {formatRupiah(metrics.revenue)}
              </span>
            </div>
            <p className="mt-2 text-xs text-[#82827c]">{metrics.label}</p>
          </CardContent>
        </Card>

        <Card className="border-[#dad9d6] bg-white shadow-xs">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#82827c]">
                Porsi Terjual
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#ecfdf5] text-[#166534]">
                <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold tabular-nums tracking-tight text-[#21201c]">
                {metrics.portions.toLocaleString('id-ID')}
              </span>
              <span className="text-sm font-semibold text-[#63635e]">Box</span>
            </div>
            <p className="mt-2 text-xs text-[#82827c]">Dominan Ayam Lengkuas</p>
          </CardContent>
        </Card>

        <Card className="border-[#dad9d6] bg-white shadow-xs">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#82827c]">
                Prediksi Depan
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#fdf2f4] text-[#9e1b32]">
                <TrendingUp className="h-5 w-5 text-[#9e1b32]" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold tabular-nums tracking-tight text-[#9e1b32]">
                {metrics.forecastNextWeek}
              </span>
              <span className="text-sm font-semibold text-[#63635e]">Box</span>
            </div>
            <p className="mt-2 text-xs text-[#82827c]">Proyeksi pesanan minggu depan</p>
          </CardContent>
        </Card>

        <Card className="border-[#dad9d6] bg-white shadow-xs">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#82827c]">
                Sentimen Positif
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f5eff8] text-[#5c3271]">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-3">
              <span className="text-2xl font-extrabold tabular-nums tracking-tight text-[#21201c]">
                {metrics.positiveSentimentPct}%
              </span>
            </div>
            <p className="mt-2 text-xs text-[#82827c]">Berdasarkan survei pelanggan</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-[#dad9d6]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg text-slate-950">
            <BarChart3 className="h-5 w-5 text-[#5c3271]" aria-hidden="true" />
            Ringkasan Analisis & Rekomendasi Operasional
          </CardTitle>
          <CardDescription className="text-sm text-slate-700">
            Rangkuman operasional mingguan untuk panduan belanja bahan baku dan efisiensi dapur.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-base leading-relaxed text-slate-800">
          <p>
            • Permintaan tertinggi diproyeksikan pada hari Jumat - Sabtu untuk paket Nasi Box Ayam
            Goreng Lengkuas (estimasi 220 box).
          </p>
          <p>
            • Saran persiapan bahan utama minggu depan: Beras Putih ±52,5 kg dan Ayam Potong ±27,5
            kg.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
