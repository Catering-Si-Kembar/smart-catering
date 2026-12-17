'use client';

import * as React from 'react';
import { FileSpreadsheet, FileUp } from 'lucide-react';
import { normalizeApiError } from '@/lib/api/client';
import {
  ANALYTICS_UPLOAD_ACCEPT,
  ANALYTICS_UPLOAD_TEMPLATE_URL,
  formatAnalyticsUploadError,
  uploadAnalyticsData,
  validateAnalyticsUploadFile,
  type AnalyticsUploadResultDto,
} from '@/lib/api/analytics';
import { formatRupiah } from '@/lib/formatters';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';

const NUMBER_FORMATTER = new Intl.NumberFormat('id-ID');

function formatDateLabel(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-');
  return `${day}/${month}/${year}`;
}

export interface AnalyticsUploadCardProps {
  /** Called after a successful import so the page can reload the KPIs. */
  readonly onImported: (result: AnalyticsUploadResultDto) => void;
  /** Whether the dashboard currently includes simulation data. */
  readonly includeSynthetic: boolean;
}

/**
 * "Rekap pesanan" upload for /analitik. All or nothing on the server: a file
 * with any bad row changes nothing, and the 422 detail names each row.
 */
export function AnalyticsUploadCard(props: AnalyticsUploadCardProps) {
  const { onImported, includeSynthetic } = props;
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [isSynthetic, setIsSynthetic] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AnalyticsUploadResultDto | null>(null);

  const resetInput = () => {
    setFile(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setResult(null);
    setFile(selected);
    setError(selected ? validateAnalyticsUploadFile(selected) : null);
  };

  const handleUpload = async () => {
    const validationError = validateAnalyticsUploadFile(file);
    if (validationError || !file) {
      setError(validationError);
      return;
    }
    setIsUploading(true);
    setError(null);
    setResult(null);
    try {
      const imported = await uploadAnalyticsData(file, { isSynthetic });
      setResult(imported);
      resetInput();
      onImported(imported);
    } catch (caught) {
      setError(formatAnalyticsUploadError(normalizeApiError(caught, '/api/v1/analytics/upload')));
    } finally {
      setIsUploading(false);
    }
  };

  const hiddenBySyntheticFilter = result?.isSynthetic === true && !includeSynthetic;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden="true" />
          Unggah Rekap Pesanan
        </CardTitle>
        <CardDescription>
          Tambahkan pesanan lama dari Excel atau CSV agar ikut terhitung di laporan. Satu baris
          untuk satu menu dalam satu pesanan.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <ol className="list-decimal space-y-1.5 pl-5 text-base text-muted-foreground">
          <li>
            Unduh{' '}
            <a
              href={ANALYTICS_UPLOAD_TEMPLATE_URL}
              download
              className="inline-flex min-h-[44px] items-center font-semibold text-primary underline underline-offset-4"
            >
              template rekap pesanan (.csv)
            </a>{' '}
            lalu isi di Excel atau Google Sheets.
          </li>
          <li>Tulis nama menu persis seperti di daftar menu. Hapus baris contoh.</li>
          <li>Simpan sebagai .csv atau .xlsx (maksimal 4 MB), lalu unggah di sini.</li>
        </ol>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-2 text-sm font-bold text-foreground">
            Pilih file
            <input
              ref={inputRef}
              type="file"
              accept={ANALYTICS_UPLOAD_ACCEPT}
              onChange={handleFileChange}
              disabled={isUploading}
              className="block w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2.5 text-base font-normal text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground"
            />
          </label>
          <Button
            type="button"
            size="lg"
            disabled={!file || isUploading}
            onClick={() => void handleUpload()}
          >
            <FileUp className="h-5 w-5" aria-hidden="true" />
            {isUploading ? 'Mengunggah...' : 'Unggah File'}
          </Button>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-base text-foreground">
          <input
            type="checkbox"
            checked={isSynthetic}
            onChange={(event) => setIsSynthetic(event.target.checked)}
            disabled={isUploading}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#9e1b32]"
          />
          <span>
            Tandai sebagai data simulasi
            <span className="block text-sm text-muted-foreground">
              Centang jika isi file bukan pesanan sungguhan (misalnya data latihan).
            </span>
          </span>
        </label>

        {isUploading ? (
          <StatusBanner
            tone="loading"
            title="Sedang memeriksa dan menyimpan file"
            detail="Semua baris diperiksa dulu. Jika ada yang salah, tidak ada data yang disimpan."
          />
        ) : null}

        {error ? (
          <StatusBanner
            tone="error"
            title="File belum bisa diimpor"
            detail={error}
            actionLabel="Tutup"
            onAction={() => setError(null)}
          />
        ) : null}

        {result ? (
          <StatusBanner
            tone="success"
            title={`${NUMBER_FORMATTER.format(result.ordersCreated)} pesanan berhasil ditambahkan`}
            detail={[
              `Dari "${result.fileName}": ${NUMBER_FORMATTER.format(result.rowsRead)} baris, ${NUMBER_FORMATTER.format(result.totalPortions)} porsi, total ${formatRupiah(result.totalAmount)}.`,
              `Tanggal acara ${formatDateLabel(result.eventDateRange.from)} s.d. ${formatDateLabel(result.eventDateRange.to)}.`,
              result.isSynthetic ? 'Ditandai sebagai data simulasi.' : '',
              hiddenBySyntheticFilter
                ? 'Centang "Sertakan data simulasi" di atas untuk melihatnya di laporan.'
                : 'Pilih periode yang mencakup tanggal tersebut untuk melihatnya di laporan.',
            ]
              .filter(Boolean)
              .join(' ')}
            actionLabel="Tutup"
            onAction={() => setResult(null)}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
