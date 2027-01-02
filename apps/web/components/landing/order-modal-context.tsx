'use client';

import * as React from 'react';
import {
  DEFAULT_ORDER_PAKET,
  ORDER_SELECT_OPTIONS,
  buildOrderFormWhatsAppMessage,
  buildWhatsAppUrl,
} from '@/lib/catalog-data';

interface OrderModalContextValue {
  readonly openOrderModal: (defaultPaket?: string) => void;
}

const OrderModalContext = React.createContext<OrderModalContextValue | null>(null);

export function useOrderModal(): OrderModalContextValue {
  const ctx = React.useContext(OrderModalContext);
  if (!ctx) {
    throw new Error('useOrderModal must be used inside OrderModalProvider');
  }
  return ctx;
}

export interface OrderTriggerButtonProps {
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly defaultPaket?: string;
  readonly style?: React.CSSProperties;
  readonly id?: string;
  readonly onBeforeOpen?: () => void;
}

export function OrderTriggerButton({
  children,
  className = 'btn btn-primary',
  defaultPaket,
  style,
  id,
  onBeforeOpen,
}: OrderTriggerButtonProps) {
  const { openOrderModal } = useOrderModal();
  return (
    <button
      type="button"
      id={id}
      className={className}
      style={style}
      onClick={() => {
        onBeforeOpen?.();
        openOrderModal(defaultPaket);
      }}
    >
      {children}
    </button>
  );
}

export function OrderModalProvider({ children }: { readonly children: React.ReactNode }) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [nama, setNama] = React.useState('');
  const [wa, setWa] = React.useState('');
  const [tanggal, setTanggal] = React.useState('');
  const [jam, setJam] = React.useState('');
  const [paket, setPaket] = React.useState<string>(DEFAULT_ORDER_PAKET);
  const [porsi, setPorsi] = React.useState('');
  const [alamat, setAlamat] = React.useState('');
  const [catatan, setCatatan] = React.useState('');

  const namaInputRef = React.useRef<HTMLInputElement>(null);
  const lastTriggerRef = React.useRef<HTMLElement | null>(null);

  const openOrderModal = React.useCallback((defaultPaket?: string) => {
    if (document.activeElement instanceof HTMLElement) {
      lastTriggerRef.current = document.activeElement;
    }
    if (defaultPaket && ORDER_SELECT_OPTIONS.includes(defaultPaket)) {
      setPaket(defaultPaket);
    }
    setIsOpen(true);
  }, []);

  const closeOrderModal = React.useCallback(() => {
    setIsOpen(false);
    requestAnimationFrame(() => {
      lastTriggerRef.current?.focus();
    });
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      namaInputRef.current?.focus();
    }, 60);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeOrderModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, closeOrderModal]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = buildOrderFormWhatsAppMessage({
      nama,
      wa,
      paket,
      tanggal,
      jam,
      porsi,
      alamat,
      catatan,
    });
    window.open(buildWhatsAppUrl(text), '_blank', 'noopener,noreferrer');
    closeOrderModal();
  };

  const contextValue = React.useMemo(() => ({ openOrderModal }), [openOrderModal]);

  return (
    <OrderModalContext.Provider value={contextValue}>
      {children}

      <div
        id="order-modal"
        className={`modal-backdrop${isOpen ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-modal-title"
        aria-hidden={!isOpen}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeOrderModal();
          }
        }}
      >
        <div className="modal-dialog surface-overlay">
          <div className="modal-head">
            <div>
              <h2 id="order-modal-title" className="modal-title">
                Form Pemesanan Cepat
              </h2>
              <p className="modal-sub">
                Isi rincian acara Anda untuk langsung mengirim pesan ke WhatsApp Admin.
              </p>
            </div>
            <button
              type="button"
              id="order-close"
              className="btn btn-ghost btn-icon"
              aria-label="Tutup form pemesanan"
              onClick={closeOrderModal}
            >
              ✕
            </button>
          </div>

          <form
            id="order-form"
            className="modal-body"
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            onSubmit={handleSubmit}
          >
            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="f-nama" className="field-label">
                  Nama lengkap
                </label>
                <input
                  ref={namaInputRef}
                  id="f-nama"
                  type="text"
                  required
                  placeholder="Contoh: Ibu Ratna"
                  className="field-well"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="f-wa" className="field-label">
                  Nomor WhatsApp
                </label>
                <input
                  id="f-wa"
                  type="tel"
                  required
                  placeholder="08xxxxxxxxxx"
                  className="field-well tabular"
                  value={wa}
                  onChange={(e) => setWa(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2 form-grid-2-keep">
              <div className="field-group">
                <label htmlFor="f-tanggal" className="field-label">
                  Tanggal acara
                </label>
                <input
                  id="f-tanggal"
                  type="date"
                  required
                  className="field-well"
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="f-jam" className="field-label">
                  Jam acara (WIB)
                </label>
                <input
                  id="f-jam"
                  type="time"
                  required
                  className="field-well tabular"
                  value={jam}
                  onChange={(e) => setJam(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="f-paket" className="field-label">
                  Jenis paket
                </label>
                <select
                  id="f-paket"
                  className="field-well"
                  value={paket}
                  onChange={(e) => setPaket(e.target.value)}
                >
                  {ORDER_SELECT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="f-porsi" className="field-label">
                  Perkiraan porsi
                </label>
                <input
                  id="f-porsi"
                  type="number"
                  min={1}
                  placeholder="Contoh: 100"
                  className="field-well tabular"
                  value={porsi}
                  onChange={(e) => setPorsi(e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="f-alamat" className="field-label">
                Alamat / kecamatan
              </label>
              <input
                id="f-alamat"
                type="text"
                placeholder="Contoh: Depok, Sleman"
                className="field-well"
                value={alamat}
                onChange={(e) => setAlamat(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="f-catatan" className="field-label">
                Catatan / request menu
              </label>
              <textarea
                id="f-catatan"
                rows={3}
                placeholder="Tulis permintaan lauk, tingkat pedas, atau kartu ucapan..."
                className="field-well"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{ width: '100%', marginTop: 4 }}
            >
              Kirim Rincian ke WhatsApp
            </button>
          </form>
        </div>
      </div>
    </OrderModalContext.Provider>
  );
}
