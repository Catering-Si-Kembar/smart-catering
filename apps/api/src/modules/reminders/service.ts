import type {
  NotificationChannelValue,
  NotificationTypeValue,
  ProcessDueChannelCounts,
  ProcessDueRemindersSummary,
  ReminderLogDto,
  ScheduledReminderType,
} from '@smart-catering/types';
import { createEmailNotifier, type EmailNotifier } from '../../integrations/email/index.js';
import {
  DEFAULT_WAHA_SESSION,
  WahaHttpClient,
  maskPhoneForLog,
  normalizeWhatsappNumber,
  type WahaOutboundPort,
} from '../../integrations/waha/index.js';
import { createForbiddenError, createNotFoundError } from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import type { PublicUser } from '../auth/types.js';
import { PrismaRemindersRepository } from './repository.js';
import {
  NOTIFICATION_CHANNELS,
  SCHEDULED_REMINDER_TYPES,
  type ListRemindersQueryInput,
  type ProcessDueRemindersBodyInput,
} from './schemas.js';
import type {
  ProcessDueActor,
  ReminderLogRecord,
  ReminderOrderWithRecipesRecord,
  ReminderPage,
  ReminderStaffUserRecord,
  RemindersLogger,
  RemindersRepository,
  RemindersServiceDependencies,
} from './types.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DEFAULT_MAX_RETRIES = 5;
export const DEFAULT_DP_REMINDER_WINDOW_DAYS = 3;
/** A PENDING log younger than this is owned by another in-flight run. */
export const DEFAULT_PENDING_CLAIM_TIMEOUT_MS = 10 * 60 * 1000;

const ADMIN_ONLY_TYPES: ReadonlySet<NotificationTypeValue> = new Set<NotificationTypeValue>([
  'WEEKLY_FINANCE_SUMMARY',
  'DP_REMINDER',
  'COMPLAINT_ESCALATION',
]);

const STAFF_VISIBLE_TYPES: readonly NotificationTypeValue[] = Object.freeze([
  'H_MINUS_1',
  'SHOPPING_LIST',
  'GENERAL',
]);

const DEFAULT_LOGGER: RemindersLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export function isAdminOnlyReminderType(type: NotificationTypeValue): boolean {
  return ADMIN_ONLY_TYPES.has(type);
}

export function formatWibDateOnly(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function addCalendarDays(ymd: string, days: number): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function startOfUtcDay(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

export function endOfUtcDay(ymd: string): Date {
  return new Date(`${ymd}T23:59:59.999Z`);
}

export function getIsoWeekKey(ymd: string): string {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

export function getCalendarDayOfWeek(ymd: string): number {
  return new Date(`${ymd}T00:00:00.000Z`).getUTCDay();
}

export function formatRupiah(amount: number): string {
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatQuantity(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

function toReminderLogDto(record: ReminderLogRecord): ReminderLogDto {
  return Object.freeze({
    id: record.id,
    idempotencyKey: record.idempotencyKey,
    type: record.type,
    channel: record.channel,
    recipient: record.recipient,
    title: record.title,
    message: record.message,
    status: record.status,
    retryCount: record.retryCount,
    lastError: record.lastError,
    sentAt: record.sentAt ? record.sentAt.toISOString() : null,
    readAt: record.readAt ? record.readAt.toISOString() : null,
    isRead: record.readAt !== null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

type MutableChannelCounts = {
  sent: number;
  retriedSent: number;
  failed: number;
  skippedAlreadySent: number;
  skippedMaxRetries: number;
  skippedUnconfigured: number;
};

function createEmptyChannelCounts(): MutableChannelCounts {
  return {
    sent: 0,
    retriedSent: 0,
    failed: 0,
    skippedAlreadySent: 0,
    skippedMaxRetries: 0,
    skippedUnconfigured: 0,
  };
}

interface DueReminderCandidate {
  readonly idempotencyKey: string;
  readonly type: ScheduledReminderType;
  readonly channel: NotificationChannelValue;
  readonly recipient: string;
  readonly title: string;
  readonly message: string;
}

interface AggregatedIngredientNeed {
  readonly ingredientId: string;
  readonly name: string;
  readonly baseUnit: string;
  readonly shoppingUnit: string | null;
  readonly conversionFactor: number | null;
  totalBaseQuantity: number;
}

export function aggregateShoppingIngredients(
  orders: readonly ReminderOrderWithRecipesRecord[],
): readonly Readonly<{
  ingredientId: string;
  name: string;
  baseUnit: string;
  shoppingUnit: string | null;
  conversionFactor: number | null;
  totalBaseQuantity: number;
  shoppingQuantity: number | null;
  formattedLine: string;
}>[] {
  const byIngredient = new Map<string, AggregatedIngredientNeed>();

  for (const order of orders) {
    for (const item of order.items) {
      for (const recipeItem of item.menu.recipeItems) {
        const needed = recipeItem.quantityPerPortion * item.portion;
        if (needed <= 0) {
          continue;
        }
        const ing = recipeItem.ingredient;
        const existing = byIngredient.get(ing.id);
        if (existing) {
          existing.totalBaseQuantity += needed;
        } else {
          byIngredient.set(ing.id, {
            ingredientId: ing.id,
            name: ing.name,
            baseUnit: ing.baseUnit,
            shoppingUnit: ing.shoppingUnit,
            conversionFactor: ing.conversionFactor,
            totalBaseQuantity: needed,
          });
        }
      }
    }
  }

  return [...byIngredient.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .map((entry) => {
      const hasConversion =
        entry.shoppingUnit !== null &&
        entry.shoppingUnit.trim().length > 0 &&
        entry.conversionFactor !== null &&
        entry.conversionFactor > 0;

      const shoppingQuantity = hasConversion
        ? Math.round((entry.totalBaseQuantity / entry.conversionFactor!) * 100) / 100
        : null;

      const formattedLine =
        hasConversion && shoppingQuantity !== null
          ? `${entry.name}: ${formatQuantity(shoppingQuantity)} ${entry.shoppingUnit} (${formatQuantity(entry.totalBaseQuantity)} ${entry.baseUnit})`
          : `${entry.name}: ${formatQuantity(entry.totalBaseQuantity)} ${entry.baseUnit}`;

      return Object.freeze({
        ...entry,
        shoppingQuantity,
        formattedLine,
      });
    });
}

function buildWhatsappMessage(title: string, message: string): string {
  return `[Smart Catering] ${title}\n${message}`;
}

export class RemindersService {
  private readonly repository: RemindersRepository;
  private readonly wahaClient: WahaOutboundPort;
  private readonly emailNotifier: EmailNotifier;
  private readonly logger: RemindersLogger;
  private readonly now: () => Date;
  private readonly maxRetries: number;
  private readonly pendingClaimTimeoutMs: number;
  private readonly dpReminderWindowDays: number;
  private readonly weeklySummaryDayOfWeek: number | undefined;

  public constructor(dependencies: RemindersServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaRemindersRepository();
    this.wahaClient =
      dependencies.wahaClient ??
      new WahaHttpClient({
        baseUrl: process.env['WAHA_BASE_URL'] ?? '',
        apiKey: process.env['WAHA_API_KEY'] ?? '',
        defaultSession: process.env['WAHA_SESSION_NAME']?.trim() || DEFAULT_WAHA_SESSION,
      });
    this.emailNotifier = dependencies.emailNotifier ?? createEmailNotifier();
    this.logger = dependencies.logger ?? DEFAULT_LOGGER;
    this.now = dependencies.now ?? (() => new Date());
    this.maxRetries = Math.max(1, dependencies.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.pendingClaimTimeoutMs = Math.max(
      0,
      dependencies.pendingClaimTimeoutMs ?? DEFAULT_PENDING_CLAIM_TIMEOUT_MS,
    );
    this.dpReminderWindowDays = Math.max(
      0,
      dependencies.dpReminderWindowDays ?? DEFAULT_DP_REMINDER_WINDOW_DAYS,
    );
    this.weeklySummaryDayOfWeek = dependencies.weeklySummaryDayOfWeek;
  }

  public async listReminders(
    user: PublicUser,
    query: ListRemindersQueryInput,
    pagination: PaginationQuery,
  ): Promise<ReminderPage<ReminderLogDto>> {
    if (user.role === 'STAFF') {
      if (query.type !== undefined && isAdminOnlyReminderType(query.type)) {
        throw createForbiddenError(
          'Only ADMIN users are authorized to access financial reminder logs.',
        );
      }
      if (query.channel !== undefined && query.channel !== 'IN_APP') {
        throw createForbiddenError(
          'Only ADMIN users are authorized to inspect external delivery channel logs.',
        );
      }

      const page = await this.repository.listNotificationLogs(
        {
          types: query.type !== undefined ? [query.type] : STAFF_VISIBLE_TYPES,
          channel: 'IN_APP',
          status: query.status,
          recipient: user.id,
          unreadOnly: query.unreadOnly === 'true',
        },
        { offset: pagination.offset, limit: pagination.limit },
      );

      return Object.freeze({
        items: page.items.map(toReminderLogDto),
        total: page.total,
      });
    }

    const page = await this.repository.listNotificationLogs(
      {
        types: query.type !== undefined ? [query.type] : undefined,
        channel: query.channel,
        status: query.status,
        unreadOnly: query.unreadOnly === 'true',
      },
      { offset: pagination.offset, limit: pagination.limit },
    );

    return Object.freeze({
      items: page.items.map(toReminderLogDto),
      total: page.total,
    });
  }

  public async markAsRead(user: PublicUser, reminderId: string): Promise<ReminderLogDto> {
    const existing = await this.repository.findNotificationLogById(reminderId);
    if (!existing) {
      throw createNotFoundError('Reminder notification was not found.');
    }

    if (user.role === 'STAFF') {
      if (
        isAdminOnlyReminderType(existing.type) ||
        existing.channel !== 'IN_APP' ||
        existing.recipient !== user.id
      ) {
        throw createForbiddenError('You do not have permission to update this reminder.');
      }
    }

    if (existing.readAt !== null) {
      return toReminderLogDto(existing);
    }

    const updated = await this.repository.markNotificationLogAsRead(existing.id, this.now());
    return toReminderLogDto(updated);
  }

  public async processDueReminders(
    input: ProcessDueRemindersBodyInput,
    context: Readonly<{ actor: ProcessDueActor; requestId: string }>,
  ): Promise<ProcessDueRemindersSummary> {
    const currentTime = this.now();
    const referenceDate = input.referenceDate ?? formatWibDateOnly(currentTime);
    const tomorrowYmd = addCalendarDays(referenceDate, 1);
    const dpWindowEndYmd = addCalendarDays(referenceDate, this.dpReminderWindowDays);
    const weeklyStartYmd = addCalendarDays(referenceDate, -6);
    const isoWeekKey = getIsoWeekKey(referenceDate);

    const enabledTypes = new Set<ScheduledReminderType>(input.types ?? SCHEDULED_REMINDER_TYPES);
    const enabledChannels = new Set<NotificationChannelValue>(
      input.channels ?? NOTIFICATION_CHANNELS,
    );
    const retryFailedOnly = input.retryFailedOnly === true;
    const dryRun = input.dryRun === true;
    const emailConfigured = this.emailNotifier.isConfigured();
    const emailExplicitlyRequested = input.channels?.includes('EMAIL') === true;

    const byChannel: Record<NotificationChannelValue, MutableChannelCounts> = {
      IN_APP: createEmptyChannelCounts(),
      WHATSAPP: createEmptyChannelCounts(),
      EMAIL: createEmptyChannelCounts(),
    };

    const activeUsers = await this.repository.findActiveStaffUsers();
    const adminUsers = activeUsers.filter((u) => u.role === 'ADMIN');

    const staffWhatsappWhitelist = new Map<string, ReminderStaffUserRecord>();
    const adminWhatsappWhitelist = new Map<string, ReminderStaffUserRecord>();
    for (const user of activeUsers) {
      const normalized = normalizeWhatsappNumber(user.whatsappNumber);
      if (!normalized) {
        continue;
      }
      staffWhatsappWhitelist.set(normalized, user);
      if (user.role === 'ADMIN') {
        adminWhatsappWhitelist.set(normalized, user);
      }
    }

    const scanned = {
      hMinus1Orders: 0,
      unpaidInvoices: 0,
      shoppingListOrders: 0,
      weeklyFinanceSummaries: 0,
      retryableFailedLogs: 0,
    };

    const candidates: DueReminderCandidate[] = [];

    const appendChannelCandidates = (params: {
      type: ScheduledReminderType;
      entityKey: string;
      title: string;
      message: string;
      adminOnly: boolean;
    }): void => {
      const targetUsers = params.adminOnly ? adminUsers : activeUsers;

      if (enabledChannels.has('IN_APP')) {
        for (const user of targetUsers) {
          candidates.push({
            idempotencyKey: `${params.type}:${params.entityKey}:IN_APP:${user.id}`,
            type: params.type,
            channel: 'IN_APP',
            recipient: user.id,
            title: params.title,
            message: params.message,
          });
        }
      }

      if (enabledChannels.has('WHATSAPP')) {
        const seenPhones = new Set<string>();
        for (const user of targetUsers) {
          const normalized = normalizeWhatsappNumber(user.whatsappNumber);
          if (!normalized || seenPhones.has(normalized)) {
            continue;
          }
          seenPhones.add(normalized);
          candidates.push({
            idempotencyKey: `${params.type}:${params.entityKey}:WHATSAPP:${normalized}`,
            type: params.type,
            channel: 'WHATSAPP',
            recipient: normalized,
            title: params.title,
            message: params.message,
          });
        }
      }

      if (enabledChannels.has('EMAIL')) {
        if (!emailConfigured) {
          if (emailExplicitlyRequested) {
            this.logger.warn({
              event: 'reminder_email_channel_unconfigured',
              type: params.type,
              requestId: context.requestId,
            });
          }
          byChannel.EMAIL.skippedUnconfigured += 1;
        } else {
          const emailRecipients = params.adminOnly
            ? this.emailNotifier.getAdminRecipients()
            : this.emailNotifier.getStaffRecipients();
          for (const email of emailRecipients) {
            candidates.push({
              idempotencyKey: `${params.type}:${params.entityKey}:EMAIL:${email}`,
              type: params.type,
              channel: 'EMAIL',
              recipient: email,
              title: params.title,
              message: params.message,
            });
          }
        }
      }
    };

    if (!retryFailedOnly) {
      const tomorrowStart = startOfUtcDay(tomorrowYmd);
      const tomorrowEnd = endOfUtcDay(tomorrowYmd);

      if (enabledTypes.has('H_MINUS_1')) {
        const upcomingOrders = await this.repository.findUpcomingHMinus1Orders(
          tomorrowStart,
          tomorrowEnd,
        );
        scanned.hMinus1Orders = upcomingOrders.length;

        for (const order of upcomingOrders) {
          const totalPortions = order.items.reduce((sum, item) => sum + item.portion, 0);
          const menuSummary =
            order.items.length > 0
              ? order.items.map((item) => `${item.menuName} (${item.portion})`).join(', ')
              : 'menu terjadwal';
          const title = `Pengingat Pesanan H-1: ${order.orderNumber}`;
          const message = `Pesanan ${order.orderNumber} untuk ${order.customerName} dijadwalkan besok (${tomorrowYmd} ${order.eventTime}, ${totalPortions} porsi: ${menuSummary}) ke ${order.deliveryAddress}.`;

          appendChannelCandidates({
            type: 'H_MINUS_1',
            entityKey: `${order.id}:${tomorrowYmd}`,
            title,
            message,
            adminOnly: false,
          });
        }
      }

      if (enabledTypes.has('DP_REMINDER')) {
        const unpaidInvoices = await this.repository.findDueUnpaidInvoices(
          startOfUtcDay(referenceDate),
          endOfUtcDay(dpWindowEndYmd),
        );
        scanned.unpaidInvoices = unpaidInvoices.length;

        for (const invoice of unpaidInvoices) {
          const remaining = Math.max(0, invoice.totalAmount - invoice.paidAmount);
          const eventDateStr = invoice.order.eventDate.toISOString().slice(0, 10);
          const title = `Pengingat Pembayaran Belum Lunas: ${invoice.invoiceNumber}`;
          const message = `Invoice ${invoice.invoiceNumber} (Pesanan ${invoice.order.orderNumber} - ${invoice.order.customerName}, acara ${eventDateStr}) berstatus ${invoice.paymentStatus}. Total Rp ${formatRupiah(invoice.totalAmount)}, terbayar Rp ${formatRupiah(invoice.paidAmount)}, sisa Rp ${formatRupiah(remaining)}.`;

          appendChannelCandidates({
            type: 'DP_REMINDER',
            entityKey: `${invoice.id}:${referenceDate}`,
            title,
            message,
            adminOnly: true,
          });
        }
      }

      if (enabledTypes.has('SHOPPING_LIST')) {
        const recipeOrders = await this.repository.findOrdersWithRecipesForShoppingList(
          tomorrowStart,
          tomorrowEnd,
        );
        scanned.shoppingListOrders = recipeOrders.length;

        const aggregated = aggregateShoppingIngredients(recipeOrders);
        if (recipeOrders.length > 0 && aggregated.length > 0) {
          const totalPortions = recipeOrders.reduce(
            (orderSum, order) =>
              orderSum + order.items.reduce((itemSum, item) => itemSum + item.portion, 0),
            0,
          );
          const title = `Saran Belanja Bahan Baku (${tomorrowYmd})`;
          const message = `Kebutuhan bahan baku untuk ${recipeOrders.length} pesanan terjadwal pada ${tomorrowYmd} (${totalPortions} total porsi): ${aggregated.map((item) => item.formattedLine).join('; ')}.`;

          appendChannelCandidates({
            type: 'SHOPPING_LIST',
            entityKey: tomorrowYmd,
            title,
            message,
            adminOnly: false,
          });
        }
      }

      const shouldRunWeekly =
        enabledTypes.has('WEEKLY_FINANCE_SUMMARY') &&
        (this.weeklySummaryDayOfWeek === undefined ||
          input.types?.includes('WEEKLY_FINANCE_SUMMARY') === true ||
          getCalendarDayOfWeek(referenceDate) === this.weeklySummaryDayOfWeek);

      if (shouldRunWeekly) {
        const metrics = await this.repository.getWeeklyFinanceMetrics(
          startOfUtcDay(weeklyStartYmd),
          endOfUtcDay(referenceDate),
        );
        scanned.weeklyFinanceSummaries = 1;

        const title = `Ringkasan Keuangan Mingguan (${isoWeekKey})`;
        const message = `Periode ${weeklyStartYmd} s.d. ${referenceDate}: ${metrics.activeOrderCount} pesanan aktif (nilai Rp ${formatRupiah(metrics.totalOrderValue)}), pembayaran diterima Rp ${formatRupiah(metrics.totalCollected)} (${metrics.paymentCount} transaksi), sisa tagihan belum lunas Rp ${formatRupiah(metrics.totalOutstanding)} (${metrics.unpaidInvoiceCount} invoice).`;

        appendChannelCandidates({
          type: 'WEEKLY_FINANCE_SUMMARY',
          entityKey: isoWeekKey,
          title,
          message,
          adminOnly: true,
        });
      }
    }

    const handledKeys = new Set<string>();
    const staleBefore = new Date(currentTime.getTime() - this.pendingClaimTimeoutMs);

    for (const candidate of candidates) {
      handledKeys.add(candidate.idempotencyKey);
      const channelCounts = byChannel[candidate.channel];
      const existing = await this.repository.findNotificationLogByIdempotencyKey(
        candidate.idempotencyKey,
      );

      if (existing) {
        if (existing.status === 'SENT') {
          channelCounts.skippedAlreadySent += 1;
          continue;
        }
        if (existing.status === 'FAILED' && existing.retryCount >= this.maxRetries) {
          channelCounts.skippedMaxRetries += 1;
          continue;
        }
        if (existing.status === 'PENDING' && existing.updatedAt >= staleBefore) {
          // Another run created or claimed this log moments ago and is delivering it.
          channelCounts.skippedAlreadySent += 1;
          continue;
        }

        if (dryRun) {
          channelCounts.retriedSent += 1;
          continue;
        }

        const claimed = await this.repository.claimNotificationLogForDelivery(
          existing,
          staleBefore,
        );
        if (!claimed) {
          channelCounts.skippedAlreadySent += 1;
          continue;
        }

        await this.deliverAndRecord(claimed, true, {
          requestId: context.requestId,
          channelCounts,
          staffWhatsappWhitelist,
          adminWhatsappWhitelist,
        });
        continue;
      }

      if (dryRun) {
        channelCounts.sent += 1;
        continue;
      }

      const created = await this.repository.createNotificationLog({
        idempotencyKey: candidate.idempotencyKey,
        type: candidate.type,
        channel: candidate.channel,
        recipient: candidate.recipient,
        title: candidate.title,
        message: candidate.message,
        status: 'PENDING',
        retryCount: 0,
        lastError: null,
        sentAt: null,
      });

      if (!created) {
        // Concurrent worker already claimed this idempotencyKey.
        channelCounts.skippedAlreadySent += 1;
        continue;
      }

      await this.deliverAndRecord(created, false, {
        requestId: context.requestId,
        channelCounts,
        staffWhatsappWhitelist,
        adminWhatsappWhitelist,
      });
    }

    // Deliver freshly enqueued outbox notifications (e.g., COMPLAINT_ESCALATION WhatsApp alerts)
    if (
      !retryFailedOnly &&
      input.types === undefined &&
      typeof this.repository.findPendingOutboxLogs === 'function'
    ) {
      const pendingOutboxLogs = await this.repository.findPendingOutboxLogs({
        types: ['COMPLAINT_ESCALATION'],
        channels: input.channels,
      });

      for (const pendingLog of pendingOutboxLogs) {
        if (handledKeys.has(pendingLog.idempotencyKey)) {
          continue;
        }
        handledKeys.add(pendingLog.idempotencyKey);
        const channelCounts = byChannel[pendingLog.channel];

        if (pendingLog.channel === 'EMAIL' && !emailConfigured) {
          channelCounts.skippedUnconfigured += 1;
          continue;
        }

        if (dryRun) {
          channelCounts.sent += 1;
          continue;
        }

        const staleBefore = new Date(this.now().getTime() - this.pendingClaimTimeoutMs);
        const claimed =
          typeof this.repository.claimPendingOutboxLog === 'function'
            ? await this.repository.claimPendingOutboxLog(pendingLog, staleBefore)
            : pendingLog;
        if (!claimed) {
          channelCounts.skippedAlreadySent += 1;
          continue;
        }

        await this.deliverAndRecord(claimed, false, {
          requestId: context.requestId,
          channelCounts,
          staffWhatsappWhitelist,
          adminWhatsappWhitelist,
        });
      }
    }

    // Retry backlog pass for previously FAILED logs not already handled in this run
    const retryableFailedLogs = await this.repository.findRetryableFailedLogs({
      maxRetries: this.maxRetries,
      types: input.types,
      channels: input.channels,
    });
    const backlogLogs = retryableFailedLogs.filter((log) => !handledKeys.has(log.idempotencyKey));
    scanned.retryableFailedLogs = backlogLogs.length;

    for (const failedLog of backlogLogs) {
      const channelCounts = byChannel[failedLog.channel];

      if (failedLog.channel === 'EMAIL' && !emailConfigured) {
        channelCounts.skippedUnconfigured += 1;
        continue;
      }

      if (dryRun) {
        channelCounts.retriedSent += 1;
        continue;
      }

      const claimed = await this.repository.claimNotificationLogForDelivery(failedLog, staleBefore);
      if (!claimed) {
        channelCounts.skippedAlreadySent += 1;
        continue;
      }

      await this.deliverAndRecord(claimed, true, {
        requestId: context.requestId,
        channelCounts,
        staffWhatsappWhitelist,
        adminWhatsappWhitelist,
      });
    }

    const totalSent = byChannel.IN_APP.sent + byChannel.WHATSAPP.sent + byChannel.EMAIL.sent;
    const totalRetriedSent =
      byChannel.IN_APP.retriedSent + byChannel.WHATSAPP.retriedSent + byChannel.EMAIL.retriedSent;
    const totalFailed =
      byChannel.IN_APP.failed + byChannel.WHATSAPP.failed + byChannel.EMAIL.failed;
    const totalSkippedAlreadySent =
      byChannel.IN_APP.skippedAlreadySent +
      byChannel.WHATSAPP.skippedAlreadySent +
      byChannel.EMAIL.skippedAlreadySent;
    const totalSkippedMaxRetries =
      byChannel.IN_APP.skippedMaxRetries +
      byChannel.WHATSAPP.skippedMaxRetries +
      byChannel.EMAIL.skippedMaxRetries;
    const totalSkippedUnconfigured =
      byChannel.IN_APP.skippedUnconfigured +
      byChannel.WHATSAPP.skippedUnconfigured +
      byChannel.EMAIL.skippedUnconfigured;

    const freezeChannel = (counts: MutableChannelCounts): ProcessDueChannelCounts =>
      Object.freeze({ ...counts });

    const summary: ProcessDueRemindersSummary = Object.freeze({
      referenceDate,
      dryRun,
      retryFailedOnly,
      emailConfigured,
      scanned: Object.freeze({ ...scanned }),
      counts: Object.freeze({
        candidates: candidates.length,
        sent: totalSent,
        retriedSent: totalRetriedSent,
        failed: totalFailed,
        skippedAlreadySent: totalSkippedAlreadySent,
        skippedMaxRetries: totalSkippedMaxRetries,
        skippedUnconfigured: totalSkippedUnconfigured,
      }),
      byChannel: Object.freeze({
        IN_APP: freezeChannel(byChannel.IN_APP),
        WHATSAPP: freezeChannel(byChannel.WHATSAPP),
        EMAIL: freezeChannel(byChannel.EMAIL),
      }),
    });

    this.logger.info({
      event: 'reminders_process_due_completed',
      actorSource: context.actor.source,
      referenceDate,
      dryRun,
      retryFailedOnly,
      counts: summary.counts,
      requestId: context.requestId,
    });

    return summary;
  }

  private async deliverAndRecord(
    log: ReminderLogRecord,
    isRetry: boolean,
    runtime: Readonly<{
      requestId: string;
      channelCounts: MutableChannelCounts;
      staffWhatsappWhitelist: ReadonlyMap<string, ReminderStaffUserRecord>;
      adminWhatsappWhitelist: ReadonlyMap<string, ReminderStaffUserRecord>;
    }>,
  ): Promise<void> {
    const attemptCount = isRetry ? log.retryCount + 1 : log.retryCount;

    if (log.channel === 'IN_APP') {
      await this.repository.updateNotificationLogDelivery(log.id, {
        status: 'SENT',
        retryCount: attemptCount,
        lastError: null,
        sentAt: this.now(),
      });
      if (isRetry) {
        runtime.channelCounts.retriedSent += 1;
      } else {
        runtime.channelCounts.sent += 1;
      }
      return;
    }

    if (log.channel === 'WHATSAPP') {
      const normalized = normalizeWhatsappNumber(log.recipient);
      const requiredWhitelist = isAdminOnlyReminderType(log.type)
        ? runtime.adminWhatsappWhitelist
        : runtime.staffWhatsappWhitelist;

      if (!normalized || !requiredWhitelist.has(normalized)) {
        const errorCode = 'WHATSAPP_RECIPIENT_NOT_WHITELISTED';
        this.logger.warn({
          event: 'reminder_whatsapp_non_whitelisted_blocked',
          type: log.type,
          recipient: maskPhoneForLog(log.recipient),
          requestId: runtime.requestId,
        });
        await this.repository.updateNotificationLogDelivery(log.id, {
          status: 'FAILED',
          retryCount: log.retryCount + 1,
          lastError: errorCode,
          sentAt: null,
        });
        runtime.channelCounts.failed += 1;
        return;
      }

      const result = await this.wahaClient.sendTextMessage({
        to: normalized,
        text: buildWhatsappMessage(log.title, log.message),
        idempotencyKey: log.idempotencyKey,
        requestId: runtime.requestId,
      });

      if (result.status === 'SENT' || result.status === 'DUPLICATE_SKIPPED') {
        await this.repository.updateNotificationLogDelivery(log.id, {
          status: 'SENT',
          retryCount: attemptCount,
          lastError: null,
          sentAt: this.now(),
        });
        if (isRetry) {
          runtime.channelCounts.retriedSent += 1;
        } else {
          runtime.channelCounts.sent += 1;
        }
        return;
      }

      const errorCode = result.errorCode ?? 'WAHA_DELIVERY_FAILED';
      await this.repository.updateNotificationLogDelivery(log.id, {
        status: 'FAILED',
        retryCount: log.retryCount + 1,
        lastError: errorCode,
        sentAt: null,
      });
      runtime.channelCounts.failed += 1;
      return;
    }

    // EMAIL channel
    const emailResult = await this.emailNotifier.send({
      to: log.recipient,
      subject: log.title,
      text: log.message,
      idempotencyKey: log.idempotencyKey,
      requestId: runtime.requestId,
    });

    if (emailResult.status === 'SENT') {
      await this.repository.updateNotificationLogDelivery(log.id, {
        status: 'SENT',
        retryCount: attemptCount,
        lastError: null,
        sentAt: this.now(),
      });
      if (isRetry) {
        runtime.channelCounts.retriedSent += 1;
      } else {
        runtime.channelCounts.sent += 1;
      }
      return;
    }

    const errorCode =
      emailResult.status === 'FAILED' ? emailResult.errorCode : 'EMAIL_UNCONFIGURED';
    await this.repository.updateNotificationLogDelivery(log.id, {
      status: 'FAILED',
      retryCount: log.retryCount + 1,
      lastError: errorCode,
      sentAt: null,
    });
    runtime.channelCounts.failed += 1;
  }
}
