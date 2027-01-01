'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  MapPin,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { listMenus, type MenuDto } from '@/lib/api/menus';
import {
  createOrder,
  getOrderById,
  listOrders,
  updateOrder,
  updateOrderStatus,
  type OrderDetailDto,
  type OrderItemDto,
  type OrderItemPayload,
  type OrderSummaryDto,
} from '@/lib/api/orders';
import {
  ORDER_STATUS_META,
  ORDER_TRANSITION_ACTIONS,
  PAYMENT_STATUS_META,
  addDaysToDateOnly,
  buildWibIsoDateTime,
  extractWibDateOnly,
  formatDateOnlyWib,
  formatEventTimeWib,
  formatQuantity,
  formatRupiah,
  formatTanggalIndonesia,
  type OrderStatus,
} from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';
import {
  areOrderItemsUnchanged,
  buildUpdateOrderPayload,
  hasManualOrderItem,
  MAX_MANUAL_UNIT_PRICE,
  type OrderItemFormRow,
} from '@/lib/order-form';

const PHONE_PATTERN = /^\+?[0-9]{8,20}$/;
const QUICK_PORTIONS = [10, 50, 100] as const;

type OrderSortMode = 'latest' | 'event_asc' | 'event_desc';

const SORT_OPTIONS: readonly { readonly key: OrderSortMode; readonly label: string }[] = [
  { key: 'latest', label: 'Terbaru Dibuat' },
  { key: 'event_asc', label: 'Acara Terdekat' },
  { key: 'event_desc', label: 'Acara Terjauh' },
];

const PRODUCTION_STEPS: readonly { readonly status: OrderStatus; readonly label: string }[] = [
  { status: 'DRAFT', label: 'Menunggu DP' },
  { status: 'CONFIRMED', label: 'Dikonfirmasi' },
  { status: 'IN_PREPARATION', label: 'Sedang Masak' },
  { status: 'READY', label: 'Siap Antar' },
  { status: 'DELIVERED', label: 'Terkirim' },
];

function isOrderDpSatisfied(
  invoice: OrderSummaryDto['invoice'] | OrderDetailDto['invoice'] | null | undefined,
): boolean {
  if (!invoice) return false;
  if (invoice.paymentStatus === 'PAID') return true;
  if (invoice.paymentStatus === 'PARTIALLY_PAID') {
    if (typeof invoice.paidAmount === 'number' && typeof invoice.minDpAmount === 'number') {
      return invoice.paidAmount >= invoice.minDpAmount;
    }
    return true;
  }
  return false;
}

const STATUS_TABS: readonly { readonly key: 'ALL' | OrderStatus; readonly label: string }[] = [
  { key: 'ALL', label: 'Semua' },
  { key: 'DRAFT', label: 'Menunggu DP' },
  { key: 'CONFIRMED', label: 'Dikonfirmasi' },
  { key: 'IN_PREPARATION', label: 'Sedang Masak' },
  { key: 'READY', label: 'Siap Antar' },
  { key: 'DELIVERED', label: 'Terkirim' },
  { key: 'CANCELLED', label: 'Dibatalkan' },
];

function findCatalogOrderItem(
  items: readonly OrderItemDto[],
): (OrderItemDto & { menuId: string }) | undefined {
  return items.find((item): item is OrderItemDto & { menuId: string } => item.menuId !== null);
}

interface OrderFormState {
  customerName: string;
  customerPhone: string;
  eventDate: string;
  eventTime: string;
  deliveryAddress: string;
  notes: string;
  items: readonly OrderItemFormRow[];
}

function createInitialOrderForm(defaultMenuId: string): OrderFormState {
  const tomorrowWib = addDaysToDateOnly(formatDateOnlyWib(new Date()), 1);
  return {
    customerName: '',
    customerPhone: '',
    eventDate: tomorrowWib,
    eventTime: '11:00',
    deliveryAddress: '',
    notes: '',
    items: [
      {
        rowKey: `order-item-${Date.now()}-0`,
        mode: 'catalog',
        menuId: defaultMenuId,
        menuName: '',
        unitPriceInput: '',
        portionInput: '100',
        notes: '',
      },
    ],
  };
}

function OrdersPageContent() {
  const { role } = useSession();
  const isAdmin = role === 'ADMIN';
  const searchParams = useSearchParams();
  const orderIdParam = searchParams.get('orderId');
  const createParam = searchParams.get('create');

  // Orders list state
  const [orders, setOrders] = React.useState<readonly OrderSummaryDto[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalOrders, setTotalOrders] = React.useState(0);
  const [filterStatus, setFilterStatus] = React.useState<'ALL' | OrderStatus>('ALL');
  const [sortMode, setSortMode] = React.useState<OrderSortMode>('latest');
  const [searchInput, setSearchInput] = React.useState('');
  const [appliedSearch, setAppliedSearch] = React.useState('');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');

  const [isLoading, setIsLoading] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  // Active menus for create/edit order form
  const [activeMenus, setActiveMenus] = React.useState<readonly MenuDto[]>([]);
  const [menusLoadError, setMenusLoadError] = React.useState<string | null>(null);

  // Feedback banner (can include link to newly created invoice)
  const [feedback, setFeedback] = React.useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    detail: string;
    invoiceId?: string;
  } | null>(null);

  // Create / Edit Order modal state
  const [isFormModalOpen, setIsFormModalOpen] = React.useState(false);
  const [editingOrder, setEditingOrder] = React.useState<OrderDetailDto | null>(null);
  const [formData, setFormData] = React.useState<OrderFormState>(() => createInitialOrderForm(''));
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});
  const [formSubmitError, setFormSubmitError] = React.useState<string | null>(null);
  const [isSubmittingForm, setIsSubmittingForm] = React.useState(false);

  // Order Detail modal state
  const [detailOrderId, setDetailOrderId] = React.useState<string | null>(null);
  const [detailOrder, setDetailOrder] = React.useState<OrderDetailDto | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  // Status transition & confirmation modal state
  const [transitioningOrderId, setTransitioningOrderId] = React.useState<string | null>(null);
  const [confirmCancelOrder, setConfirmCancelOrder] = React.useState<{
    id: string;
    orderNumber: string;
  } | null>(null);

  const handledUrlParamsRef = React.useRef<{ orderId: string | null; create: string | null }>({
    orderId: null,
    create: null,
  });

  const triggerReload = React.useCallback(() => {
    setIsLoading(true);
    setListError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  // Load orders list
  React.useEffect(() => {
    let cancelled = false;

    async function fetchOrders() {
      try {
        const sortBy = sortMode === 'latest' ? 'createdAt' : 'eventDate';
        const sortOrder = sortMode === 'event_asc' ? 'asc' : 'desc';
        const result = await listOrders({
          page,
          limit: 10,
          sortBy,
          sortOrder,
          ...(filterStatus !== 'ALL' ? { status: filterStatus } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
        });
        if (cancelled) return;
        setOrders(result.items);
        setTotalPages(Math.max(1, result.pagination.totalPages));
        setTotalOrders(result.pagination.total);
        setListError(null);
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, '/api/v1/orders');
        setListError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void fetchOrders();

    return () => {
      cancelled = true;
    };
  }, [appliedSearch, dateFrom, dateTo, filterStatus, page, reloadTick, sortMode]);

  // Load active menus once for form dropdown
  React.useEffect(() => {
    let cancelled = false;

    async function fetchActiveMenus() {
      try {
        const result = await listMenus({ isActive: true, limit: 100 });
        if (cancelled) return;
        setActiveMenus(result.items);
        setMenusLoadError(null);
        const firstMenuId = result.items[0]?.id ?? '';
        if (firstMenuId) {
          setFormData((prev) => ({
            ...prev,
            items: prev.items.map((item) =>
              item.mode === 'catalog' && !item.menuId ? { ...item, menuId: firstMenuId } : item,
            ),
          }));
        }
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, '/api/v1/menus');
        setMenusLoadError(formatProblemMessageId(problem));
      }
    }

    void fetchActiveMenus();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load order detail when detailOrderId changes
  const fetchOrderDetail = React.useCallback(async (id: string) => {
    setIsLoadingDetail(true);
    setDetailError(null);
    try {
      const detail = await getOrderById(id);
      setDetailOrder(detail);
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/orders/${id}`);
      setDetailError(formatProblemMessageId(problem));
      setDetailOrder(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  const openOrderDetail = React.useCallback(
    (id: string) => {
      setDetailOrderId(id);
      void fetchOrderDetail(id);
    },
    [fetchOrderDetail],
  );

  const openCreateOrderModal = React.useCallback(() => {
    setEditingOrder(null);
    setFormData(createInitialOrderForm(activeMenus[0]?.id ?? ''));
    setFormErrors({});
    setFormSubmitError(null);
    setIsFormModalOpen(true);
  }, [activeMenus]);

  // React to URL query parameters (?orderId= or ?create=1)
  React.useEffect(() => {
    if (orderIdParam && handledUrlParamsRef.current.orderId !== orderIdParam) {
      handledUrlParamsRef.current.orderId = orderIdParam;
      openOrderDetail(orderIdParam);
    }
  }, [openOrderDetail, orderIdParam]);

  React.useEffect(() => {
    if (createParam === '1' && handledUrlParamsRef.current.create !== createParam) {
      handledUrlParamsRef.current.create = createParam;
      openCreateOrderModal();
    }
  }, [createParam, openCreateOrderModal]);

  // Close open modals on Escape
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmCancelOrder && !transitioningOrderId) {
        setConfirmCancelOrder(null);
      } else if (isFormModalOpen && !isSubmittingForm) {
        setIsFormModalOpen(false);
      } else if (detailOrderId) {
        setDetailOrderId(null);
        setDetailOrder(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmCancelOrder, detailOrderId, isFormModalOpen, isSubmittingForm, transitioningOrderId]);

  const openEditOrderModal = (order: OrderDetailDto) => {
    setEditingOrder(order);
    setFormData({
      customerName: order.customerName,
      customerPhone: order.customerPhone ?? '',
      eventDate: extractWibDateOnly(order.eventDate),
      eventTime: order.eventTime.replace(/\s*WIB$/i, '').trim() || '11:00',
      deliveryAddress: order.deliveryAddress,
      notes: order.notes ?? '',
      items: order.items.map((item, idx) => ({
        rowKey: `edit-item-${item.id}-${idx}`,
        mode: item.menuId === null ? 'manual' : 'catalog',
        menuId: item.menuId ?? '',
        menuName: item.menuId === null ? item.menuName : '',
        unitPriceInput:
          item.menuId === null && typeof item.unitPrice === 'number' ? String(item.unitPrice) : '',
        portionInput: String(item.portion),
        notes: item.notes ?? '',
      })),
    });
    setFormErrors({});
    setFormSubmitError(null);
    setIsFormModalOpen(true);
  };

  const handleStatusTransition = async (
    orderId: string,
    orderNumber: string,
    nextStatus: OrderStatus,
    options?: { reason?: string },
  ) => {
    setTransitioningOrderId(orderId);
    try {
      const updated = await updateOrderStatus(orderId, {
        status: nextStatus,
        ...(options?.reason ? { reason: options.reason } : {}),
      });

      setFeedback({
        tone: 'success',
        title: 'Status pesanan diperbarui',
        detail: `Pesanan ${updated.orderNumber} berhasil diperbarui menjadi "${ORDER_STATUS_META[updated.status].label}".`,
      });
      setConfirmCancelOrder(null);
      triggerReload();
      if (detailOrderId === orderId) {
        setDetailOrder(updated);
      }
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/orders/${orderId}/status`);
      const message = formatProblemMessageId(problem);
      setFeedback({
        tone: 'error',
        title: `Gagal mengubah status ${orderNumber}`,
        detail: message,
      });
    } finally {
      setTransitioningOrderId(null);
    }
  };

  const handleSubmitOrderForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: Record<string, string> = {};

    const trimmedName = formData.customerName.trim();
    const trimmedPhone = formData.customerPhone.trim();
    const trimmedAddress = formData.deliveryAddress.trim();

    if (!trimmedName) {
      errors.customerName = 'Nama pemesan wajib diisi.';
    } else if (trimmedName.length > 120) {
      errors.customerName = 'Nama pemesan maksimal 120 karakter.';
    }

    if (trimmedPhone && !PHONE_PATTERN.test(trimmedPhone)) {
      errors.customerPhone = 'Nomor telepon harus 8–20 digit angka (boleh diawali +).';
    }

    if (!formData.eventDate) {
      errors.eventDate = 'Tanggal pengantaran wajib diisi.';
    }

    if (!formData.eventTime) {
      errors.eventTime = 'Jam kirim wajib diisi.';
    }

    const isoEventDate = buildWibIsoDateTime(formData.eventDate, formData.eventTime);
    if (!errors.eventDate && !errors.eventTime && !isoEventDate) {
      errors.eventDate = 'Format tanggal atau jam pengantaran tidak valid.';
    }

    if (!trimmedAddress) {
      errors.deliveryAddress = 'Alamat pengantaran wajib diisi.';
    }

    const parsedItems: OrderItemPayload[] = [];
    const skipItemMutationForStaff = Boolean(
      editingOrder && !isAdmin && areOrderItemsUnchanged(editingOrder.items, formData.items),
    );
    if (!skipItemMutationForStaff) {
      if (formData.items.length === 0) {
        errors.items = 'Minimal pilih satu paket menu.';
      } else {
        formData.items.forEach((row, index) => {
          const qty = Number.parseInt(row.portionInput, 10);
          const qtyValid = Number.isInteger(qty) && qty >= 1;
          if (!qtyValid) {
            errors[`item-portion-${index}`] = 'Jumlah porsi minimal 1 box (bilangan bulat).';
          }
          const notes = row.notes.trim() ? { notes: row.notes.trim() } : {};

          if (row.mode === 'manual') {
            if (!isAdmin) {
              errors[`item-mode-${index}`] = 'Menu manual hanya dapat diubah oleh ADMIN.';
              return;
            }
            const menuName = row.menuName.trim();
            if (!menuName) {
              errors[`item-name-${index}`] = 'Nama menu manual wajib diisi.';
            } else if (menuName.length > 120) {
              errors[`item-name-${index}`] = 'Nama menu manual maksimal 120 karakter.';
            }
            const priceRaw = row.unitPriceInput.trim();
            const unitPrice = Number(priceRaw);
            const priceValid =
              priceRaw !== '' &&
              Number.isInteger(unitPrice) &&
              unitPrice >= 0 &&
              unitPrice <= MAX_MANUAL_UNIT_PRICE;
            if (!priceValid) {
              errors[`item-price-${index}`] =
                'Harga satuan harus bilangan bulat 0 sampai 2.147.483.647.';
            }
            if (menuName && menuName.length <= 120 && priceValid && qtyValid) {
              parsedItems.push({
                menuId: null,
                menuName,
                unitPrice,
                portion: qty,
                ...notes,
              });
            }
            return;
          }

          if (!row.menuId) {
            errors[`item-menu-${index}`] = 'Pilih paket menu.';
          }
          if (row.menuId && qtyValid) {
            parsedItems.push({
              menuId: row.menuId,
              portion: qty,
              ...notes,
            });
          }
        });
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setFormSubmitError(null);
    setIsSubmittingForm(true);

    try {
      if (editingOrder) {
        const updated = await updateOrder(
          editingOrder.id,
          buildUpdateOrderPayload({
            isAdmin,
            originalItems: editingOrder.items,
            formItems: formData.items,
            parsedItems,
            customerName: trimmedName,
            customerPhone: trimmedPhone || null,
            eventDate: isoEventDate,
            eventTime: formData.eventTime,
            deliveryAddress: trimmedAddress,
            notes: formData.notes.trim() || null,
          }),
        );

        setIsFormModalOpen(false);
        setEditingOrder(null);
        setFeedback({
          tone: 'success',
          title: 'Pesanan berhasil diperbarui',
          detail: `Detail pesanan ${updated.orderNumber} untuk ${updated.customerName} telah disimpan.`,
          ...(isAdmin && updated.invoice ? { invoiceId: updated.invoice.id } : {}),
        });
        triggerReload();
        if (detailOrderId === updated.id) {
          setDetailOrder(updated);
        }
      } else {
        const created = await createOrder({
          customerName: trimmedName,
          customerPhone: trimmedPhone || null,
          eventDate: isoEventDate,
          eventTime: formData.eventTime,
          deliveryAddress: trimmedAddress,
          notes: formData.notes.trim() || null,
          items: parsedItems,
        });

        setIsFormModalOpen(false);
        const warningText =
          created.recipeWarnings.length > 0
            ? ` Catatan: resep belum tersedia untuk ${created.recipeWarnings.map((w) => w.menuName).join(', ')}.`
            : '';
        const invoiceText = created.invoice
          ? ` Invoice ${created.invoice.invoiceNumber} otomatis diterbitkan (status Belum Bayar DP).`
          : '';

        setFeedback({
          tone: created.recipeWarnings.length > 0 ? 'warning' : 'success',
          title: `Pesanan ${created.orderNumber} berhasil dibuat`,
          detail: `Pesanan untuk ${created.customerName} (${created.totalPortions} porsi) tersimpan.${invoiceText}${warningText}`,
          ...(isAdmin && created.invoice ? { invoiceId: created.invoice.id } : {}),
        });
        setPage(1);
        triggerReload();
      }
    } catch (error) {
      const problem = normalizeApiError(
        error,
        editingOrder ? `/api/v1/orders/${editingOrder.id}` : '/api/v1/orders',
      );
      setFormSubmitError(formatProblemMessageId(problem));
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const estimatedTotal = React.useMemo(() => {
    let total = 0;
    for (const row of formData.items) {
      const qty = Number.parseInt(row.portionInput, 10);
      if (!Number.isInteger(qty) || qty <= 0) continue;
      if (row.mode === 'manual') {
        const priceRaw = row.unitPriceInput.trim();
        const unitPrice = Number(priceRaw);
        if (
          priceRaw !== '' &&
          Number.isInteger(unitPrice) &&
          unitPrice >= 0 &&
          unitPrice <= MAX_MANUAL_UNIT_PRICE
        ) {
          total += unitPrice * qty;
        }
        continue;
      }
      const menu = activeMenus.find((m) => m.id === row.menuId);
      if (menu) total += menu.price * qty;
    }
    return total;
  }, [activeMenus, formData.items]);

  const calculatorMenuItem = detailOrder ? findCatalogOrderItem(detailOrder.items) : undefined;
  const isItemsLockedForStaff = Boolean(
    editingOrder && !isAdmin && hasManualOrderItem(editingOrder.items),
  );

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setListError(null);
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            Pesanan & Jadwal Produksi
          </h1>
          <p className="mt-0.5 text-xs text-[#63635e] sm:text-sm">
            Daftar pesanan katering, validasi harga resmi otomatis, dan pembaruan status produksi
            dapur.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button type="button" className="min-h-[44px] gap-1.5" onClick={openCreateOrderModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Buat Pesanan Baru</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-[44px] w-[44px] shrink-0"
            aria-label="Muat ulang daftar pesanan"
            onClick={triggerReload}
            disabled={isLoading}
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback ? (
        <div className="space-y-2">
          <StatusBanner
            tone={feedback.tone}
            title={feedback.title}
            detail={feedback.detail}
            actionLabel="Tutup"
            onAction={() => setFeedback(null)}
          />
          {feedback.invoiceId && isAdmin ? (
            <div className="flex justify-end">
              <Link
                href={`/tagihan?invoiceId=${encodeURIComponent(feedback.invoiceId)}`}
                className={cn(
                  buttonVariants({ variant: 'default' }),
                  'min-h-[44px] gap-1.5 text-xs font-bold sm:text-sm',
                )}
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>Buka Tagihan & Catat DP 60%</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Filter & Search Bar */}
      <Card className="border-[#dad9d6] bg-white shadow-2xs">
        <CardContent className="space-y-3 p-3.5 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#63635e]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari nomor pesanan atau nama pemesan..."
                  aria-label="Cari pesanan"
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white py-2 pl-9 pr-3 text-sm text-[#21201c] placeholder:text-[#63635e] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>
              <Button type="submit" variant="outline" className="min-h-[44px] shrink-0">
                Cari
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="orders-date-from" className="text-xs font-semibold text-[#63635e]">
                  Dari
                </label>
                <input
                  id="orders-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setIsLoading(true);
                    setPage(1);
                    setDateFrom(e.target.value);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-2.5 text-xs text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="orders-date-to" className="text-xs font-semibold text-[#63635e]">
                  Sampai
                </label>
                <input
                  id="orders-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setIsLoading(true);
                    setPage(1);
                    setDateTo(e.target.value);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-2.5 text-xs text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="orders-sort-mode" className="text-xs font-semibold text-[#63635e]">
                  Urutkan
                </label>
                <select
                  id="orders-sort-mode"
                  value={sortMode}
                  onChange={(e) => {
                    setIsLoading(true);
                    setPage(1);
                    setSortMode(e.target.value as OrderSortMode);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-2.5 text-xs font-semibold text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <select
            aria-label="Filter status pesanan"
            value={filterStatus}
            onChange={(event) => {
              const next = event.target.value as typeof filterStatus;
              if (filterStatus === next) return;
              setIsLoading(true);
              setPage(1);
              setFilterStatus(next);
            }}
            className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm font-semibold text-[#21201c] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] sm:hidden"
          >
            {STATUS_TABS.map((tab) => (
              <option key={tab.key} value={tab.key}>
                {tab.label}
              </option>
            ))}
          </select>

          <div
            className="hidden gap-1.5 sm:flex sm:flex-wrap"
            role="group"
            aria-label="Filter status pesanan"
          >
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  if (filterStatus === tab.key) return;
                  setIsLoading(true);
                  setListError(null);
                  setPage(1);
                  setFilterStatus(tab.key);
                }}
                className={cn(
                  'min-h-[44px] rounded-lg border px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]',
                  filterStatus === tab.key
                    ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c]'
                    : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {listError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat daftar pesanan"
          detail={listError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-3" aria-busy="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef]"
            />
          ))}
        </div>
      ) : !listError && orders.length === 0 ? (
        <Card className="border-[#dad9d6] bg-white py-10 text-center shadow-2xs">
          <CardContent className="space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f1f0ef] text-[#63635e]">
              <ClipboardList className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-bold text-[#21201c]">
              Tidak ada pesanan yang sesuai dengan filter atau kata kunci pencarian.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {filterStatus !== 'ALL' || appliedSearch || dateFrom || dateTo ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => {
                    setIsLoading(true);
                    setFilterStatus('ALL');
                    setSearchInput('');
                    setAppliedSearch('');
                    setDateFrom('');
                    setDateTo('');
                    setPage(1);
                  }}
                >
                  Reset Filter
                </Button>
              ) : null}
              <Button type="button" className="min-h-[44px]" onClick={openCreateOrderModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Buat Pesanan Baru</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : !listError ? (
        <div className="space-y-3">
          {orders.map((order) => {
            const statusInfo = ORDER_STATUS_META[order.status];
            const paymentMeta = order.invoice
              ? PAYMENT_STATUS_META[order.invoice.paymentStatus]
              : null;
            const dpSatisfied = isOrderDpSatisfied(order.invoice);
            const awaitingDp = order.status === 'DRAFT' && !dpSatisfied;
            const actions = ORDER_TRANSITION_ACTIONS[order.status].filter(
              (action) => !(awaitingDp && action.nextStatus === 'CONFIRMED'),
            );
            const isBusy = transitioningOrderId === order.id;

            return (
              <div
                key={order.id}
                className="rounded-xl border border-[#dad9d6] bg-white p-4 shadow-2xs transition hover:border-[#cfceca] sm:p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2.5">
                    {/* Row 1: Order number + Editorial status dot */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#63635e]">
                        {order.orderNumber}
                      </span>
                      <span className="text-[#dad9d6]" aria-hidden="true">
                        ·
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            statusInfo.dotClass,
                            order.status === 'IN_PREPARATION' && 'animate-pulse',
                          )}
                          aria-hidden="true"
                        />
                        <span className={cn('text-xs font-bold', statusInfo.textClass)}>
                          {statusInfo.label}
                        </span>
                      </div>
                    </div>

                    {/* Row 2: Customer & Portions */}
                    <div>
                      <h2 className="text-base font-bold text-[#21201c] sm:text-lg">
                        {order.customerName}{' '}
                        <span className="font-mono font-bold text-[#9e1b32]">
                          · {order.totalPortions} Box
                        </span>
                      </h2>
                      <p className="mt-0.5 text-xs text-[#63635e]">
                        {order.itemCount} jenis paket menu
                        {order.customerPhone ? (
                          <span className="font-mono"> · {order.customerPhone}</span>
                        ) : null}
                      </p>
                    </div>

                    {/* Row 3: Schedule & Delivery */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#63635e]">
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Jadwal Kirim:{' '}
                          <strong className="font-semibold text-[#21201c]">
                            {formatTanggalIndonesia(order.eventDate)}
                          </strong>{' '}
                          ·{' '}
                          <span className="font-mono font-semibold text-[#21201c]">
                            {formatEventTimeWib(order.eventTime)}
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="break-words">
                          Alamat:{' '}
                          <strong className="font-medium text-[#21201c]">
                            {order.deliveryAddress}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {order.notes ? (
                      <div className="rounded-md border-l-2 border-[#e6b400] bg-[#fef7d6]/60 py-1.5 pl-2.5 pr-3 text-xs text-[#5c4000]">
                        <span className="font-bold">Catatan Khusus:</span>{' '}
                        <span>{order.notes}</span>
                      </div>
                    ) : null}
                  </div>

                  {/* Right Column: Financials (ADMIN) / Payment Status + State Machine Actions */}
                  <div className="flex flex-col gap-3 border-t border-[#dad9d6]/70 pt-3 lg:items-end lg:border-t-0 lg:pt-0">
                    <div className="text-left lg:text-right">
                      {isAdmin && typeof order.totalAmount === 'number' ? (
                        <>
                          <span className="block text-[11px] font-semibold text-[#63635e]">
                            Total Tagihan
                          </span>
                          <p className="font-mono text-lg font-bold tabular-nums text-[#21201c] sm:text-xl">
                            {formatRupiah(order.totalAmount)}
                          </p>
                        </>
                      ) : null}

                      {paymentMeta ? (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold lg:justify-end">
                          <span
                            className={cn('h-2 w-2 shrink-0 rounded-full', paymentMeta.dotClass)}
                            aria-hidden="true"
                          />
                          <span className={paymentMeta.textClass}>{paymentMeta.label}</span>
                          {isAdmin &&
                          order.invoice &&
                          typeof order.invoice.remainingBalance === 'number' &&
                          order.invoice.paymentStatus !== 'PAID' ? (
                            <span className="font-mono text-[11px] text-[#63635e]">
                              (Sisa: {formatRupiah(order.invoice.remainingBalance)})
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[44px] gap-1.5 px-3 text-xs font-bold"
                        onClick={() => openOrderDetail(order.id)}
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        <span>Detail & Bahan</span>
                      </Button>

                      {isAdmin && order.invoice ? (
                        <Link
                          href={`/tagihan?invoiceId=${encodeURIComponent(order.invoice.id)}`}
                          className={cn(
                            buttonVariants({
                              variant: awaitingDp ? 'default' : 'outline',
                              size: 'sm',
                            }),
                            awaitingDp
                              ? 'min-h-[44px] gap-1.5 px-3 text-xs font-bold'
                              : 'min-h-[44px] gap-1.5 px-3 text-xs font-bold text-[#21201c]',
                          )}
                        >
                          <Receipt
                            className={cn('h-4 w-4', awaitingDp ? 'text-white' : 'text-[#9e1b32]')}
                            aria-hidden="true"
                          />
                          <span>{awaitingDp ? 'Catat DP 60%' : 'Tagihan'}</span>
                        </Link>
                      ) : awaitingDp ? (
                        <span className="inline-flex min-h-[36px] items-center rounded-lg border border-[#fde68a] bg-[#fffbeb] px-2.5 text-xs font-semibold text-[#92400e]">
                          Menunggu Admin catat DP 60%
                        </span>
                      ) : null}

                      {actions.map((action) => (
                        <Button
                          key={action.nextStatus}
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          variant={
                            action.variant === 'danger'
                              ? 'outline'
                              : action.variant === 'primary'
                                ? 'default'
                                : 'secondary'
                          }
                          className={cn(
                            'min-h-[44px] gap-1.5 px-3 text-xs font-bold',
                            action.variant === 'success' &&
                              'bg-[#166534] text-white hover:bg-[#14532d]',
                            action.variant === 'dark' &&
                              'bg-[#21201c] text-white hover:bg-[#3a3832]',
                            action.variant === 'danger' &&
                              'border-[#fecaca] text-[#991b1b] hover:bg-[#fef2f2]',
                          )}
                          onClick={() => {
                            if (action.requiresConfirm) {
                              setConfirmCancelOrder({
                                id: order.id,
                                orderNumber: order.orderNumber,
                              });
                              return;
                            }
                            void handleStatusTransition(
                              order.id,
                              order.orderNumber,
                              action.nextStatus,
                            );
                          }}
                        >
                          {action.nextStatus === 'READY' ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : action.nextStatus === 'DELIVERED' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : null}
                          <span>{isBusy ? 'Memproses...' : action.label}</span>
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Pagination */}
          <div className="flex flex-col items-center justify-between gap-3 pt-1 sm:flex-row">
            <p className="text-xs font-medium tabular-nums text-[#63635e]">
              Halaman {page} dari {totalPages} · Total {totalOrders} pesanan
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                disabled={page <= 1 || isLoading}
                onClick={() => {
                  setIsLoading(true);
                  setPage((prev) => Math.max(1, prev - 1));
                }}
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                disabled={page >= totalPages || isLoading}
                onClick={() => {
                  setIsLoading(true);
                  setPage((prev) => prev + 1);
                }}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal: Order Detail & Calculated Ingredients */}
      {detailOrderId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="order-detail-modal-title" className="text-base font-bold text-[#21201c]">
                  {detailOrder ? `Detail Pesanan ${detailOrder.orderNumber}` : 'Detail Pesanan'}
                </h2>
                <p className="text-xs text-[#63635e]">
                  Rincian menu, kebutuhan bahan baku dapur, dan referensi tagihan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailOrderId(null);
                  setDetailOrder(null);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup detail pesanan"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {isLoadingDetail ? (
                <div className="space-y-3" aria-busy="true">
                  <div className="h-20 animate-pulse rounded-lg bg-[#f1f0ef]" />
                  <div className="h-32 animate-pulse rounded-lg bg-[#f1f0ef]" />
                </div>
              ) : detailError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal memuat detail pesanan"
                  detail={detailError}
                  actionLabel="Coba Lagi"
                  onAction={() => void fetchOrderDetail(detailOrderId)}
                />
              ) : detailOrder ? (
                <>
                  {/* Production Progress Tracker */}
                  <div className="rounded-xl border border-[#dad9d6] bg-white p-3.5">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                        Pelacakan Status Produksi
                      </p>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-xs font-bold',
                          ORDER_STATUS_META[detailOrder.status].textClass,
                        )}
                      >
                        <span
                          className={cn(
                            'h-2 w-2 rounded-full',
                            ORDER_STATUS_META[detailOrder.status].dotClass,
                          )}
                          aria-hidden="true"
                        />
                        {ORDER_STATUS_META[detailOrder.status].label}
                      </span>
                    </div>
                    {detailOrder.status === 'CANCELLED' ? (
                      <p className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs font-semibold text-[#991b1b]">
                        Pesanan ini telah dibatalkan dan tidak masuk antrean produksi dapur.
                      </p>
                    ) : (
                      <ol className="flex flex-wrap gap-1.5">
                        {PRODUCTION_STEPS.map((step, idx) => {
                          const currentIdx = PRODUCTION_STEPS.findIndex(
                            (s) => s.status === detailOrder.status,
                          );
                          const isCompleted = currentIdx > idx;
                          const isCurrent = currentIdx === idx;
                          return (
                            <li
                              key={step.status}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold',
                                isCurrent
                                  ? 'border-primary bg-primary text-white'
                                  : isCompleted
                                    ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                                    : 'border-[#e7e5e4] bg-[#faf9f7] text-[#63635e]',
                              )}
                            >
                              <span
                                className={cn(
                                  'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                                  isCurrent
                                    ? 'bg-white text-primary'
                                    : isCompleted
                                      ? 'bg-[#166534] text-white'
                                      : 'bg-[#e7e5e4] text-[#57534e]',
                                )}
                              >
                                {isCompleted ? '✓' : idx + 1}
                              </span>
                              <span>{step.label}</span>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>

                  {/* Customer & Schedule Summary */}
                  <div className="grid gap-3 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-4 text-sm sm:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                        Pemesan
                      </p>
                      <p className="font-bold text-[#21201c]">{detailOrder.customerName}</p>
                      {detailOrder.customerPhone ? (
                        <p className="font-mono text-xs text-[#4b4943]">
                          {detailOrder.customerPhone}
                        </p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                        Jadwal & Alamat Kirim
                      </p>
                      <p className="font-semibold text-[#21201c]">
                        {formatTanggalIndonesia(detailOrder.eventDate)} ·{' '}
                        <span className="font-mono">
                          {formatEventTimeWib(detailOrder.eventTime)}
                        </span>
                      </p>
                      <p className="text-xs text-[#4b4943]">{detailOrder.deliveryAddress}</p>
                    </div>
                  </div>

                  {detailOrder.notes ? (
                    <div className="rounded-md border-l-2 border-[#e6b400] bg-[#fef7d6]/60 px-3 py-2 text-xs text-[#5c4000]">
                      <strong>Catatan Khusus:</strong> {detailOrder.notes}
                    </div>
                  ) : null}

                  {/* Menu Items */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-[#21201c]">
                      Daftar Paket Menu ({detailOrder.totalPortions} Porsi)
                    </h3>
                    <div className="divide-y divide-[#dad9d6] rounded-xl border border-[#dad9d6] bg-white">
                      {detailOrder.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                        >
                          <div>
                            <p className="flex flex-wrap items-center gap-1.5 font-bold text-[#21201c]">
                              <span>{item.menuName}</span>
                              {item.menuId === null ? (
                                <span className="rounded-full border border-[#e6b400] bg-[#fef7d6] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5c4000]">
                                  Menu Manual
                                </span>
                              ) : null}
                            </p>
                            <p className="text-xs text-[#63635e]">
                              <span className="font-mono font-bold text-[#9e1b32]">
                                {item.portion} Box
                              </span>
                              {isAdmin && typeof item.unitPrice === 'number'
                                ? ` × ${formatRupiah(item.unitPrice)}`
                                : ''}
                              {item.notes ? ` · ${item.notes}` : ''}
                            </p>
                          </div>
                          {isAdmin && typeof item.subtotal === 'number' ? (
                            <span className="font-mono font-bold tabular-nums text-[#21201c]">
                              {formatRupiah(item.subtotal)}
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Recipe Warnings */}
                  {detailOrder.recipeWarnings.length > 0 ? (
                    <StatusBanner
                      tone="warning"
                      title="Peringatan resep belum lengkap"
                      detail={detailOrder.recipeWarnings
                        .map((w) => `${w.menuName}: ${w.message}`)
                        .join(' · ')}
                    />
                  ) : null}

                  {/* Calculated Ingredients */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#21201c]">
                        Kebutuhan Bahan Baku Dapur
                      </h3>
                      {calculatorMenuItem ? (
                        <Link
                          href={`/menu?menuId=${encodeURIComponent(calculatorMenuItem.menuId)}&portions=${calculatorMenuItem.portion}`}
                          className="inline-flex min-h-[44px] items-center gap-1 text-xs font-bold text-[#9e1b32] hover:underline"
                        >
                          <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Buka di Kalkulator</span>
                        </Link>
                      ) : null}
                    </div>
                    {detailOrder.ingredients.length === 0 ? (
                      <p className="rounded-lg border border-[#dad9d6] bg-[#f9f9f8] p-3 text-xs text-[#63635e]">
                        Belum ada rincian bahan baku karena menu pada pesanan ini belum memiliki
                        resep standar.
                      </p>
                    ) : (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {detailOrder.ingredients.map((ing) => (
                          <div
                            key={ing.ingredientId || ing.name}
                            className="flex items-center justify-between rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <p className="font-bold text-[#21201c]">{ing.name}</p>
                              <p className="text-[11px] text-[#63635e]">
                                Dasar: {formatQuantity(ing.baseAmount)} {ing.baseUnit}
                              </p>
                            </div>
                            <span className="font-mono text-sm font-bold tabular-nums text-[#9e1b32]">
                              {formatQuantity(ing.displayAmount)} {ing.displayUnit}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Invoice Reference */}
                  {detailOrder.invoice ? (
                    <div className="rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                            Referensi Invoice
                          </p>
                          <p className="font-mono text-sm font-bold text-[#21201c]">
                            {detailOrder.invoice.invoiceNumber}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'rounded-full border px-2.5 py-0.5 text-xs font-bold',
                            PAYMENT_STATUS_META[detailOrder.invoice.paymentStatus].badgeClass,
                          )}
                        >
                          {PAYMENT_STATUS_META[detailOrder.invoice.paymentStatus].label}
                        </span>
                      </div>

                      {isAdmin && typeof detailOrder.invoice.totalAmount === 'number' ? (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[#dad9d6] pt-3 text-xs tabular-nums sm:grid-cols-3">
                          <div>
                            <span className="text-[#63635e]">Total Tagihan</span>
                            <p className="font-mono font-bold text-[#21201c]">
                              {formatRupiah(detailOrder.invoice.totalAmount)}
                            </p>
                          </div>
                          <div>
                            <span className="text-[#63635e]">Sudah Dibayar</span>
                            <p className="font-mono font-bold text-[#166534]">
                              {formatRupiah(detailOrder.invoice.paidAmount ?? 0)}
                            </p>
                          </div>
                          <div>
                            <span className="text-[#63635e]">Sisa Tagihan</span>
                            <p className="font-mono font-bold text-[#9e1b32]">
                              {formatRupiah(detailOrder.invoice.remainingBalance ?? 0)}
                            </p>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Footer Actions inside Detail Modal */}
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#dad9d6] pt-4">
                    {detailOrder.status === 'DRAFT' ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] gap-1.5"
                        onClick={() => openEditOrderModal(detailOrder)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        <span>Ubah Pesanan</span>
                      </Button>
                    ) : null}
                    {isAdmin && detailOrder.invoice ? (
                      <Link
                        href={`/tagihan?invoiceId=${encodeURIComponent(detailOrder.invoice.id)}`}
                        className={cn(
                          buttonVariants({
                            variant:
                              detailOrder.status === 'DRAFT' &&
                              !isOrderDpSatisfied(detailOrder.invoice)
                                ? 'default'
                                : 'outline',
                          }),
                          'min-h-[44px] gap-1.5',
                        )}
                      >
                        <Receipt className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {detailOrder.status === 'DRAFT' &&
                          !isOrderDpSatisfied(detailOrder.invoice)
                            ? 'Catat DP 60%'
                            : 'Buka Halaman Tagihan'}
                        </span>
                      </Link>
                    ) : null}
                    {ORDER_TRANSITION_ACTIONS[detailOrder.status]
                      .filter(
                        (action) =>
                          action.nextStatus !== 'CANCELLED' &&
                          !(
                            detailOrder.status === 'DRAFT' &&
                            action.nextStatus === 'CONFIRMED' &&
                            !isOrderDpSatisfied(detailOrder.invoice)
                          ),
                      )
                      .map((action) => (
                        <Button
                          key={action.nextStatus}
                          type="button"
                          disabled={transitioningOrderId === detailOrder.id}
                          variant={action.variant === 'primary' ? 'default' : 'secondary'}
                          className={cn(
                            'min-h-[44px] gap-1.5 font-bold',
                            action.variant === 'success' &&
                              'bg-[#166534] text-white hover:bg-[#14532d]',
                            action.variant === 'dark' &&
                              'bg-[#21201c] text-white hover:bg-[#3a3832]',
                          )}
                          onClick={() =>
                            void handleStatusTransition(
                              detailOrder.id,
                              detailOrder.orderNumber,
                              action.nextStatus,
                            )
                          }
                        >
                          {action.nextStatus === 'READY' ? (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          ) : action.nextStatus === 'DELIVERED' ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : null}
                          <span>
                            {transitioningOrderId === detailOrder.id
                              ? 'Memproses...'
                              : action.label}
                          </span>
                        </Button>
                      ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal: Create / Edit Order */}
      {isFormModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-form-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="order-form-modal-title" className="text-base font-bold text-[#21201c]">
                  {editingOrder ? `Ubah Pesanan ${editingOrder.orderNumber}` : 'Buat Pesanan Baru'}
                </h2>
                <p className="text-xs text-[#63635e]">
                  Harga katalog dihitung otomatis dari server. ADMIN dapat menambah menu manual
                  dengan harga khusus; invoice langsung diterbitkan.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmittingForm}
                onClick={() => setIsFormModalOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup form pesanan"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitOrderForm(e)}
              className="space-y-4 p-5"
              noValidate
            >
              {menusLoadError ? (
                <StatusBanner
                  tone="error"
                  title="Daftar menu aktif belum termuat"
                  detail={menusLoadError}
                />
              ) : null}

              {formSubmitError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal menyimpan pesanan"
                  detail={formSubmitError}
                />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="order-cust-name"
                    className="block text-xs font-bold text-[#21201c]"
                  >
                    Nama Pemesan / Instansi <span className="text-[#b91c1c]">*</span>
                  </label>
                  <input
                    id="order-cust-name"
                    type="text"
                    value={formData.customerName}
                    disabled={isSubmittingForm}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, customerName: e.target.value }))
                    }
                    placeholder="Contoh: Ibu Rahmawati / Kantor Kecamatan"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2',
                      formErrors.customerName
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.customerName ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{formErrors.customerName}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="order-cust-phone"
                    className="block text-xs font-bold text-[#21201c]"
                  >
                    No. Telepon / WhatsApp (Opsional)
                  </label>
                  <input
                    id="order-cust-phone"
                    type="tel"
                    value={formData.customerPhone}
                    disabled={isSubmittingForm}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, customerPhone: e.target.value }))
                    }
                    placeholder="Contoh: 081234567890"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 font-mono text-sm text-[#21201c] focus:outline-none focus:ring-2',
                      formErrors.customerPhone
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.customerPhone ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{formErrors.customerPhone}</p>
                  ) : null}
                </div>
              </div>

              {/* Order Menu Items */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#21201c]">
                    Pilihan Paket Menu & Porsi <span className="text-[#b91c1c]">*</span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] gap-1 text-xs font-bold"
                    disabled={
                      isSubmittingForm ||
                      isItemsLockedForStaff ||
                      (!isAdmin && activeMenus.length === 0)
                    }
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        items: [
                          ...prev.items,
                          {
                            rowKey: `order-item-${Date.now()}-${prev.items.length}`,
                            mode: 'catalog',
                            menuId: activeMenus[0]?.id ?? '',
                            menuName: '',
                            unitPriceInput: '',
                            portionInput: '50',
                            notes: '',
                          },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Menu</span>
                  </Button>
                </div>

                {isItemsLockedForStaff ? (
                  <p className="rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-3 py-2 text-xs text-[#4b4943]">
                    Pesanan ini berisi menu manual yang hanya dapat diubah oleh ADMIN. Anda tetap
                    dapat mengubah data pemesan, tanggal/jam, alamat, dan catatan.
                  </p>
                ) : null}

                {formErrors.items ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{formErrors.items}</p>
                ) : null}

                <div className="space-y-3">
                  {formData.items.map((row, idx) => {
                    const isRowReadOnly =
                      isItemsLockedForStaff || (!isAdmin && row.mode === 'manual');
                    return (
                      <div
                        key={row.rowKey}
                        className="space-y-2.5 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#4b4943]">
                            Menu #{idx + 1}
                            {row.mode === 'manual' ? ' · Manual' : ''}
                          </span>
                          {isAdmin ? (
                            <div
                              role="group"
                              aria-label={`Mode menu #${idx + 1}`}
                              className="inline-flex rounded-lg border border-[#dad9d6] bg-white p-0.5"
                            >
                              {(
                                [
                                  { key: 'catalog', label: 'Katalog' },
                                  { key: 'manual', label: 'Manual' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  disabled={isSubmittingForm}
                                  aria-pressed={row.mode === opt.key}
                                  onClick={() =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      items: prev.items.map((item) =>
                                        item.rowKey === row.rowKey && item.mode !== opt.key
                                          ? {
                                              ...item,
                                              mode: opt.key,
                                              menuId:
                                                opt.key === 'catalog'
                                                  ? item.menuId || activeMenus[0]?.id || ''
                                                  : '',
                                              menuName: '',
                                              unitPriceInput: '',
                                            }
                                          : item,
                                      ),
                                    }))
                                  }
                                  className={cn(
                                    'min-h-[36px] rounded-md px-2.5 text-xs font-bold transition',
                                    row.mode === opt.key
                                      ? 'bg-[#fbcc04] text-[#21201c]'
                                      : 'text-[#57534e] hover:text-[#21201c]',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        {formErrors[`item-mode-${idx}`] ? (
                          <p className="text-xs font-medium text-[#b91c1c]">
                            {formErrors[`item-mode-${idx}`]}
                          </p>
                        ) : null}

                        <div className="grid gap-3 sm:grid-cols-12">
                          {row.mode === 'manual' ? (
                            <>
                              <div
                                className={cn(
                                  'space-y-1',
                                  isAdmin ? 'sm:col-span-5' : 'sm:col-span-8',
                                )}
                              >
                                <label
                                  htmlFor={`order-menu-name-${row.rowKey}`}
                                  className="block text-xs font-semibold text-[#4b4943]"
                                >
                                  Nama Menu Manual
                                </label>
                                <input
                                  id={`order-menu-name-${row.rowKey}`}
                                  type="text"
                                  maxLength={120}
                                  value={row.menuName}
                                  readOnly={isRowReadOnly}
                                  disabled={isSubmittingForm || isRowReadOnly}
                                  onChange={(e) =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      items: prev.items.map((item) =>
                                        item.rowKey === row.rowKey
                                          ? { ...item, menuName: e.target.value }
                                          : item,
                                      ),
                                    }))
                                  }
                                  placeholder="Contoh: Nasi Liwet Spesial"
                                  className={cn(
                                    'min-h-[44px] w-full rounded-lg border bg-white px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-[#f1f0ef] disabled:text-[#63635e]',
                                    formErrors[`item-name-${idx}`]
                                      ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                                      : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                                  )}
                                />
                                {formErrors[`item-name-${idx}`] ? (
                                  <p className="text-xs font-medium text-[#b91c1c]">
                                    {formErrors[`item-name-${idx}`]}
                                  </p>
                                ) : null}
                              </div>

                              {isAdmin ? (
                                <div className="space-y-1 sm:col-span-3">
                                  <label
                                    htmlFor={`order-menu-price-${row.rowKey}`}
                                    className="block text-xs font-semibold text-[#4b4943]"
                                  >
                                    Harga Satuan (Rp)
                                  </label>
                                  <input
                                    id={`order-menu-price-${row.rowKey}`}
                                    type="number"
                                    min={0}
                                    max={MAX_MANUAL_UNIT_PRICE}
                                    step={1}
                                    value={row.unitPriceInput}
                                    disabled={isSubmittingForm}
                                    onChange={(e) =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        items: prev.items.map((item) =>
                                          item.rowKey === row.rowKey
                                            ? { ...item, unitPriceInput: e.target.value }
                                            : item,
                                        ),
                                      }))
                                    }
                                    placeholder="25000"
                                    className={cn(
                                      'min-h-[44px] w-full rounded-lg border bg-white px-3 font-mono text-sm text-[#21201c] focus:outline-none focus:ring-2',
                                      formErrors[`item-price-${idx}`]
                                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                                    )}
                                  />
                                  {formErrors[`item-price-${idx}`] ? (
                                    <p className="text-xs font-medium text-[#b91c1c]">
                                      {formErrors[`item-price-${idx}`]}
                                    </p>
                                  ) : null}
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <div className="space-y-1 sm:col-span-7">
                              <label
                                htmlFor={`order-menu-${row.rowKey}`}
                                className="block text-xs font-semibold text-[#4b4943]"
                              >
                                Menu #{idx + 1}
                              </label>
                              <select
                                id={`order-menu-${row.rowKey}`}
                                value={row.menuId}
                                disabled={
                                  isSubmittingForm || isRowReadOnly || activeMenus.length === 0
                                }
                                onChange={(e) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    items: prev.items.map((item) =>
                                      item.rowKey === row.rowKey
                                        ? { ...item, menuId: e.target.value }
                                        : item,
                                    ),
                                  }))
                                }
                                className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] disabled:cursor-not-allowed disabled:bg-[#f1f0ef] disabled:text-[#63635e]"
                              >
                                {activeMenus.length === 0 ? (
                                  <option value="">Memuat daftar menu...</option>
                                ) : (
                                  activeMenus.map((menu) => (
                                    <option key={menu.id} value={menu.id}>
                                      {isAdmin
                                        ? `${menu.name} (${formatRupiah(menu.price)})`
                                        : menu.name}
                                    </option>
                                  ))
                                )}
                              </select>
                              {formErrors[`item-menu-${idx}`] ? (
                                <p className="text-xs font-medium text-[#b91c1c]">
                                  {formErrors[`item-menu-${idx}`]}
                                </p>
                              ) : null}
                            </div>
                          )}

                          <div
                            className={cn(
                              'space-y-1',
                              row.mode === 'manual' ? 'sm:col-span-3' : 'sm:col-span-4',
                            )}
                          >
                            <label
                              htmlFor={`order-portion-${row.rowKey}`}
                              className="block text-xs font-semibold text-[#4b4943]"
                            >
                              Jumlah Porsi (Box)
                            </label>
                            <input
                              id={`order-portion-${row.rowKey}`}
                              type="number"
                              min={1}
                              step={1}
                              value={row.portionInput}
                              readOnly={isRowReadOnly}
                              disabled={isSubmittingForm || isRowReadOnly}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  items: prev.items.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, portionInput: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 font-mono text-sm font-bold text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] disabled:cursor-not-allowed disabled:bg-[#f1f0ef] disabled:text-[#63635e]"
                            />
                            {formErrors[`item-portion-${idx}`] ? (
                              <p className="text-xs font-medium text-[#b91c1c]">
                                {formErrors[`item-portion-${idx}`]}
                              </p>
                            ) : null}
                          </div>

                          {formData.items.length > 1 && !isRowReadOnly ? (
                            <div className="flex items-end justify-end sm:col-span-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-[44px] w-[44px] text-[#b91c1c] hover:bg-[#fef2f2]"
                                aria-label={`Hapus menu #${idx + 1}`}
                                disabled={isSubmittingForm}
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    items: prev.items.filter((item) => item.rowKey !== row.rowKey),
                                  }))
                                }
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-[#63635e]">
                            Pilih cepat:
                          </span>
                          {QUICK_PORTIONS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={isSubmittingForm || isRowReadOnly}
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  items: prev.items.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, portionInput: String(preset) }
                                      : item,
                                  ),
                                }))
                              }
                              className={cn(
                                'min-h-[36px] rounded-md border px-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60',
                                Number(row.portionInput) === preset
                                  ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c]'
                                  : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                              )}
                            >
                              {preset} Box
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`order-item-notes-${row.rowKey}`}
                            className="block text-xs font-semibold text-[#4b4943]"
                          >
                            Catatan Item (Opsional)
                          </label>
                          <input
                            id={`order-item-notes-${row.rowKey}`}
                            type="text"
                            value={row.notes}
                            readOnly={isRowReadOnly}
                            disabled={isSubmittingForm || isRowReadOnly}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                items: prev.items.map((item) =>
                                  item.rowKey === row.rowKey
                                    ? { ...item, notes: e.target.value }
                                    : item,
                                ),
                              }))
                            }
                            placeholder="Contoh: sambal dipisah, tanpa daun bawang"
                            className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] disabled:cursor-not-allowed disabled:bg-[#f1f0ef] disabled:text-[#63635e]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="order-event-date"
                    className="block text-xs font-bold text-[#21201c]"
                  >
                    Tanggal Pengantaran <span className="text-[#b91c1c]">*</span>
                  </label>
                  <input
                    id="order-event-date"
                    type="date"
                    value={formData.eventDate}
                    disabled={isSubmittingForm}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, eventDate: e.target.value }))
                    }
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2',
                      formErrors.eventDate
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.eventDate ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{formErrors.eventDate}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="order-event-time"
                    className="block text-xs font-bold text-[#21201c]"
                  >
                    Jam Kirim (WIB) <span className="text-[#b91c1c]">*</span>
                  </label>
                  <input
                    id="order-event-time"
                    type="time"
                    value={formData.eventTime}
                    disabled={isSubmittingForm}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, eventTime: e.target.value }))
                    }
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2',
                      formErrors.eventTime
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.eventTime ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{formErrors.eventTime}</p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="order-address" className="block text-xs font-bold text-[#21201c]">
                  Alamat Pengantaran <span className="text-[#b91c1c]">*</span>
                </label>
                <input
                  id="order-address"
                  type="text"
                  value={formData.deliveryAddress}
                  disabled={isSubmittingForm}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, deliveryAddress: e.target.value }))
                  }
                  placeholder="Contoh: Jl. Kaliurang KM 6, Sleman, Yogyakarta"
                  className={cn(
                    'min-h-[44px] w-full rounded-lg border px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2',
                    formErrors.deliveryAddress
                      ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                      : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                  )}
                />
                {formErrors.deliveryAddress ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{formErrors.deliveryAddress}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="order-notes" className="block text-xs font-bold text-[#21201c]">
                  Catatan Khusus (Opsional)
                </label>
                <input
                  id="order-notes"
                  type="text"
                  value={formData.notes}
                  disabled={isSubmittingForm}
                  onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contoh: Sambal dipisah, sertakan sendok dan tisu per box"
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>

              {isAdmin ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-4 py-3">
                  <div>
                    <span className="block text-xs font-bold text-[#21201c]">
                      Estimasi Total Tagihan
                    </span>
                    <span className="text-[11px] text-[#63635e]">
                      Estimasi dari harga katalog/menu manual; total akhir diverifikasi server.
                    </span>
                  </div>
                  <span className="font-mono text-base font-bold tabular-nums text-[#21201c]">
                    {formatRupiah(estimatedTotal)}
                  </span>
                </div>
              ) : null}

              <div className="flex flex-col-reverse gap-2 border-t border-[#dad9d6] pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isSubmittingForm}
                  onClick={() => setIsFormModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  className="min-h-[44px]"
                  disabled={isSubmittingForm || (!isAdmin && activeMenus.length === 0)}
                >
                  {isSubmittingForm
                    ? 'Menyimpan...'
                    : editingOrder
                      ? 'Simpan Perubahan'
                      : 'Simpan Pesanan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Confirm Cancel Order */}
      {confirmCancelOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-order-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#dad9d6] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#fef2f2] text-[#b91c1c]">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 id="cancel-order-title" className="text-base font-bold text-[#21201c]">
                  Batalkan Pesanan {confirmCancelOrder.orderNumber}?
                </h2>
                <p className="text-sm text-[#63635e]">
                  Pesanan yang sudah dibatalkan berstatus final dan tidak dapat diaktifkan kembali.
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                disabled={transitioningOrderId === confirmCancelOrder.id}
                onClick={() => setConfirmCancelOrder(null)}
              >
                Kembali
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="min-h-[44px]"
                disabled={transitioningOrderId === confirmCancelOrder.id}
                onClick={() =>
                  void handleStatusTransition(
                    confirmCancelOrder.id,
                    confirmCancelOrder.orderNumber,
                    'CANCELLED',
                  )
                }
              >
                {transitioningOrderId === confirmCancelOrder.id
                  ? 'Membatalkan...'
                  : 'Ya, Batalkan Pesanan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function OrdersPage() {
  return (
    <React.Suspense
      fallback={
        <StatusBanner
          tone="loading"
          title="Memuat halaman pesanan..."
          detail="Menyiapkan daftar pesanan dan jadwal produksi dapur."
        />
      }
    >
      <OrdersPageContent />
    </React.Suspense>
  );
}
