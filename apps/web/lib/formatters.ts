export type OrderStatus =
  'DRAFT' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED' | 'CANCELLED';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type PaymentType = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export const MIN_DP_RATIO = 0.6;

export const MENU_CATEGORIES = ['Nasi Box', 'Prasmanan', 'Snack Box'] as const;

export const BASE_UNIT_OPTIONS = [
  'gram',
  'ml',
  'butir',
  'lembar',
  'ikat',
  'pcs',
  'siung',
  'sdt',
  'sdm',
] as const;

export const SHOPPING_UNIT_OPTIONS = [
  'kg',
  'liter',
  'pack',
  'ikat',
  'butir',
  'lembar',
  'pcs',
] as const;

export interface StatusMeta {
  readonly label: string;
  readonly shortLabel: string;
  readonly tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
  readonly dotClass: string;
  readonly textClass: string;
}

export const ORDER_STATUS_META: Readonly<Record<OrderStatus, StatusMeta>> = {
  DRAFT: {
    label: 'Menunggu DP',
    shortLabel: 'Menunggu DP',
    tone: 'warning',
    dotClass: 'bg-[#82827c] ring-2 ring-[#f1f0ef]',
    textClass: 'text-[#63635e]',
  },
  CONFIRMED: {
    label: 'Pesanan Dikonfirmasi',
    shortLabel: 'Dikonfirmasi',
    tone: 'info',
    dotClass: 'bg-[#1d4ed8] ring-2 ring-[#dbeafe]',
    textClass: 'text-[#1e40af]',
  },
  IN_PREPARATION: {
    label: 'Sedang Dimasak di Dapur',
    shortLabel: 'Sedang Masak',
    tone: 'warning',
    dotClass: 'bg-[#d97706] ring-2 ring-[#fef3c7]',
    textClass: 'text-[#92400e]',
  },
  READY: {
    label: 'Matang · Siap Diantar',
    shortLabel: 'Siap Antar',
    tone: 'success',
    dotClass: 'bg-[#166534] ring-2 ring-[#dcfce7]',
    textClass: 'text-[#166534]',
  },
  DELIVERED: {
    label: 'Selesai Terkirim',
    shortLabel: 'Terkirim',
    tone: 'neutral',
    dotClass: 'bg-[#21201c] ring-2 ring-[#e7e5e4]',
    textClass: 'text-[#21201c]',
  },
  CANCELLED: {
    label: 'Dibatalkan',
    shortLabel: 'Dibatalkan',
    tone: 'danger',
    dotClass: 'bg-[#b91c1c] ring-2 ring-[#fee2e2]',
    textClass: 'text-[#991b1b]',
  },
};

export const PAYMENT_STATUS_META: Readonly<
  Record<
    PaymentStatus,
    {
      readonly label: string;
      readonly dotClass: string;
      readonly textClass: string;
      readonly badgeClass: string;
    }
  >
> = {
  UNPAID: {
    label: 'Belum Bayar DP',
    dotClass: 'bg-[#b91c1c]',
    textClass: 'text-[#991b1b]',
    badgeClass: 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]',
  },
  PARTIALLY_PAID: {
    label: 'DP Sudah Masuk',
    dotClass: 'bg-[#d97706]',
    textClass: 'text-[#92400e]',
    badgeClass: 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]',
  },
  PAID: {
    label: 'Lunas 100%',
    dotClass: 'bg-[#166534]',
    textClass: 'text-[#166534]',
    badgeClass: 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]',
  },
};

export const PAYMENT_TYPE_LABEL: Readonly<Record<PaymentType, string>> = {
  DOWN_PAYMENT: 'Uang Muka (DP)',
  FINAL_PAYMENT: 'Pelunasan',
};

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'TRANSFER_BCA', label: 'Transfer Bank BCA' },
  { value: 'TRANSFER_MANDIRI', label: 'Transfer Bank Mandiri' },
  { value: 'TRANSFER_BRI', label: 'Transfer Bank BRI' },
  { value: 'TRANSFER_BANK', label: 'Transfer Bank Lainnya' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'EWALLET', label: 'E-Wallet' },
  { value: 'CASH', label: 'Tunai (Cash)' },
] as const;

export function getPaymentMethodLabel(method: string): string {
  const found = PAYMENT_METHOD_OPTIONS.find((item) => item.value === method);
  if (found) {
    return found.label;
  }
  return method.replaceAll('_', ' ');
}

export interface OrderTransitionAction {
  readonly nextStatus: OrderStatus;
  readonly label: string;
  readonly variant: 'primary' | 'success' | 'dark' | 'danger';
  readonly requiresConfirm?: boolean;
}

export const ORDER_TRANSITION_ACTIONS: Readonly<
  Record<OrderStatus, readonly OrderTransitionAction[]>
> = {
  DRAFT: [
    { nextStatus: 'CONFIRMED', label: 'Konfirmasi Pesanan', variant: 'primary' },
    {
      nextStatus: 'CANCELLED',
      label: 'Batalkan',
      variant: 'danger',
      requiresConfirm: true,
    },
  ],
  CONFIRMED: [
    { nextStatus: 'IN_PREPARATION', label: 'Mulai Masak', variant: 'primary' },
    {
      nextStatus: 'CANCELLED',
      label: 'Batalkan',
      variant: 'danger',
      requiresConfirm: true,
    },
  ],
  IN_PREPARATION: [
    { nextStatus: 'READY', label: 'Tandai Siap Diantar', variant: 'success' },
    {
      nextStatus: 'CANCELLED',
      label: 'Batalkan',
      variant: 'danger',
      requiresConfirm: true,
    },
  ],
  READY: [
    { nextStatus: 'DELIVERED', label: 'Tandai Sudah Terkirim', variant: 'dark' },
    {
      nextStatus: 'CANCELLED',
      label: 'Batalkan',
      variant: 'danger',
      requiresConfirm: true,
    },
  ],
  DELIVERED: [],
  CANCELLED: [],
};

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const BULAN_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) {
    return 'Rp 0';
  }
  const safeAmount = Math.max(0, Math.round(amount));
  return `Rp ${safeAmount.toLocaleString('id-ID')}`;
}

export function formatQuantity(amount: number): string {
  if (!Number.isFinite(amount)) {
    return '0';
  }
  if (Number.isInteger(amount)) {
    return amount.toLocaleString('id-ID');
  }
  return amount.toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

export function calculateMinimumDp(totalAmount: number, ratio = MIN_DP_RATIO): number {
  if (!Number.isFinite(totalAmount) || !Number.isFinite(ratio) || totalAmount <= 0 || ratio <= 0) {
    return 0;
  }
  return Math.ceil(totalAmount * ratio);
}

export function formatDateOnlyWib(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function addDaysToDateOnly(dateOnly: string, days: number): string {
  const match = DATE_ONLY_REGEX.exec(dateOnly);
  if (!match) {
    return dateOnly;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractWibDateOnly(dateInput: string): string {
  const trimmed = dateInput.trim();
  if (DATE_ONLY_REGEX.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return formatDateOnlyWib(parsed);
}

export function buildWibIsoDateTime(dateOnly: string, timeHHmm: string): string {
  const trimmedDate = dateOnly.trim();
  const trimmedTime = timeHHmm.trim();
  if (!DATE_ONLY_REGEX.test(trimmedDate) || !TIME_HHMM_REGEX.test(trimmedTime)) {
    return '';
  }
  return `${trimmedDate}T${trimmedTime}:00+07:00`;
}

export function formatTanggalIndonesia(dateInput: string): string {
  const trimmed = dateInput.trim();
  if (!trimmed) {
    return '-';
  }

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (Number.isNaN(utcDate.getTime())) {
      return trimmed;
    }
    const hari = HARI_ID[utcDate.getUTCDay()];
    const bulan = BULAN_SHORT_ID[month - 1];
    if (!hari || !bulan) {
      return trimmed;
    }
    return `${hari}, ${day} ${bulan} ${year}`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  const wibDateOnly = formatDateOnlyWib(parsed);
  return formatTanggalIndonesia(wibDateOnly);
}

export function formatTanggalWaktuIndonesia(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '-';
  }
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
  return `${formatted} WIB`;
}

export function formatEventTimeWib(eventTime: string): string {
  const trimmed = eventTime.trim();
  if (!trimmed) {
    return '-';
  }
  return trimmed.toUpperCase().includes('WIB') ? trimmed : `${trimmed} WIB`;
}
