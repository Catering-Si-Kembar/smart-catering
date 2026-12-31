import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SERVICE_CATEGORIES } from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';
import { CategoryNavBar } from '@/components/landing/package-components';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export const metadata: Metadata = {
  title: 'Daftar Paket & Harga 2026',
  description:
    'Pilih kategori layanan Catering Si Kembar Jogja: Prasmanan, Pernikahan, Nasi Boks, Snack Boks, Aqiqah, Tasyakuran & Kenduri, Ater-Ater, serta Nasi Tumpeng.',
};

export default function PaketOverviewPage() {
  return (
    <>
      <section className="page-hero">
        <div className="page-hero-bg" aria-hidden="true">
          <Image
            src="https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1500&q=75"
            alt=""
            fill
            priority
            sizes="100vw"
            style={{ objectFit: 'cover' }}
          />
        </div>
        <svg
          className="page-hero-ornament"
          viewBox="0 0 320 320"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <circle cx="230" cy="230" r="145" />
          <circle cx="230" cy="230" r="105" strokeDasharray="5 7" />
          <path d="M150 280c24-44 58-72 110-90" />
        </svg>
        <div className="container page-hero-inner">
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <Link href="/">Beranda</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Paket &amp; Harga 2026</span>
          </nav>
          <div className="page-hero-flex">
            <div>
              <p className="page-hero-kicker csk-hero-enter">
                Katalog Resmi 2026 · {SERVICE_CATEGORIES.length} Kategori Layanan
              </p>
              <h1 className="page-hero-title csk-hero-enter-delay-1">
                Pilih Kategori Paket &amp; Harga
              </h1>
              <p className="page-hero-sub csk-hero-enter-delay-2">
                Setiap jenis acara memiliki halaman daftar menu dan harga tersendiri agar lebih rapi
                dan mudah dibandingkan sebelum memesan.
              </p>
            </div>
            <div className="hero-cta-row csk-hero-enter-delay-3">
              <OrderTriggerButton className="btn btn-gold">Pesan Cepat via WA</OrderTriggerButton>
            </div>
          </div>
        </div>
      </section>

      <CategoryNavBar activeSlug="all" />

      <section className="section pattern-arch-light">
        <div className="container">
          <div id="overview-grid" className="overview-grid">
            {SERVICE_CATEGORIES.map((service, idx) => (
              <ScrollReveal key={service.slug} delayMs={(idx % 3) * 60}>
                <Link href={service.href} className="overview-card">
                  <div className="overview-media">
                    <Image
                      src={service.img}
                      alt={service.title}
                      fill
                      sizes="(max-width: 560px) 50vw, (max-width: 1024px) 50vw, 33vw"
                      style={{ objectFit: 'cover' }}
                    />
                  </div>
                  <div className="overview-body">
                    <div>
                      <p className="overview-price tabular">{service.price}</p>
                      <h2 className="overview-title">{service.title}</h2>
                      <p className="overview-desc">{service.desc}</p>
                    </div>
                    <div className="overview-tags">
                      {service.tags.map((tag) => (
                        <span key={tag} className="mini-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <span className="overview-cta">
                      <span>Detail &amp; Harga</span>
                      <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </ScrollReveal>
            ))}

            <ScrollReveal delayMs={120}>
              <div className="overview-card-custom">
                <div>
                  <p className="page-hero-kicker" style={{ marginBottom: 10 }}>
                    Fleksibel Sesuai Acara
                  </p>
                  <h2 style={{ margin: '0 0 10px', fontWeight: 700, lineHeight: 1.25 }}>
                    Butuh Menu Custom atau Rekomendasi?
                  </h2>
                  <p style={{ margin: 0, color: 'var(--text-on-accent-muted)', lineHeight: 1.6 }}>
                    Sesuaikan kombinasi lauk, anggaran per boks, jumlah porsi, hingga desain kartu
                    ucapan acara Anda bersama tim dapur atau Asisten AI kami.
                  </p>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <OrderTriggerButton className="btn btn-gold" style={{ width: '100%' }}>
                    Konsultasi &amp; Pesan via WA →
                  </OrderTriggerButton>
                  <Link href="/tanya" className="btn btn-hero-ghost" style={{ width: '100%' }}>
                    Customer Service (/tanya)
                  </Link>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>
    </>
  );
}
