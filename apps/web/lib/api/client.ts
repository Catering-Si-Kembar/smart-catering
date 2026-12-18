import axios, { type AxiosInstance } from 'axios';
import type { ProblemDetails } from '@smart-catering/types';

export const apiClient: AxiosInstance = axios.create({
  baseURL: '/api',
  timeout: 10_000,
  withCredentials: true,
  headers: {
    Accept: 'application/json',
  },
});

/** Public BFF client for unauthenticated pages (e.g. /tanya) without 401 -> /login redirects. */
export const publicApiClient: AxiosInstance = axios.create({
  baseURL: '/api',
  timeout: 10_000,
  withCredentials: false,
  headers: {
    Accept: 'application/json',
  },
});

export function handleUnauthorizedRedirect(
  status: number | undefined,
  requestUrl: string | undefined,
  currentPathname: string | undefined,
  redirectFn: (target: string) => void,
): boolean {
  if (status !== 401) {
    return false;
  }
  if (requestUrl && (requestUrl.includes('/auth/login') || requestUrl.includes('/chat/external'))) {
    return false;
  }
  if (currentPathname === '/login' || currentPathname === '/tanya') {
    return false;
  }

  const nextTarget =
    currentPathname && currentPathname.startsWith('/') && currentPathname !== '/'
      ? `/login?next=${encodeURIComponent(currentPathname)}`
      : '/login';
  redirectFn(nextTarget);
  return true;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (typeof window !== 'undefined' && axios.isAxiosError(error)) {
      handleUnauthorizedRedirect(
        error.response?.status,
        error.config?.url,
        window.location.pathname,
        (target) => window.location.assign(target),
      );
    }
    return Promise.reject(error);
  },
);

export function normalizeApiError(error: unknown, fallbackInstance = '/api'): ProblemDetails {
  if (axios.isAxiosError(error) && error.response?.data) {
    const data = error.response.data as Partial<ProblemDetails>;
    if (typeof data === 'object' && data !== null && typeof data.title === 'string') {
      return {
        type: 'about:blank',
        title: data.title,
        status: typeof data.status === 'number' ? data.status : (error.response.status ?? 500),
        detail: typeof data.detail === 'string' ? data.detail : error.message,
        instance: typeof data.instance === 'string' ? data.instance : fallbackInstance,
        requestId:
          typeof data.requestId === 'string'
            ? data.requestId
            : String(error.response.headers?.['x-request-id'] || 'unknown'),
        ...(Array.isArray(data.errors) ? { errors: data.errors } : {}),
      };
    }
  }

  const isTimeout =
    axios.isAxiosError(error) &&
    !error.response &&
    (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT');

  if (isTimeout) {
    return {
      type: 'about:blank',
      title: 'Gateway Timeout',
      status: 504,
      detail: error.message || 'Request timed out',
      instance: fallbackInstance,
      requestId: 'unknown',
    };
  }

  const message = error instanceof Error ? error.message : 'An unexpected error occurred';
  return {
    type: 'about:blank',
    title: 'Internal Server Error',
    status: axios.isAxiosError(error) && error.response ? error.response.status : 500,
    detail: message,
    instance: fallbackInstance,
    requestId:
      axios.isAxiosError(error) && error.response?.headers?.['x-request-id']
        ? String(error.response.headers['x-request-id'])
        : 'unknown',
  };
}

const FIELD_LABEL_ID: Record<string, string> = {
  username: 'Nama pengguna',
  password: 'Kata sandi',
  name: 'Nama',
  role: 'Peran akun',
  whatsappNumber: 'Nomor WhatsApp',
  isActive: 'Status aktif',
  page: 'Halaman',
  limit: 'Batas data',
  category: 'Kategori menu',
  price: 'Harga resmi',
  description: 'Deskripsi',
  items: 'Daftar item',
  menuId: 'Pilihan menu',
  portion: 'Jumlah porsi',
  ingredientId: 'Bahan baku',
  ingredientName: 'Nama bahan baku',
  quantityPerPortion: 'Takaran per porsi',
  baseUnit: 'Satuan dasar',
  shoppingUnit: 'Satuan belanja',
  conversionFactor: 'Faktor konversi',
  customerName: 'Nama pemesan',
  customerPhone: 'Nomor telepon',
  eventDate: 'Tanggal acara',
  eventTime: 'Jam pengantaran',
  deliveryAddress: 'Alamat pengantaran',
  notes: 'Catatan',
  status: 'Status pesanan',
  reason: 'Alasan',
  allowWithoutDp: 'Konfirmasi tanpa DP',
  dateFrom: 'Tanggal mulai',
  dateTo: 'Tanggal selesai',
  search: 'Kata kunci pencarian',
  orderId: 'Pesanan',
  invoiceId: 'Invoice',
  paymentType: 'Jenis pembayaran',
  amount: 'Nominal pembayaran',
  method: 'Metode pembayaran',
  paidAt: 'Tanggal pembayaran',
  receiptUrl: 'Tautan bukti bayar',
  minDpPercentage: 'Persentase DP minimal',
  dueDate: 'Jatuh tempo',
  allowBelowMinDp: 'Izin DP di bawah batas minimal',
  overrideReason: 'Alasan pengecualian DP',
  recentMenuOrders: 'Riwayat pesanan mingguan',
};

function translateDomainDetailId(status: number, detail: string): string | null {
  const lower = detail.toLowerCase();

  if (status === 409) {
    if (lower.includes('already paid') || lower.includes('paid')) {
      return 'Data bentrok: tagihan ini sudah berstatus lunas dan tidak dapat menerima pembayaran tambahan.';
    }
    if (lower.includes('disabled by configuration')) {
      return 'Konfirmasi tanpa DP tidak diaktifkan. Catat pembayaran DP minimal 60% di halaman Tagihan terlebih dahulu.';
    }
    if (lower.includes('dp') || lower.includes('down payment') || lower.includes('uang muka')) {
      return 'Pesanan belum dapat dikonfirmasi karena pembayaran DP minimal 60% belum tercatat di halaman Tagihan.';
    }
    if (
      lower.includes('transition') ||
      lower.includes('final') ||
      lower.includes('delivered') ||
      lower.includes('cancelled')
    ) {
      return 'Data bentrok: perubahan status pesanan tidak diperbolehkan pada tahap saat ini.';
    }
    if (lower.includes('draft')) {
      return 'Data bentrok: pesanan hanya dapat diubah saat masih berstatus Menunggu DP.';
    }
    if (
      lower.includes('duplicate') ||
      lower.includes('already exists') ||
      lower.includes('unique')
    ) {
      return 'Data bentrok dengan catatan yang sudah ada (misalnya nama atau kode sudah dipakai).';
    }
  }

  if (status === 422) {
    if (lower.includes('minggu unik') || lower.includes('belum cukup untuk forecasting')) {
      return detail.trim();
    }
    if (lower.includes('remaining') || lower.includes('overpay') || lower.includes('exceed')) {
      return 'Nominal pembayaran melebihi sisa tagihan yang harus dibayar.';
    }
    if (lower.includes('dp') || lower.includes('minimum')) {
      return 'Nominal DP di bawah batas minimal 60%. Gunakan nominal minimal atau sertakan alasan pengecualian Pengelola.';
    }
    if (lower.includes('past') || lower.includes('masa lalu')) {
      return 'Tanggal dan jam acara tidak boleh berada di masa lalu.';
    }
    if (lower.includes('inactive') || lower.includes('nonaktif')) {
      return 'Menu yang dipilih sedang nonaktif dan tidak dapat dipesan.';
    }
  }

  return null;
}

export function formatProblemMessageId(problem: ProblemDetails): string {
  switch (problem.status) {
    case 401:
      return problem.instance.includes('/auth/login')
        ? 'Nama pengguna atau kata sandi salah, atau akun sedang dinonaktifkan.'
        : 'Sesi masuk Anda sudah berakhir. Silakan masuk kembali.';
    case 403:
      return 'Anda tidak memiliki izin untuk mengakses atau mengubah data ini.';
    case 404:
      return 'Data yang diminta tidak ditemukan.';
    case 409: {
      const translated = translateDomainDetailId(409, problem.detail);
      if (translated) {
        return translated;
      }
      return 'Data bentrok dengan catatan yang sudah ada (misalnya nama pengguna sudah dipakai).';
    }
    case 422: {
      const lowerDetail = problem.detail.toLowerCase();
      if (
        lowerDetail.includes('minggu unik') ||
        lowerDetail.includes('belum cukup untuk forecasting')
      ) {
        return problem.detail.trim();
      }
      if (problem.errors && problem.errors.length > 0) {
        const fields = Array.from(
          new Set(
            problem.errors.map((issue) => {
              const key = issue.path.split('.').pop() ?? issue.path;
              return FIELD_LABEL_ID[key] ?? key;
            }),
          ),
        );
        return `Periksa kembali isian berikut: ${fields.join(', ')}.`;
      }
      const translated = translateDomainDetailId(422, problem.detail);
      if (translated) {
        return translated;
      }
      return 'Beberapa data yang Anda kirimkan belum memenuhi format yang diminta.';
    }
    case 429:
      return 'Terlalu banyak permintaan dalam waktu singkat. Mohon tunggu sebentar lalu coba lagi.';
    case 503:
    case 504:
      return 'Server sedang sibuk atau belum dapat dihubungi. Silakan coba lagi beberapa saat.';
    default:
      return 'Terjadi kendala pada sistem. Silakan coba lagi beberapa saat.';
  }
}
