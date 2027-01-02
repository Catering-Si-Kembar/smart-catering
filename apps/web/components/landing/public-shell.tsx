'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, ChevronDown, MapPin, Menu, MessageCircle, X } from 'lucide-react';
import {
  FROZEN_IG_URL,
  INSTAGRAM_URL,
  MAPS_PLACE_URL,
  SERVICE_CATEGORIES,
  TIKTOK_URL,
  WA_DISPLAY,
  buildWhatsAppUrl,
} from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';

export function PublicShell({ children }: { readonly children: React.ReactNode }) {
  const pathname = usePathname();
  const isHome = pathname === '/';
  const isPaketArea = pathname === '/paket' || pathname.startsWith('/paket/');

  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [csOpen, setCsOpen] = React.useState(false);
  const [prevPathname, setPrevPathname] = React.useState(pathname);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setMobileMenuOpen(false);
    setCsOpen(false);
  }

  const csLauncherRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!csOpen && !mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCsOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [csOpen, mobileMenuOpen]);

  const homeAnchor = (hash: string) => (isHome ? hash : `/${hash}`);

  return (
    <>
      {/* Top Utility Strip (Icon-only contact links + non-truncated tagline) */}
      <div className="top-strip">
        <div className="container top-strip-inner">
          <span className="top-strip-tagline">
            <span className="top-tagline-full">
              Melayani Sleman &amp; Yogyakarta · Buka 08.00-19.00 WIB
            </span>
            <span className="top-tagline-short">Sleman &amp; Jogja · 08.00-19.00</span>
          </span>
          <div
            className="top-strip-icons"
            aria-label="Kontak cepat alamat, WhatsApp, Instagram, dan TikTok"
          >
            <a
              className="top-icon-link"
              href={MAPS_PLACE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Alamat Dapur: Panjen, Tajem, Maguwoharjo, Sleman"
              data-tip="Panjen, Tajem, Maguwoharjo, Sleman"
            >
              <MapPin size={14} strokeWidth={2} aria-hidden="true" />
            </a>
            <a
              className="top-icon-link"
              href={buildWhatsAppUrl(
                'Halo Catering Si Kembar Jogja, saya ingin tanya paket katering.',
              )}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`WhatsApp Admin: ${WA_DISPLAY}`}
              data-tip={`WhatsApp: ${WA_DISPLAY}`}
            >
              <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
            </a>
            <a
              className="top-icon-link"
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram @cateringsikembar_jogja"
              data-tip="Instagram: @cateringsikembar_jogja"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
              </svg>
            </a>
            <a
              className="top-icon-link"
              href={TIKTOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TikTok @cateringsikembar_jogja"
              data-tip="TikTok: @cateringsikembar_jogja"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
              </svg>
            </a>
          </div>
        </div>
      </div>

      {/* Sticky Header */}
      <header className="site-header">
        <div className="container header-inner">
          <Link href="/" className="brand-lockup" aria-label="Beranda Catering Si Kembar Jogja">
            <Image
              src="/logo-katering-si-kembar.png"
              alt="Logo Catering Si Kembar Jogja"
              className="brand-logo"
              width={40}
              height={40}
              priority
            />
            <span className="brand-text">
              <span className="brand-name">Catering Si Kembar</span>
              <span className="brand-sub">Jogja · Dapur Rumahan Sleman</span>
            </span>
          </Link>

          <nav className="nav-desktop" aria-label="Navigasi utama">
            <Link
              className={`nav-link${isHome ? ' is-active' : ''}`}
              href="/"
              aria-current={isHome ? 'page' : undefined}
            >
              Beranda
            </Link>
            <Link className="nav-link" href={homeAnchor('#layanan')}>
              Layanan
            </Link>

            <div className="nav-dropdown">
              <Link
                href="/paket"
                className={`nav-link${isPaketArea ? ' is-active' : ''}`}
                aria-haspopup="true"
              >
                Paket &amp; Harga
                <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
              </Link>
              <div className="nav-dropdown-menu" role="menu">
                <Link
                  className={`dropdown-item${pathname === '/paket' ? ' is-active' : ''}`}
                  href="/paket"
                  role="menuitem"
                >
                  <span>Semua Kategori Paket</span>
                  <small>{SERVICE_CATEGORIES.length} kategori</small>
                </Link>
                <div className="dropdown-divider" />
                {SERVICE_CATEGORIES.map((s) => (
                  <Link
                    key={s.slug}
                    className={`dropdown-item${pathname === s.href ? ' is-active' : ''}`}
                    href={s.href}
                    role="menuitem"
                  >
                    <span>{s.shortTitle}</span>
                    <small>{s.compactPrice}</small>
                  </Link>
                ))}
              </div>
            </div>

            <Link className="nav-link" href={homeAnchor('#tentang')}>
              Tentang
            </Link>
            <Link className="nav-link" href={homeAnchor('#galeri')}>
              Galeri
            </Link>
            <Link className="nav-link" href={homeAnchor('#lokasi')}>
              Lokasi
            </Link>
          </nav>

          <div className="header-actions">
            <OrderTriggerButton
              id="open-order-header"
              className="btn btn-primary header-desktop-only"
            >
              Pesan Sekarang
            </OrderTriggerButton>

            <button
              type="button"
              id="mobile-menu-btn"
              className="btn btn-secondary btn-icon mobile-menu-btn"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-drawer"
              aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? (
                <X size={19} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Menu size={19} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        <div
          id="mobile-drawer"
          className={`mobile-drawer${mobileMenuOpen ? ' is-open' : ''}`}
          aria-label="Menu navigasi seluler"
        >
          <div className="mobile-nav-list">
            <Link
              className={`mobile-nav-link${isHome ? ' is-active' : ''}`}
              href="/"
              onClick={() => setMobileMenuOpen(false)}
            >
              Beranda
            </Link>
            <Link
              className={`mobile-nav-link${pathname === '/paket' ? ' is-active' : ''}`}
              href="/paket"
              onClick={() => setMobileMenuOpen(false)}
            >
              Semua Paket &amp; Harga
            </Link>
            {SERVICE_CATEGORIES.map((s) => (
              <Link
                key={s.slug}
                className={`mobile-nav-link is-sub${pathname === s.href ? ' is-active' : ''}`}
                href={s.href}
                onClick={() => setMobileMenuOpen(false)}
              >
                <span>{s.shortTitle}</span>
                <small className="tabular">{s.compactPrice}</small>
              </Link>
            ))}
            <Link
              className="mobile-nav-link"
              href={homeAnchor('#tentang')}
              onClick={() => setMobileMenuOpen(false)}
            >
              Tentang Kami
            </Link>
            <Link
              className="mobile-nav-link"
              href={homeAnchor('#galeri')}
              onClick={() => setMobileMenuOpen(false)}
            >
              Galeri
            </Link>
            <Link
              className="mobile-nav-link"
              href={homeAnchor('#lokasi')}
              onClick={() => setMobileMenuOpen(false)}
            >
              Lokasi &amp; Kontak
            </Link>
          </div>
          <div className="mobile-nav-actions">
            <OrderTriggerButton
              className="btn btn-primary"
              style={{ width: '100%' }}
              onBeforeOpen={() => setMobileMenuOpen(false)}
            >
              Pesan Sekarang
            </OrderTriggerButton>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="konten-utama" tabIndex={-1}>
        {children}
      </main>

      {/* Pre-Footer Editorial CTA Band */}
      <section className="prefooter-cta" aria-label="Ajakan konsultasi acara">
        <div className="prefooter-bg" aria-hidden="true">
          <Image
            src="https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1400&q=75"
            alt=""
            fill
            sizes="100vw"
            style={{ objectFit: 'cover', objectPosition: 'center 42%' }}
          />
        </div>
        <div className="container prefooter-inner">
          <div className="prefooter-copy">
            <h2 className="prefooter-title">Rencanakan Acara Anda Bersama Kami</h2>
            <p className="prefooter-sub">
              Diskusikan kebutuhan porsi, pilihan lauk, atau paket acara keluarga dan instansi di
              Sleman dan Yogyakarta.
            </p>
          </div>
          <div className="prefooter-actions">
            <OrderTriggerButton className="btn btn-gold btn-lg">Pesan Sekarang</OrderTriggerButton>
            <Link href="/tanya" className="btn btn-hero-ghost btn-lg">
              Customer Service
            </Link>
          </div>
        </div>
      </section>

      {/* Grounded 4-Column Dark Footer */}
      <footer className="site-footer relative overflow-visible">
        <div
          className="pointer-events-none absolute right-0 bottom-full left-0 z-10 w-full translate-y-px leading-none"
          aria-hidden="true"
        >
          <img
            src="/shapes/footer-wave.svg"
            alt=""
            width={1440}
            height={96}
            className="block h-12 w-full sm:h-16 lg:h-[76px]"
          />
        </div>
        <div className="container relative z-10 pt-10 sm:pt-14 lg:pr-64 xl:pr-72">
          <div className="footer-grid">
            <div>
              <div className="brand-lockup" style={{ marginBottom: 14 }}>
                <Image
                  src="/logo-katering-si-kembar.png"
                  alt="Logo Catering Si Kembar Jogja"
                  className="brand-logo"
                  width={40}
                  height={40}
                />
                <span className="brand-text">
                  <span className="brand-name" style={{ color: '#ffffff' }}>
                    Catering Si Kembar
                  </span>
                  <span className="brand-sub" style={{ color: 'rgb(255 247 240 / 0.65)' }}>
                    Maguwoharjo, Sleman, Yogyakarta
                  </span>
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.65, maxWidth: 300 }}>
                Layanan katering rumahan untuk nasi boks, snack boks, prasmanan pernikahan, aqiqah,
                tasyakuran, ater-ater, dan nasi tumpeng area Sleman &amp; DIY.
              </p>
              <div
                className="footer-social-list"
                aria-label="Media sosial Catering Si Kembar Jogja"
              >
                <a
                  className="footer-social-link"
                  href={INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                  <span>@cateringsikembar_jogja</span>
                </a>
                <a
                  className="footer-social-link"
                  href={TIKTOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                  </svg>
                  <span>@cateringsikembar_jogja</span>
                </a>
                <a
                  className="footer-social-link"
                  href={FROZEN_IG_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                  <span>@frozenfoodsikembar</span>
                </a>
              </div>
            </div>

            <div>
              <h3 className="footer-heading">Paket &amp; Harga</h3>
              <ul className="footer-links">
                {SERVICE_CATEGORIES.map((s) => (
                  <li key={s.slug}>
                    <Link href={s.href}>{s.title}</Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="footer-heading">Navigasi</h3>
              <ul className="footer-links">
                <li>
                  <Link href="/">Beranda</Link>
                </li>
                <li>
                  <Link href="/paket">Semua Kategori Paket</Link>
                </li>
                <li>
                  <Link href={homeAnchor('#tentang')}>Tentang Dapur Kami</Link>
                </li>
                <li>
                  <Link href={homeAnchor('#galeri')}>Galeri Sajian</Link>
                </li>
                <li>
                  <Link href="/tanya">Customer Service (/tanya)</Link>
                </li>
                <li>
                  <Link href="/login">Portal Staf (/login)</Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="footer-heading">Kontak &amp; Lokasi</h3>
              <ul className="footer-links">
                <li>
                  Panjen, Tajem, Maguwoharjo, Depok, Sleman, DIY 55282 (Utara Kampus 2 UNRIYO)
                </li>
                <li className="tabular">
                  WhatsApp Admin:{' '}
                  <a
                    href={buildWhatsAppUrl(
                      'Halo Admin Catering Si Kembar Jogja, saya ingin konsultasi paket katering.',
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#ffffff', fontWeight: 600 }}
                  >
                    {WA_DISPLAY}
                  </a>
                </li>
                <li>Buka Setiap Hari · 08.00-19.00 WIB</li>
                <li>
                  <a
                    href={MAPS_PLACE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--gold-light)' }}
                  >
                    Buka di Google Maps →
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>
              © 2026 Catering Si Kembar Jogja · Panjen, Tajem, Maguwoharjo, Sleman, Yogyakarta.
            </span>
            <span>Delivery &amp; Takeout · Buka Setiap Hari 08.00-19.00 WIB</span>
          </div>
        </div>
        <div
          className="pointer-events-none absolute right-4 bottom-16 z-0 hidden w-36 opacity-95 lg:block xl:w-44"
          aria-hidden="true"
        >
          <Image
            src="/illustrations/footer-cooking.svg"
            alt=""
            width={256}
            height={220}
            className="h-auto w-full object-contain"
          />
        </div>
      </footer>

      {/* Floating Customer Service Popover */}
      <div className="cs-float">
        <div
          id="cs-popover"
          className={`cs-popover surface-overlay${csOpen ? ' is-open' : ''}`}
          role="dialog"
          aria-label="Customer Service Catering Si Kembar"
          aria-hidden={!csOpen}
        >
          <div className="cs-pop-head">
            <div className="cs-pop-head-id">
              <span className="cs-avatar-wrap">
                <Image
                  src="/ai-mascot-avatar.png"
                  alt=""
                  width={36}
                  height={36}
                  className="cs-avatar-img"
                />
                <span className="cs-avatar-dot" aria-hidden="true" />
              </span>
              <div>
                <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 700 }}>Customer Service</p>
                <p
                  style={{
                    margin: '2px 0 0',
                    fontSize: '0.74rem',
                    color: 'rgb(255 247 240 / 0.78)',
                  }}
                >
                  Tanya menu, paket, atau jadwal kirim kapan saja
                </p>
              </div>
            </div>
            <button
              type="button"
              id="cs-close"
              className="hero-ctrl-btn"
              style={{ width: 32, height: 32 }}
              aria-label="Tutup panel Customer Service"
              onClick={() => {
                setCsOpen(false);
                csLauncherRef.current?.focus();
              }}
            >
              <X size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
          <div className="cs-pop-body">
            <div className="cs-chip-list">
              <Link className="cs-chip" href="/paket/nasi-boks" onClick={() => setCsOpen(false)}>
                <span>Daftar harga Nasi Boks</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link className="cs-chip" href="/paket/prasmanan" onClick={() => setCsOpen(false)}>
                <span>Paket Prasmanan &amp; Gubukan</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link className="cs-chip" href="/paket/pernikahan" onClick={() => setCsOpen(false)}>
                <span>Paket Pernikahan All-In</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link className="cs-chip" href="/paket/aqiqah" onClick={() => setCsOpen(false)}>
                <span>Rincian Kambing &amp; Boks Aqiqah</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>
            <Link
              href="/tanya"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => setCsOpen(false)}
            >
              Chat Customer Service AI
            </Link>
            <a
              href={buildWhatsAppUrl(
                'Halo Catering Si Kembar Jogja, saya ingin konsultasi pemesanan katering.',
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
              style={{ width: '100%' }}
            >
              <MessageCircle size={15} strokeWidth={2} aria-hidden="true" />
              <span>Chat WhatsApp Admin</span>
            </a>
          </div>
        </div>

        <button
          ref={csLauncherRef}
          type="button"
          id="cs-launcher"
          className="cs-launcher"
          aria-expanded={csOpen}
          aria-controls="cs-popover"
          aria-label="Buka Customer Service Catering Si Kembar"
          onClick={() => setCsOpen((prev) => !prev)}
        >
          <span className="cs-launcher-avatar" aria-hidden="true">
            <Image
              src="/ai-mascot-avatar.png"
              alt=""
              width={32}
              height={32}
              className="cs-avatar-img"
            />
            <span className="cs-avatar-dot" />
          </span>
          <span className="cs-launcher-label">Customer Service</span>
        </button>
      </div>
    </>
  );
}
