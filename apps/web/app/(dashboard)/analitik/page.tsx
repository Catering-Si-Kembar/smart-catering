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
    return <RestrictedNotice featureName="Laporan & Analitik Bisnis" />;
  }

  const metrics = PERIOD_DATA[period];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Laporan & Ringkasan Usaha
          </h1>
          <p className="text-base text-muted-foreground">
            Pantau omzet, jumlah porsi terjual, dan perkiraan pesanan minggu depan.
          </p>
        </div>
        <Button type="button" size="lg" onClick={() => setDownloadNotice(true)}>
          <Download className="h-5 w-5" aria-hidden="true" />
          Unduh Laporan PDF
        </Button>
      </div>

      {downloadNotice ? (
        <StatusBanner
          tone="success"
          title={`Laporan ${metrics.label} Siap Diunduh`}
          detail={`Ringkasan penjualan dan perkiraan pesanan untuk ${metrics.label} siap disimpan dalam format PDF.`}
          actionLabel="Tutup"
          onAction={() => setDownloadNotice(false)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Pilih periode">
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

      <div className="grid gap-5 sm:grid-cols-2">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-muted-foreground">Estimasi Omzet</span>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-extrabold tabular-nums text-foreground">
              {formatRupiah(metrics.revenue)}
            </p>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">{metrics.label}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-muted-foreground">Porsi Terjual</span>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#ecfdf5] text-[#15803d]">
                <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-extrabold tabular-nums text-foreground">
              {metrics.portions.toLocaleString('id-ID')}{' '}
              <span className="text-lg font-semibold text-muted-foreground">Box</span>
            </p>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Terlaris: Ayam Goreng Lengkuas
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-muted-foreground">
                Perkiraan Minggu Depan
              </span>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fef2f2] text-primary">
                <TrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-extrabold tabular-nums text-primary">
              {metrics.forecastNextWeek}{' '}
              <span className="text-lg font-semibold text-muted-foreground">Box</span>
            </p>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Estimasi total pesanan minggu depan
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-muted-foreground">
                Kepuasan Pelanggan
              </span>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-3 text-3xl font-extrabold tabular-nums text-foreground">
              {metrics.positiveSentimentPct}%
            </p>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Ulasan positif pelanggan
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Saran Persiapan Minggu Depan</CardTitle>
          <CardDescription>Panduan singkat untuk belanja bahan baku dapur.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-base leading-relaxed text-foreground">
          <p>
            • Pesanan paling ramai diperkirakan pada <strong>hari Jumat – Sabtu</strong> untuk paket
            Nasi Box Ayam Goreng Lengkuas (sekitar 220 box).
          </p>
          <p>
            • Perkiraan bahan utama yang perlu disiapkan: <strong>Beras Putih ±52,5 kg</strong> dan{' '}
            <strong>Ayam Potong ±27,5 kg</strong>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
