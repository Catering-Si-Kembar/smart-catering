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

export function handleUnauthorizedRedirect(
  status: number | undefined,
  requestUrl: string | undefined,
  currentPathname: string | undefined,
  redirectFn: (target: string) => void,
): boolean {
  if (status !== 401) {
    return false;
  }
  if (requestUrl && requestUrl.includes('/auth/login')) {
    return false;
  }
  if (currentPathname === '/login') {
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
  name: 'Nama lengkap',
  role: 'Peran akun',
  whatsappNumber: 'Nomor WhatsApp',
  isActive: 'Status aktif',
  page: 'Halaman',
  limit: 'Batas data',
};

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
    case 409:
      return 'Data bentrok dengan catatan yang sudah ada (misalnya nama pengguna sudah dipakai).';
    case 422: {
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
      return 'Beberapa data yang Anda kirimkan belum memenuhi format yang diminta.';
    }
    case 503:
    case 504:
      return 'Server sedang sibuk atau belum dapat dihubungi. Silakan coba lagi beberapa saat.';
    default:
      return 'Terjadi kendala pada sistem. Silakan coba lagi beberapa saat.';
  }
}
