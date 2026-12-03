'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, Clock, MapPin, Plus, Search, UtensilsCrossed, X } from 'lucide-react';
import {
  MOCK_MENUS,
  MOCK_ORDERS,
  ORDER_STATUS_META,
  calculateMinimumDp,
  formatRupiah,
  formatTanggalIndonesia,
  type MockOrder,
  type OrderStatus,
} from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

interface NewOrderFormData {
  customerAlias: string;
  customerPhone: string;
  menuId: string;
  portions: number | string;
  eventDate: string;
  eventTime: string;
  deliveryArea: string;
  notes: string;
}

const INITIAL_FORM: NewOrderFormData = {
  customerAlias: '',
  customerPhone: '',
  menuId: MOCK_MENUS[0].id,
  portions: 50,
  eventDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  eventTime: '11:00',
  deliveryArea: '',
  notes: '',
};

export default function OrdersPage() {
  const [orders, setOrders] = React.useState<readonly MockOrder[]>(MOCK_ORDERS);
  const [filterStatus, setFilterStatus] = React.useState<string>('ALL');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [feedbackMessage, setFeedbackMessage] = React.useState<string | null>(null);

  // New order modal state
  const [isNewOrderOpen, setIsNewOrderOpen] = React.useState(false);
  const [formData, setFormData] = React.useState<NewOrderFormData>(INITIAL_FORM);
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});

  // Close modal on Escape
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isNewOrderOpen) {
        setIsNewOrderOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNewOrderOpen]);

  const filteredOrders = React.useMemo(() => {
    return orders.filter((order) => {
      const matchStatus = filterStatus === 'ALL' ? true : order.status === filterStatus;
      const matchSearch =
        searchQuery === ''
          ? true
          : order.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
            order.customerAlias.toLowerCase().includes(searchQuery.toLowerCase()) ||
            order.menuName.toLowerCase().includes(searchQuery.toLowerCase());
      return matchStatus && matchSearch;
    });
  }, [orders, filterStatus, searchQuery]);

  const updateOrderStatus = (orderId: string, nextStatus: OrderStatus) => {
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)));
    const target = orders.find((o) => o.id === orderId);
    setFeedbackMessage(
      `Status pesanan ${target?.orderNumber ?? orderId} berhasil diperbarui menjadi "${ORDER_STATUS_META[nextStatus].label}".`,
    );
  };

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};

    if (!formData.customerAlias.trim()) {
      errors.customerAlias = 'Nama pemesan wajib diisi';
    }
    const trimmedPhone = formData.customerPhone.trim();
    if (!trimmedPhone || !/^\+?[0-9]{8,20}$/.test(trimmedPhone)) {
      errors.customerPhone = 'Nomor telepon/WhatsApp wajib diisi (8–20 digit angka)';
    }
    const portionsNum =
      typeof formData.portions === 'number'
        ? formData.portions
        : Number.parseInt(formData.portions, 10);
    if (!Number.isFinite(portionsNum) || portionsNum < 1) {
      errors.portions = 'Jumlah porsi minimal 1 box';
    }
    if (!formData.eventDate) {
      errors.eventDate = 'Tanggal kirim wajib diisi';
    }
    if (!formData.eventTime) {
      errors.eventTime = 'Jam kirim wajib diisi';
    }
    if (!formData.deliveryArea.trim()) {
      errors.deliveryArea = 'Alamat kirim wajib diisi';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const selectedMenu = MOCK_MENUS.find((m) => m.id === formData.menuId) ?? MOCK_MENUS[0];
    const totalAmount = selectedMenu.price * portionsNum;
    const nextOrderNumber = `ORD-2026-${String(orders.length + 1).padStart(3, '0')}`;

    const newOrder: MockOrder = {
      id: `order-${Date.now()}`,
      orderNumber: nextOrderNumber,
      customerAlias: formData.customerAlias.trim(),
      eventDate: formData.eventDate,
      eventTime: formData.eventTime,
      menuId: selectedMenu.id,
      menuName: selectedMenu.name,
      portions: portionsNum,
      totalAmount,
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      deliveryArea: formData.deliveryArea.trim(),
      notes: formData.notes.trim(),
      isSynthetic: true,
    };

    setOrders((prev) => [newOrder, ...prev]);
    setFeedbackMessage(
      `Pesanan baru ${newOrder.orderNumber} untuk ${newOrder.customerAlias} berhasil dibuat.`,
    );
    setIsNewOrderOpen(false);
    setFormData(INITIAL_FORM);
    setFormErrors({});
  };

  const selectedMenuForPreview = MOCK_MENUS.find((m) => m.id === formData.menuId) ?? MOCK_MENUS[0];
  const portionsPreview =
    typeof formData.portions === 'number'
      ? formData.portions
      : Number.parseInt(formData.portions, 10) || 0;
  const estimatedTotal = selectedMenuForPreview.price * portionsPreview;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            Pesanan & Jadwal Produksi
          </h1>
          <p className="mt-0.5 text-xs text-[#63635e] sm:text-sm">
            Daftar pesanan katering aktif, status pembayaran DP, dan kesiapan pengantaran dapur.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setFormData(INITIAL_FORM);
            setFormErrors({});
            setIsNewOrderOpen(true);
          }}
          className="gap-1.5 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Buat Pesanan Baru</span>
        </Button>
      </div>

      {feedbackMessage && (
        <StatusBanner
          tone="success"
          title="Status Pesanan Diperbarui"
          detail={feedbackMessage}
          actionLabel="Tutup"
          onAction={() => setFeedbackMessage(null)}
        />
      )}

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-2xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nomor pesanan, pemesan, atau menu..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#fbcc04] focus:outline-none focus:ring-1 focus:ring-[#fbcc04]"
            />
          </div>

          <div
            className="flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium"
            role="group"
            aria-label="Filter status pesanan"
          >
            {[
              { key: 'ALL', label: 'Semua Pesanan' },
              { key: 'IN_PREPARATION', label: 'Sedang Masak' },
              { key: 'READY', label: 'Siap Kirim' },
              { key: 'DRAFT', label: 'Menunggu DP' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterStatus(tab.key)}
                className={cn(
                  'min-h-[36px] rounded-md px-2.5 py-1 text-xs transition font-medium',
                  filterStatus === tab.key
                    ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Orders List */}
      <div className="space-y-3">
        {filteredOrders.length === 0 ? (
          <Card className="border-slate-200 py-10 text-center rounded-xl bg-white shadow-2xs">
            <CardContent>
              <p className="text-sm font-semibold text-slate-800">
                Tidak ada pesanan yang sesuai dengan filter atau kata kunci pencarian.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3 text-xs font-semibold"
                onClick={() => {
                  setFilterStatus('ALL');
                  setSearchQuery('');
                }}
              >
                Reset Pencarian
              </Button>
            </CardContent>
          </Card>
        ) : (
          filteredOrders.map((order) => {
            const statusInfo = ORDER_STATUS_META[order.status];
            const remainingPayment = Math.max(0, order.totalAmount - order.paidAmount);

            return (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5 transition hover:border-slate-300 shadow-2xs"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2.5 min-w-0 flex-1">
                    {/* Baris 1: Nomor Pesanan + Clean Status Dot */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-medium text-slate-500">
                        {order.orderNumber}
                      </span>
                      <span className="text-slate-300">·</span>
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={cn(
                            'h-2 w-2 rounded-full shrink-0',
                            order.status === 'READY' && 'bg-emerald-500 ring-2 ring-emerald-100',
                            order.status === 'IN_PREPARATION' &&
                              'bg-amber-500 ring-2 ring-amber-100 animate-pulse',
                            order.status === 'DRAFT' && 'bg-slate-400 ring-2 ring-slate-100',
                          )}
                          aria-hidden="true"
                        />
                        <span
                          className={cn(
                            'font-semibold text-xs',
                            order.status === 'READY' && 'text-emerald-700',
                            order.status === 'IN_PREPARATION' && 'text-amber-800',
                            order.status === 'DRAFT' && 'text-slate-600',
                          )}
                        >
                          {statusInfo.label}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">
                        {order.menuName}{' '}
                        <span className="text-[#9e1b32] font-bold font-mono">
                          · {order.portions} Box
                        </span>
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 font-normal">
                        <span className="text-slate-400">Pemesan:</span>{' '}
                        <span className="font-semibold text-slate-800">{order.customerAlias}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-y-1.5 gap-x-4 text-xs text-slate-600 font-normal">
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span>
                          <span className="text-slate-400">Jadwal Kirim:</span>{' '}
                          <span className="font-semibold text-slate-800">
                            {formatTanggalIndonesia(order.eventDate)}
                          </span>{' '}
                          · Pukul{' '}
                          <span className="font-mono font-semibold text-slate-800">
                            {order.eventTime}
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span>
                          <span className="text-slate-400">Alamat Kirim:</span>{' '}
                          <span className="font-medium text-slate-800">{order.deliveryArea}</span>
                        </span>
                      </div>
                    </div>

                    {order.notes && (
                      <div className="rounded-md border-l-2 border-amber-500 bg-amber-50/60 pl-2.5 py-1 pr-3 text-xs text-amber-950">
                        <span className="font-bold text-amber-900">Catatan Khusus:</span>{' '}
                        <span className="text-amber-800">{order.notes}</span>
                      </div>
                    )}
                  </div>

                  {/* Operational Quick Actions & Financials */}
                  <div className="flex flex-col gap-2.5 sm:items-end shrink-0 pt-1 lg:pt-0">
                    <div className="text-left sm:text-right">
                      <span className="text-[11px] font-medium text-slate-400">Total Tagihan</span>
                      <p className="text-lg sm:text-xl font-bold font-mono text-slate-900">
                        {formatRupiah(order.totalAmount)}
                      </p>
                      <div className="mt-0.5 flex items-center sm:justify-end gap-1.5 text-[11px] font-medium">
                        {order.paymentStatus === 'PARTIALLY_PAID' && (
                          <>
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-slate-600">
                              DP Masuk{' '}
                              <strong className="text-amber-800 font-semibold">
                                {formatRupiah(order.paidAmount)}
                              </strong>{' '}
                              (Sisa: {formatRupiah(remainingPayment)})
                            </span>
                          </>
                        )}
                        {order.paymentStatus === 'PAID' && (
                          <>
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-emerald-700 font-semibold">Lunas 100%</span>
                          </>
                        )}
                        {order.paymentStatus === 'UNPAID' && (
                          <>
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="text-rose-600 font-medium">
                              Belum Bayar DP (Min.{' '}
                              {formatRupiah(calculateMinimumDp(order.totalAmount))})
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Link
                        href={`/menu?menuId=${order.menuId}&portions=${order.portions}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition"
                      >
                        <UtensilsCrossed
                          className="h-3.5 w-3.5 text-[#9e1b32]"
                          aria-hidden="true"
                        />
                        <span>Hitung Bahan Dapur</span>
                      </Link>

                      {order.status === 'IN_PREPARATION' && (
                        <button
                          type="button"
                          onClick={() => updateOrderStatus(order.id, 'READY')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-800 transition"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tandai Siap Diantar</span>
                        </button>
                      )}

                      {order.status === 'READY' && (
                        <button
                          type="button"
                          onClick={() => updateOrderStatus(order.id, 'DELIVERED')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-slate-800 transition"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tandai Sudah Terkirim</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal: Buat Pesanan Baru */}
      {isNewOrderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="modal-title" className="text-base font-bold text-slate-900">
                  Buat Pesanan Baru
                </h2>
                <p className="text-xs text-slate-500">
                  Input data pesanan katering dan jadwal produksi dapur.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewOrderOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label="Tutup form pesanan baru"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="space-y-4 p-5" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="customerAlias"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Nama Pemesan / Instansi <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="customerAlias"
                    type="text"
                    value={formData.customerAlias}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, customerAlias: e.target.value }))
                    }
                    placeholder="Contoh: Ibu Rina / Kantor Kecamatan"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-1',
                      formErrors.customerAlias
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.customerAlias && (
                    <p className="text-[11px] text-rose-600 font-medium">
                      {formErrors.customerAlias}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="customerPhone"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    No. Telepon / WhatsApp <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="customerPhone"
                    type="tel"
                    value={formData.customerPhone}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, customerPhone: e.target.value }))
                    }
                    placeholder="Contoh: 081234567890"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 py-2 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-1',
                      formErrors.customerPhone
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.customerPhone && (
                    <p className="text-[11px] text-rose-600 font-medium">
                      {formErrors.customerPhone}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="menuSelect"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Pilihan Paket Menu <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="menuSelect"
                    value={formData.menuId}
                    onChange={(e) => setFormData((prev) => ({ ...prev, menuId: e.target.value }))}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#fbcc04] focus:outline-none focus:ring-1 focus:ring-[#fbcc04]"
                  >
                    {MOCK_MENUS.map((menu) => (
                      <option key={menu.id} value={menu.id}>
                        {menu.name} ({formatRupiah(menu.price)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="portions" className="block text-xs font-semibold text-slate-700">
                    Jumlah Porsi (Box) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="portions"
                    type="number"
                    min={1}
                    value={formData.portions}
                    onChange={(e) => setFormData((prev) => ({ ...prev, portions: e.target.value }))}
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 focus:outline-none focus:ring-1',
                      formErrors.portions
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.portions && (
                    <p className="text-[11px] text-rose-600 font-medium">{formErrors.portions}</p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="eventDate" className="block text-xs font-semibold text-slate-700">
                    Tanggal Pengantaran <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="eventDate"
                    type="date"
                    value={formData.eventDate}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, eventDate: e.target.value }))
                    }
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-1',
                      formErrors.eventDate
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.eventDate && (
                    <p className="text-[11px] text-rose-600 font-medium">{formErrors.eventDate}</p>
                  )}
                </div>

                <div className="space-y-1">
                  <label htmlFor="eventTime" className="block text-xs font-semibold text-slate-700">
                    Jam Kirim <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="eventTime"
                    type="time"
                    value={formData.eventTime}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, eventTime: e.target.value }))
                    }
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-1',
                      formErrors.eventTime
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {formErrors.eventTime && (
                    <p className="text-[11px] text-rose-600 font-medium">{formErrors.eventTime}</p>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="deliveryArea"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Alamat Pengantaran <span className="text-rose-500">*</span>
                </label>
                <input
                  id="deliveryArea"
                  type="text"
                  value={formData.deliveryArea}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, deliveryArea: e.target.value }))
                  }
                  placeholder="Contoh: Jl. Melati No. 12, Kota Bandung"
                  className={cn(
                    'min-h-[44px] w-full rounded-lg border px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-1',
                    formErrors.deliveryArea
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                      : 'border-slate-200 focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                  )}
                />
                {formErrors.deliveryArea && (
                  <p className="text-[11px] text-rose-600 font-medium">{formErrors.deliveryArea}</p>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="notes" className="block text-xs font-semibold text-slate-700">
                  Catatan Khusus (Opsional)
                </label>
                <input
                  id="notes"
                  type="text"
                  value={formData.notes}
                  onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contoh: Sambal dipisah, minta sendok plastik"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#fbcc04] focus:outline-none focus:ring-1 focus:ring-[#fbcc04]"
                />
              </div>

              {/* Ringkasan Estimasi Biaya */}
              <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-4 py-2.5">
                <span className="text-xs text-slate-600 font-medium">Estimasi Total Tagihan</span>
                <span className="text-sm font-bold font-mono text-slate-900">
                  {formatRupiah(estimatedTotal)}
                </span>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-2 sm:flex-row sm:items-center sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => setIsNewOrderOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" className="min-h-[44px]">
                  Simpan Pesanan
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
