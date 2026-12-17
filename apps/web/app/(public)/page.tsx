import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  FROZEN_IG_URL,
  INSTAGRAM_URL,
  LINKTREE_URL,
  MAPS_EMBED_URL,
  MAPS_PLACE_URL,
  SERVICE_CATEGORIES,
  TIKTOK_URL,
  WA_ALT_DISPLAY,
  WA_DISPLAY,
} from '@/lib/catalog-data';
import { GallerySection } from '@/components/landing/gallery-section';
import { HeroAndInquiry } from '@/components/landing/hero-carousel';
import { ServiceCategoryIcon } from '@/components/landing/package-components';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export const metadata: Metadata = {
  title: {
    absolute: 'Catering Si Kembar Jogja · Layanan Katering Sleman & Yogyakarta',
  },
  description:
    'Catering Si Kembar Jogja di Maguwoharjo, Sleman. Melayani nasi boks, snack boks, prasmanan pernikahan, aqiqah, tasyakuran, ater-ater, dan nasi tumpeng.',
};

export default function LandingPage() {
  return (
    <>
      {/* 1 & 2. Full-Bleed Hero Carousel + Overlapping Quick-Inquiry Bar */}
      <HeroAndInquiry />

      {/* 3. 4-Column Value Strip */}
      <section className="value-strip" aria-label="Keunggulan utama">
        <div className="container">
          <div className="value-grid">
            <ScrollReveal delayMs={0}>
              <div className="value-item">
                <span className="value-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M12 22c4-4 7-7.5 7-12a7 7 0 1 0-14 0c0 4.5 3 8 7 12Z" />
                    <path d="M12 10v4" />
                  </svg>
                </span>
                <div>
                  <h2 className="value-title">Segar &amp; Higienis</h2>
                  <p className="value-desc">
                    Bahan pilihan dimasak fresh setiap pesanan dengan cita rasa rumahan khas Jogja.
                  </p>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal delayMs={60}>
              <div className="value-item">
                <span className="value-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M4 6h16" />
                    <path d="M4 12h16" />
                    <path d="M4 18h10" />
                    <circle cx="18" cy="18" r="2" />
                  </svg>
                </span>
                <div>
                  <h2 className="value-title">Bebas Custom Menu</h2>
                  <p className="value-desc">
                    Variasi lauk, kemasan acara, dan kartu ucapan dapat disesuaikan dengan kebutuhan
                    Anda.
                  </p>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal delayMs={120}>
              <div className="value-item">
                <span className="value-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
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
              <div className="value-item">
                <span className="value-icon" aria-hidden="true">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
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
                    <span className="service-link">Lihat Paket &amp; Harga →</span>
                  </div>
                </Link>
              </ScrollReveal>
            ))}
          </div>

          <div className="services-footer">
            <Link href="/paket" className="btn btn-secondary">
              Lihat Ringkasan Semua Kategori Paket →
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
                      Tanya Rekomendasi ke Asisten AI →
                    </Link>
                  </div>
                </div>

                <div className="about-pillars">
                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                    <h3 className="pillar-title">Dimasak Fresh Harian</h3>
                    <p className="pillar-desc">
                      Bumbu racikan dapur sendiri tanpa stok lama, sehingga lauk tetap hangat dan
                      sedap saat acara.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                      >
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </span>
                    <h3 className="pillar-title">Menu &amp; Kartu Ucapan Custom</h3>
                    <p className="pillar-desc">
                      Lauk dapat ditukar sesuai selera, termasuk gratis cetak kartu ucapan untuk
                      tasyakuran dan aqiqah.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                      >
                        <rect x="3" y="4" width="18" height="18" rx="2" />
                        <line x1="16" y1="2" x2="16" y2="6" />
                        <line x1="8" y1="2" x2="8" y2="6" />
                        <line x1="3" y1="10" x2="21" y2="10" />
                      </svg>
                    </span>
                    <h3 className="pillar-title">Skala Kecil hingga Besar</h3>
                    <p className="pillar-desc">
                      Melayani pesanan rapat kantor puluhan boks hingga prasmanan pernikahan ratusan
                      porsi.
                    </p>
                  </div>

                  <div className="pillar-cell">
                    <span className="pillar-icon" aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                      >
                        <path d="M5 18H3c-.6 0-1-.4-1-1V7c0-.6.4-1 1-1h10c.6 0 1 .4 1 1v11" />
                        <path d="M14 9h4l4 4v4c0 .6-.4 1-1 1h-2" />
                        <circle cx="7" cy="18" r="2" />
                        <circle cx="17" cy="18" r="2" />
                      </svg>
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
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <div>
                      <span className="info-label">Alamat Dapur</span>
                      Panjen, Tajem, Maguwoharjo, Kec. Depok, Kab. Sleman, DIY 55282 (Utara Kampus 2
                      UNRIYO)
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    </span>
                    <div>
                      <span className="info-label">Jam Operasional</span>
                      Senin - Minggu, 08.00 - 19.00 WIB (Delivery &amp; Takeout)
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <div className="tabular">
                      <span className="info-label">WhatsApp Pemesanan</span>
                      {WA_DISPLAY} · Alternatif: {WA_ALT_DISPLAY}
                    </div>
                  </li>
                  <li className="info-row">
                    <span className="info-icon" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                      </svg>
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
