import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarCheck2,
  ChefHat,
  Clock,
  MapPin,
  PenLine,
  PhoneCall,
  Share2,
  SlidersHorizontal,
  Sprout,
  Truck,
  UsersRound,
} from 'lucide-react';
import {
  FROZEN_IG_URL,
  INSTAGRAM_URL,
  LINKTREE_URL,
  MAPS_EMBED_URL,
  MAPS_PLACE_URL,
  SERVICE_CATEGORIES,
  TIKTOK_URL,
  WA_DISPLAY,
  buildWhatsAppUrl,
} from '@/lib/catalog-data';
import { GallerySection } from '@/components/landing/gallery-section';
import { HeroAndInquiry } from '@/components/landing/hero-carousel';
import { ServiceCategoryIcon } from '@/components/landing/package-components';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export const metadata: Metadata = {
  title: 'Catering Si Kembar Jogja · Layanan Katering Sleman & Yogyakarta',
  description:
    'Catering Si Kembar Jogja di Maguwoharjo, Sleman. Melayani nasi boks, snack boks, prasmanan pernikahan, aqiqah, tasyakuran, ater-ater, dan nasi tumpeng.',
};

export default function LandingPage() {
  return (
    <>
      {/* 1 & 2. Full-Bleed Hero Carousel + Overlapping Quick-Inquiry Bar */}
      <HeroAndInquiry />

      {/* 3. 4-Column Value Strip */}
      <section
        className="value-strip relative mb-0 overflow-hidden pb-0"
        aria-label="Keunggulan utama"
        style={{
          backgroundImage: "url('/patterns/keunggulan-pattern.svg')",
          backgroundSize: '160px 160px',
        }}
      >
        <div className="container relative z-10">
          <ScrollReveal>
            <div className="section-head">
              <p className="section-kicker">Keunggulan Kami</p>
              <h2 className="section-title">Mengapa Memilih Catering Si Kembar</h2>
            </div>
          </ScrollReveal>
          <div className="relative z-10 sm:rounded-3xl sm:border sm:border-[#e5e0d8] sm:bg-white sm:p-8 sm:shadow-[0_12px_32px_-16px_rgba(28,25,23,0.08)]">
            <div className="value-grid">
              <ScrollReveal delayMs={0}>
                <div className="value-item h-full rounded-2xl border border-[#e5e0d8] bg-white p-4 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.08)] sm:h-auto sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
                  <span
                    className="mx-auto flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:h-16 sm:w-16"
                    aria-hidden="true"
                  >
                    <Image
                      src="/icons/values/segar-higienis.svg"
                      alt=""
                      width={64}
                      height={64}
                      className="h-full w-full rounded-lg object-cover"
                    />
                  </span>
                  <div>
                    <h2 className="value-title">Segar &amp; Higienis</h2>
                    <p className="value-desc">
                      Bahan pilihan dimasak fresh setiap pesanan dengan cita rasa rumahan khas
                      Jogja.
                    </p>
                  </div>
                </div>
              </ScrollReveal>

              <ScrollReveal delayMs={60}>
                <div className="value-item h-full rounded-2xl border border-[#e5e0d8] bg-white p-4 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.08)] sm:h-auto sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
                  <span
                    className="mx-auto flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:h-16 sm:w-16"
                    aria-hidden="true"
                  >
                    <Image
                      src="/icons/values/custom-menu.svg"
                      alt=""
                      width={64}
                      height={64}
                      className="h-full w-full rounded-lg object-cover"
                    />
                  </span>
                  <div>
                    <h2 className="value-title">Bebas Custom Menu</h2>
                    <p className="value-desc">
                      Variasi lauk, kemasan acara, dan kartu ucapan dapat disesuaikan dengan
                      kebutuhan Anda.
                    </p>
                  </div>
                </div>
              </ScrollReveal>

              <ScrollReveal delayMs={120}>
                <div className="value-item h-full rounded-2xl border border-[#e5e0d8] bg-white p-4 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.08)] sm:h-auto sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
                  <span
                    className="mx-auto flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:h-16 sm:w-16"
                    aria-hidden="true"
                  >
                    <Image
                      src="/icons/values/tim-pramusaji.svg"
                      alt=""
                      width={64}
                      height={64}
                      className="h-full w-full rounded-lg object-cover"
                    />
                  </span>
                  <div>
                    <h2 className="value-title">Tim Pramusaji Rapi</h2>
                    <p className="value-desc">
                      Berpengalaman menangani prasmanan, gubukan, kenduri adat, hingga paket wedding
                      all-in.
                    </p>
                  </div>
                </div>
              </ScrollReveal>

              <ScrollReveal delayMs={180}>
                <div className="value-item h-full rounded-2xl border border-[#e5e0d8] bg-white p-4 shadow-[0_6px_18px_-10px_rgba(28,25,23,0.08)] sm:h-auto sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
                  <span
                    className="mx-auto flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl sm:h-16 sm:w-16"
                    aria-hidden="true"
                  >
                    <Image
                      src="/icons/values/buka-setiap-hari.svg"
                      alt=""
                      width={64}
                      height={64}
                      className="h-full w-full rounded-lg object-cover"
                    />
                  </span>
                  <div>
                    <h2 className="value-title">Buka Setiap Hari</h2>
                    <p className="value-desc">
                      Delivery &amp; takeout pukul 08.00-19.00 WIB melayani Sleman dan Yogyakarta.
                    </p>
                  </div>
                </div>
              </ScrollReveal>
            </div>
          </div>
        </div>
        <div className="relative z-0 mt-8 w-full leading-none sm:mt-10" aria-hidden="true">
          <svg
            viewBox="0 0 1440 72"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="block h-16 w-full sm:h-24"
            preserveAspectRatio="none"
          >
            <path d="M0 32C240 68 480 68 720 40C960 12 1200 12 1440 44V72H0V32Z" fill="#8f181b" />
          </svg>
        </div>
      </section>

      {/* 4. Services Grid (5 Dedicated Package Links) */}
      <section id="layanan" className="section pattern-arch-light">
        <svg
          className="section-graphic section-graphic-corner-sm"
          viewBox="0 0 200 200"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <circle cx="150" cy="50" r="82" />
          <circle cx="150" cy="50" r="56" strokeDasharray="4 6" />
          <path d="M150 12c-16 20-16 56 0 76 16-20 16-56 0-76Z" />
          <path d="M112 50c20-16 56-16 76 0-20 16-56 16-76 0Z" />
        </svg>
        <div className="container">
          <ScrollReveal>
            <div className="section-head">
              <p className="section-kicker">Layanan &amp; Paket Kami</p>
              <h2 className="section-title">Katering untuk Setiap Momen Acara</h2>
              <p className="section-sub">
                Pilih jenis acara di bawah ini untuk membuka halaman rincian paket, daftar menu, dan
                harga lengkap tahun 2026.
              </p>
              <div className="section-ornament" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M6 0 12 6 6 12 0 6Z" />
                </svg>
              </div>
            </div>
          </ScrollReveal>

          <div id="services-grid" className="services-grid">
            {SERVICE_CATEGORIES.map((service, idx) => (
              <ScrollReveal key={service.slug} className="csk-service-slot" delayMs={idx * 55}>
                <Link href={service.href} className="service-card">
                  <div className="service-media">
                    <Image
                      src={service.img}
                      alt={service.title}
                      fill
                      sizes="(max-width: 520px) 50vw, (max-width: 1120px) 33vw, 20vw"
                      style={{ objectFit: 'cover' }}
                    />
                  </div>
                  <span className="service-medallion" aria-hidden="true">
                    <ServiceCategoryIcon icon={service.icon} />
                  </span>
                  <div className="service-body">
                    <h3 className="service-title">{service.title}</h3>
                    <p className="service-price tabular">{service.price}</p>
                    <p className="service-desc">{service.desc}</p>
                    <span className="service-link">
                      <span>Lihat Paket &amp; Harga</span>
                      <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </ScrollReveal>
            ))}
          </div>

          <div className="services-footer">
            <Link href="/paket" className="btn btn-secondary">
              <span>Lihat Ringkasan Semua Kategori Paket</span>
              <ArrowRight size={15} strokeWidth={2.1} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. About & Why Choose Us Split (High-Contrast Deep Maroon Curved-Left Band) */}
      <div className="section-curved-wrap">
        <section id="tentang" className="band-curve band-curve-left band-curve-maroon">
          <svg
            className="section-graphic section-graphic-tr"
            viewBox="0 0 280 280"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            aria-hidden="true"
          >
            <circle cx="220" cy="60" r="115" />
            <circle cx="220" cy="60" r="84" />
            <path d="M140 160c28-54 68-86 124-104" />
            <path d="M188 118c-8-18-2-36 14-46 14 14 16 34 6 50" />
            <path d="M214 96c-4-16 4-32 20-38 10 14 10 30-2 42" />
          </svg>
          <div className="container">
            <ScrollReveal>
              <div className="about-split">
                <div className="about-visual">
                  <Image
                    src="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1000&q=80"
                    alt="Hidangan rumahan Catering Si Kembar Jogja"
                    fill
                    sizes="(max-width: 900px) 100vw, 52vw"
                    style={{ objectFit: 'cover' }}
                  />
                  <div className="about-visual-copy">
                    <p className="about-visual-kicker">Tentang Dapur Kami</p>
                    <h2 className="about-visual-title">
                      Cita Rasa Rumahan dari Maguwoharjo, Sleman
                    </h2>
                    <p className="about-visual-text">
                      Berlokasi di Panjen, Tajem, utara Kampus 2 UNRIYO, Catering Si Kembar Jogja
                      hadir membantu acara keluarga, kampus, dan instansi dengan masakan yang
                      dimasak segar setiap pesanan. Tersedia pula lini produk siap masak melalui
                      @frozenfoodsikembar.
                    </p>
                    <Link href="/tanya" className="btn btn-gold">
                      <span>Tanya Customer Service</span>
                      <ArrowRight size={15} strokeWidth={2.1} aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                <div className="about-pillars">
                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <ChefHat size={18} strokeWidth={1.9} />
                    </span>
                    <h3 className="pillar-title">Dimasak Fresh Harian</h3>
                    <p className="pillar-desc">
                      Bumbu racikan dapur sendiri tanpa stok lama, sehingga lauk tetap hangat dan
                      sedap saat acara.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <PenLine size={18} strokeWidth={1.9} />
                    </span>
                    <h3 className="pillar-title">Menu &amp; Kartu Ucapan Custom</h3>
                    <p className="pillar-desc">
                      Lauk dapat ditukar sesuai selera, termasuk gratis cetak kartu ucapan untuk
                      tasyakuran dan aqiqah.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <CalendarCheck2 size={18} strokeWidth={1.9} />
                    </span>
                    <h3 className="pillar-title">Skala Kecil hingga Besar</h3>
                    <p className="pillar-desc">
                      Melayani pesanan rapat kantor puluhan boks hingga prasmanan pernikahan ratusan
                      porsi.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <Truck size={18} strokeWidth={1.9} />
                    </span>
                    <h3 className="pillar-title">Delivery Sleman &amp; DIY</h3>
                    <p className="pillar-desc">
                      Pengantaran terjadwal langsung ke lokasi acara atau ambil mandiri di dapur
                      Maguwoharjo.
                    </p>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>
      </div>

      {/* 6. Gallery 3x2 + Lightbox */}
      <GallerySection />

      {/* 7. Location & Honest Google Maps Band (Rounded-Top Deep Maroon Dome) */}
      <section id="lokasi" className="band-curve-top">
        <svg
          className="section-graphic section-graphic-tr"
          viewBox="0 0 280 280"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <circle cx="220" cy="50" r="120" />
          <circle cx="220" cy="50" r="88" strokeDasharray="5 7" />
          <path d="M162 20c14 28 38 48 70 58" />
          <path d="M220 12c-18 24-18 52 0 76 18-24 18-52 0-76Z" />
        </svg>
        <svg
          className="section-graphic section-graphic-bl"
          viewBox="0 0 260 260"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <circle cx="48" cy="216" r="108" />
          <circle cx="48" cy="216" r="74" />
          <path d="M12 246c24-38 56-62 98-76" />
        </svg>

        <div className="container">
          <ScrollReveal>
            <div className="section-head is-left" style={{ marginBottom: 32, maxWidth: 600 }}>
              <p className="section-kicker">Lokasi &amp; Ulasan Pelanggan</p>
              <h2 className="section-title">Kunjungi Dapur Kami di Sleman</h2>
              <p className="section-sub">
                Anda dapat melihat profil usaha, rute langsung, dan ulasan asli pelanggan melalui
                Google Maps resmi Catering Si Kembar Jogja.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delayMs={80}>
            <div className="location-grid">
              <div className="location-card surface-raised">
                <ul className="info-list">
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <MapPin size={16} strokeWidth={2} />
                    </span>
                    <div>
                      <span className="info-label">Alamat Dapur</span>
                      Panjen, Tajem, Maguwoharjo, Kec. Depok, Kab. Sleman, DIY 55282 (Utara Kampus 2
                      UNRIYO)
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <Clock size={16} strokeWidth={2} />
                    </span>
                    <div>
                      <span className="info-label">Jam Operasional</span>
                      Senin - Minggu, 08.00 - 19.00 WIB (Delivery &amp; Takeout)
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <PhoneCall size={16} strokeWidth={2} />
                    </span>
                    <div className="tabular">
                      <span className="info-label">WhatsApp Pemesanan</span>
                      <a
                        href={buildWhatsAppUrl(
                          'Halo Admin Catering Si Kembar Jogja, saya ingin konsultasi pemesanan katering.',
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'var(--brand-primary)', fontWeight: 600 }}
                      >
                        {WA_DISPLAY}
                      </a>
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <Share2 size={16} strokeWidth={2} />
                    </span>
                    <div style={{ flex: 1 }}>
                      <span className="info-label">Media Sosial</span>
                      <div className="social-chip-list">
                        <a
                          className="social-chip"
                          href={INSTAGRAM_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                          >
                            <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                            <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                          </svg>
                          <span>@cateringsikembar_jogja</span>
                        </a>
                        <a
                          className="social-chip"
                          href={TIKTOK_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                          >
                            <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                          </svg>
                          <span>@cateringsikembar_jogja</span>
                        </a>
                        <a
                          className="social-chip"
                          href={FROZEN_IG_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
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
                  </li>
                </ul>

                <div className="location-actions">
                  <a
                    href={MAPS_PLACE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                  >
                    Lihat Profil &amp; Ulasan Google Maps →
                  </a>
                  <a
                    href={LINKTREE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary"
                  >
                    Linktree Resmi
                  </a>
                </div>
              </div>

              <div className="map-frame-wrap">
                <iframe
                  title="Peta Lokasi Catering Si Kembar Jogja di Maguwoharjo, Sleman"
                  src={MAPS_EMBED_URL}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>
    </>
  );
}
