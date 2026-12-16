import type {
  ApiSuccess,
  NotificationChannelValue,
  NotificationStatusValue,
  NotificationTypeValue,
  PaginationMeta,
  ProcessDueRemindersRequest,
  ProcessDueRemindersSummary,
  ReminderLogDto,
  UserRole,
} from '@smart-catering/types';
import { apiClient } from './client';
import type { PaginatedResult } from './menus';

export interface ListRemindersParams {
  readonly page?: number;
  readonly limit?: number;
  readonly type?: NotificationTypeValue;
  readonly channel?: NotificationChannelValue;
  readonly status?: NotificationStatusValue;
  readonly unreadOnly?: boolean;
}

export interface MarkAllRemindersReadResult {
  readonly updated: readonly ReminderLogDto[];
  readonly failedIds: readonly string[];
}

export interface ReminderTypeMeta {
  readonly label: string;
  readonly badgeClass: string;
  readonly adminOnly: boolean;
}

export interface ReminderChannelMeta {
  readonly label: string;
  readonly badgeClass: string;
}

export interface ReminderStatusMeta {
  readonly label: string;
  readonly badgeClass: string;
}

export const REMINDER_TYPE_META: Readonly<Record<NotificationTypeValue, ReminderTypeMeta>> = {
  H_MINUS_1: {
    label: 'Jadwal H-1',
    badgeClass: 'border-[#dbeafe] bg-[#eff6ff] text-[#1e40af]',
    adminOnly: false,
  },
  SHOPPING_LIST: {
    label: 'Saran Belanja',
    badgeClass: 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]',
    adminOnly: false,
  },
  DP_REMINDER: {
    label: 'Pengingat DP',
    badgeClass: 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]',
    adminOnly: true,
  },
  WEEKLY_FINANCE_SUMMARY: {
    label: 'Ringkasan Keuangan',
    badgeClass: 'border-[#e9d5ff] bg-[#f5eff8] text-[#5c3271]',
    adminOnly: true,
  },
  COMPLAINT_ESCALATION: {
    label: 'Eskalasi Keluhan',
    badgeClass: 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]',
    adminOnly: true,
  },
  GENERAL: {
    label: 'Umum',
    badgeClass: 'border-[#dad9d6] bg-[#f1f0ef] text-[#21201c]',
    adminOnly: false,
  },
};

export const REMINDER_CHANNEL_META: Readonly<
  Record<NotificationChannelValue, ReminderChannelMeta>
> = {
  IN_APP: {
    label: 'Aplikasi',
    badgeClass: 'border-[#dad9d6] bg-white text-[#21201c]',
  },
  WHATSAPP: {
    label: 'WhatsApp',
    badgeClass: 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]',
  },
  EMAIL: {
    label: 'Email',
    badgeClass: 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]',
  },
};

export const REMINDER_STATUS_META: Readonly<Record<NotificationStatusValue, ReminderStatusMeta>> = {
  SENT: {
    label: 'Terkirim',
    badgeClass: 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]',
  },
  FAILED: {
    label: 'Gagal Kirim',
    badgeClass: 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]',
  },
  PENDING: {
    label: 'Menunggu',
    badgeClass: 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]',
  },
};

const ADMIN_REMINDER_TYPES: readonly NotificationTypeValue[] = [
  'H_MINUS_1',
  'SHOPPING_LIST',
  'DP_REMINDER',
  'WEEKLY_FINANCE_SUMMARY',
  'COMPLAINT_ESCALATION',
  'GENERAL',
];

const STAFF_REMINDER_TYPES: readonly NotificationTypeValue[] = [
  'H_MINUS_1',
  'SHOPPING_LIST',
  'GENERAL',
];

const ADMIN_REMINDER_CHANNELS: readonly NotificationChannelValue[] = [
  'IN_APP',
  'WHATSAPP',
  'EMAIL',
];
const STAFF_REMINDER_CHANNELS: readonly NotificationChannelValue[] = ['IN_APP'];

export function getAvailableReminderTypes(role: UserRole): readonly NotificationTypeValue[] {
  return role === 'ADMIN' ? ADMIN_REMINDER_TYPES : STAFF_REMINDER_TYPES;
}

export function getAvailableReminderChannels(role: UserRole): readonly NotificationChannelValue[] {
  return role === 'ADMIN' ? ADMIN_REMINDER_CHANNELS : STAFF_REMINDER_CHANNELS;
}

export function countUnreadReminders(items: readonly ReminderLogDto[]): number {
  return items.reduce((sum, item) => sum + (item.isRead ? 0 : 1), 0);
}

export function countFailedReminders(items: readonly ReminderLogDto[]): number {
  return items.reduce((sum, item) => sum + (item.status === 'FAILED' ? 1 : 0), 0);
}

export function applyReadReminderUpdates(
  items: readonly ReminderLogDto[],
  updates: readonly ReminderLogDto[],
): readonly ReminderLogDto[] {
  if (updates.length === 0) {
    return items;
  }
  const byId = new Map(updates.map((entry) => [entry.id, entry]));
  return items.map((item) => byId.get(item.id) ?? item);
}

export function formatProcessDueSummaryMessage(summary: ProcessDueRemindersSummary): string {
  const { sent, retriedSent, failed, skippedMaxRetries } = summary.counts;
  const delivered = sent + retriedSent;

  if (summary.retryFailedOnly) {
    if (retriedSent === 0 && failed === 0) {
      if (skippedMaxRetries > 0) {
        return `Tidak ada notifikasi gagal yang dapat dikirim ulang (${skippedMaxRetries} sudah mencapai batas maksimal percobaan).`;
      }
      return 'Tidak ada notifikasi gagal yang perlu dikirim ulang saat ini.';
    }
    const parts: string[] = [];
    if (retriedSent > 0) {
      parts.push(`${retriedSent} notifikasi berhasil dikirim ulang`);
    }
    if (failed > 0) {
      parts.push(`${failed} masih gagal`);
    }
    if (skippedMaxRetries > 0) {
      parts.push(`${skippedMaxRetries} melewati batas percobaan`);
    }
    return `Hasil kirim ulang: ${parts.join(', ')}.`;
  }

  if (delivered === 0 && failed === 0) {
    return `Pemeriksaan selesai untuk tanggal ${summary.referenceDate}. Tidak ada pengingat baru yang perlu dikirim.`;
  }

  const parts: string[] = [];
  if (sent > 0) {
    parts.push(`${sent} pengingat baru terkirim`);
  }
  if (retriedSent > 0) {
    parts.push(`${retriedSent} pengingat gagal berhasil dikirim ulang`);
  }
  if (failed > 0) {
    parts.push(`${failed} pengiriman gagal`);
  }
  return `Proses pengingat (${summary.referenceDate}): ${parts.join(', ')}.`;
}

export async function listReminders(
  params: ListRemindersParams = {},
): Promise<PaginatedResult<ReminderLogDto>> {
  const query: Record<string, string | number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.type) query.type = params.type;
  if (params.channel) query.channel = params.channel;
  if (params.status) query.status = params.status;
  if (params.unreadOnly !== undefined) {
    query.unreadOnly = String(params.unreadOnly);
  }

  const response = await apiClient.get<ApiSuccess<readonly ReminderLogDto[]>>('/v1/reminders', {
    params: query,
  });

  const items = response.data.data;
  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? Math.max(items.length, 1),
    total: items.length,
    totalPages: 1,
  };

  return { items, pagination };
}

export async function markReminderAsRead(reminderId: string): Promise<ReminderLogDto> {
  const response = await apiClient.patch<ApiSuccess<ReminderLogDto>>(
    `/v1/reminders/${encodeURIComponent(reminderId)}/read`,
  );
  return response.data.data;
}

export async function markAllRemindersAsRead(
  reminderIds: readonly string[],
): Promise<MarkAllRemindersReadResult> {
  const uniqueIds = Array.from(new Set(reminderIds.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) {
    return { updated: [], failedIds: [] };
  }

  const results = await Promise.allSettled(uniqueIds.map((id) => markReminderAsRead(id)));
  const updated: ReminderLogDto[] = [];
  const failedIds: string[] = [];

  results.forEach((result, index) => {
    const id = uniqueIds[index];
    if (result.status === 'fulfilled') {
      updated.push(result.value);
    } else if (id) {
      failedIds.push(id);
    }
  });

  return { updated, failedIds };
}

export async function processDueReminders(
  payload: ProcessDueRemindersRequest = {},
): Promise<ProcessDueRemindersSummary> {
  const body: Record<string, unknown> = {};
  if (payload.referenceDate) body.referenceDate = payload.referenceDate;
  if (payload.types && payload.types.length > 0) body.types = [...payload.types];
  if (payload.channels && payload.channels.length > 0) body.channels = [...payload.channels];
  if (payload.retryFailedOnly !== undefined) body.retryFailedOnly = payload.retryFailedOnly;
  if (payload.dryRun !== undefined) body.dryRun = payload.dryRun;

  const response = await apiClient.post<ApiSuccess<ProcessDueRemindersSummary>>(
    '/v1/reminders/process-due',
    body,
  );
  return response.data.data;
}
