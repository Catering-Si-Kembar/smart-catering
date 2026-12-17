'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { GALLERY_ITEMS, type GalleryItem } from '@/lib/catalog-data';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

type GalleryCategoryFilter = 'semua' | GalleryItem['cat'];

const GALLERY_TABS: readonly { readonly id: GalleryCategoryFilter; readonly label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'nasiboks', label: 'Nasi & Snack Boks' },
  { id: 'prasmanan', label: 'Prasmanan' },
  { id: 'tasyakuran', label: 'Tasyakuran' },
  { id: 'tumpeng', label: 'Tumpeng' },
];

export function GallerySection() {
  const [activeCat, setActiveCat] = React.useState<GalleryCategoryFilter>('semua');
  const [lightboxIdx, setLightboxIdx] = React.useState<number | null>(null);
  const lastTriggerRef = React.useRef<HTMLElement | null>(null);
  const closeBtnRef = React.useRef<HTMLButtonElement>(null);

  const filtered = React.useMemo(
    () =>
      activeCat === 'semua'
        ? GALLERY_ITEMS
        : GALLERY_ITEMS.filter((item) => item.cat === activeCat),
    [activeCat],
  );

  const activeItem = lightboxIdx !== null ? filtered[lightboxIdx] : null;

  const closeLightbox = React.useCallback(() => {
    setLightboxIdx(null);
    requestAnimationFrame(() => lastTriggerRef.current?.focus());
  }, []);

  React.useEffect(() => {
    if (lightboxIdx === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 60);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeLightbox();
      } else if (event.key === 'ArrowLeft') {
        setLightboxIdx((prev) =>
          prev === null ? null : (prev - 1 + filtered.length) % filtered.length,
        );
      } else if (event.key === 'ArrowRight') {
        setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % filtered.length));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxIdx, filtered.length, closeLightbox]);

  return (
    <section id="galeri" className="section pattern-dot-warm">
      <div className="container">
        <ScrollReveal>
          <div className="section-head">
            <p className="section-kicker">Galeri Sajian</p>
            <h2 className="section-title">Sekilas Karya Kami</h2>
            <p className="section-sub">
              Klik foto untuk melihat detail sajian dan langsung menuju halaman paket terkait.
            </p>
            <div className="section-ornament" aria-hidden="true">
              <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                <path d="M6 0 12 6 6 12 0 6Z" />
              </svg>
            </div>
          </div>
        </ScrollReveal>

        <div className="gallery-toolbar" role="tablist" aria-label="Filter foto galeri">
          {GALLERY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="gal-tab"
              role="tab"
              aria-selected={activeCat === tab.id}
              onClick={() => {
                setActiveCat(tab.id);
                setLightboxIdx(null);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div id="gallery-grid" className="gallery-grid">
          {filtered.map((item, idx) => (
            <ScrollReveal key={`${activeCat}-${item.title}`} delayMs={(idx % 3) * 60}>
              <button
                type="button"
                className="gallery-item"
                aria-label={`Perbesar foto ${item.title}`}
                onClick={(event) => {
                  lastTriggerRef.current = event.currentTarget;
                  setLightboxIdx(idx);
                }}
              >
                <Image
                  src={item.img}
                  alt={item.title}
                  fill
                  sizes="(max-width: 560px) 50vw, (max-width: 960px) 50vw, 33vw"
                  style={{ objectFit: 'cover' }}
                />
                <span className="gallery-zoom-badge" aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                    <path d="M11 8v6" />
                    <path d="M8 11h6" />
                  </svg>
                </span>
                <span className="gallery-meta">
                  <span className="gallery-cat-label">{item.label}</span>
                  <span className="gallery-caption">{item.title}</span>
                  <span className="gallery-hint">Lihat detail sajian →</span>
                </span>
              </button>
            </ScrollReveal>
          ))}
        </div>
      </div>

      {/* Accessible Lightbox Modal */}
      <div
        id="lightbox-modal"
        className={`modal-backdrop${activeItem ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lb-title"
        aria-hidden={!activeItem}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeLightbox();
          }
        }}
      >
        {activeItem ? (
          <div className="modal-dialog modal-wide surface-overlay" style={{ overflow: 'hidden' }}>
            <div style={{ position: 'relative', background: '#141311', aspectRatio: '16 / 10' }}>
              <Image
                src={activeItem.img}
                alt={activeItem.title}
                fill
                sizes="(max-width: 780px) 100vw, 780px"
                style={{ objectFit: 'cover' }}
              />
              <button
                ref={closeBtnRef}
                type="button"
                id="lb-close"
                className="hero-ctrl-btn"
                style={{ position: 'absolute', top: 12, right: 12, zIndex: 2 }}
                aria-label="Tutup tampilan foto"
                onClick={closeLightbox}
              >
                ✕
              </button>
              <button
                type="button"
                id="lb-prev"
                className="hero-ctrl-btn"
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  zIndex: 2,
                }}
                aria-label="Foto sebelumnya"
                onClick={() =>
                  setLightboxIdx((prev) =>
                    prev === null ? null : (prev - 1 + filtered.length) % filtered.length,
                  )
                }
              >
                ‹
              </button>
              <button
                type="button"
                id="lb-next"
                className="hero-ctrl-btn"
                style={{
                  position: 'absolute',
                  right: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  zIndex: 2,
                }}
                aria-label="Foto berikutnya"
                onClick={() =>
                  setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % filtered.length))
                }
              >
                ›
              </button>
            </div>
            <div
              style={{
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <p
                  style={{
                    margin: '0 0 2px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: 'var(--brand-primary)',
                  }}
                >
                  {activeItem.label}
                </p>
                <h3 id="lb-title" className="modal-title">
                  {activeItem.title}
                </h3>
                <p className="modal-sub">{activeItem.desc}</p>
              </div>
              <Link href={activeItem.href} className="btn btn-primary" onClick={closeLightbox}>
                Buka Halaman Paket →
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
