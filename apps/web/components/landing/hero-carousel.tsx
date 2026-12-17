'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { HERO_SLIDES, buildWhatsAppUrl } from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';

export function HeroAndInquiry() {
  const [heroIdx, setHeroIdx] = React.useState(0);
  const [heroPaused, setHeroPaused] = React.useState(false);

  const [paket, setPaket] = React.useState('Nasi Boks & Snack Boks');
  const [tanggal, setTanggal] = React.useState('');
  const [porsi, setPorsi] = React.useState('');
  const [lokasi, setLokasi] = React.useState('');

  React.useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    if (heroPaused) return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [heroPaused]);

  const goSlide = (nextIdx: number) => {
    setHeroIdx((nextIdx + HERO_SLIDES.length) % HERO_SLIDES.length);
  };

  const handleInquirySubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text =
      'Halo Catering Si Kembar Jogja, saya ingin tanya ketersediaan & rekomendasi menu:\n\n' +
      `• Layanan: ${paket}\n` +
      `• Tanggal Acara: ${tanggal || 'Belum ditentukan'}\n` +
      `• Perkiraan Porsi: ${porsi || 'Belum ditentukan'}\n` +
      `• Lokasi Acara: ${lokasi.trim() || 'Sleman / Yogyakarta'}`;
    window.open(buildWhatsAppUrl(text), '_blank', 'noopener,noreferrer');
  };

  return (
    <>
      <section
        id="beranda"
        className="hero-full"
        aria-label="Sorotan utama Catering Si Kembar Jogja"
      >
        <div id="hero-slides" className="hero-slides" aria-hidden="true">
          {HERO_SLIDES.map((slide, idx) => (
            <div key={slide.src} className={`hero-slide${idx === heroIdx ? ' is-active' : ''}`}>
              <Image
                src={slide.src}
                alt={slide.alt}
                fill
                priority={idx === 0}
                sizes="100vw"
                style={{ objectFit: 'cover' }}
              />
            </div>
          ))}
        </div>
        <div className="hero-scrim" aria-hidden="true" />

        <div className="container hero-content-wrap">
          <div className="hero-inner">
            <p className="hero-kicker csk-hero-enter">
              Katering Sleman &amp; Yogyakarta · Delivery &amp; Takeout
            </p>
            <h1 className="hero-title csk-hero-enter-delay-1">
              Sajian Lezat untuk <span className="accent">Momen Berkesan</span> Anda.
            </h1>
            <p className="hero-desc csk-hero-enter-delay-2">
              Dari nasi boks rapat, tasyakuran, dan aqiqah hingga prasmanan pernikahan all-in di
              Yogyakarta. Dimasak segar setiap hari dari dapur rumahan Maguwoharjo dengan pelayanan
              rapi dan amanah.
            </p>
            <div className="hero-cta-row csk-hero-enter-delay-3">
              <OrderTriggerButton className="btn btn-gold btn-lg">
                <span>Pesan Sekarang</span>
                <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </OrderTriggerButton>
              <Link href="/paket" className="btn btn-hero-ghost btn-lg">
                <span>Lihat Paket &amp; Harga</span>
              </Link>
            </div>
          </div>
        </div>

        <div className="hero-controls">
          <div className="hero-dots" aria-label="Pilih foto latar">
            {HERO_SLIDES.map((slide, idx) => (
              <button
                key={slide.src}
                type="button"
                className={`hero-dot${idx === heroIdx ? ' is-active' : ''}`}
                aria-label={`Foto ${idx + 1}`}
                aria-pressed={idx === heroIdx}
                onClick={() => goSlide(idx)}
              />
            ))}
          </div>
          <div className="hero-ctrl-group">
            <button
              type="button"
              id="hero-pause"
              className="hero-ctrl-btn"
              aria-label={
                heroPaused ? 'Lanjutkan pergantian foto otomatis' : 'Jeda pergantian foto otomatis'
              }
              onClick={() => setHeroPaused((prev) => !prev)}
            >
              {heroPaused ? (
                <Play size={14} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Pause size={14} strokeWidth={2.2} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              id="hero-prev"
              className="hero-ctrl-btn"
              aria-label="Foto sebelumnya"
              onClick={() => goSlide(heroIdx - 1)}
            >
              <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              id="hero-next"
              className="hero-ctrl-btn"
              aria-label="Foto berikutnya"
              onClick={() => goSlide(heroIdx + 1)}
            >
              <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <div className="container inquiry-bar-wrap">
        <div className="inquiry-card csk-hero-enter-delay-3">
          <div className="inquiry-head">
            <h2 className="inquiry-title">Cek Ketersediaan &amp; Minta Rekomendasi Menu</h2>
            <p className="inquiry-sub">
              Kirim detail singkat acara Anda, tim kami balas lewat WhatsApp.
            </p>
          </div>
          <form id="quick-inquiry-form" className="inquiry-form" onSubmit={handleInquirySubmit}>
            <div className="field-group">
              <label htmlFor="q-paket" className="field-label">
                Jenis Layanan
              </label>
              <select
                id="q-paket"
                className="field-well"
                value={paket}
                onChange={(e) => setPaket(e.target.value)}
              >
                <option value="Nasi Boks & Snack Boks">Nasi Boks &amp; Snack Boks</option>
                <option value="Pernikahan & Prasmanan">Pernikahan &amp; Prasmanan</option>
                <option value="Paket Aqiqah">Paket Aqiqah</option>
                <option value="Tasyakuran & Kenduri">Tasyakuran &amp; Kenduri</option>
                <option value="Ater-Ater & Nasi Tumpeng">Ater-Ater &amp; Nasi Tumpeng</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="q-tanggal" className="field-label">
                Tanggal Acara
              </label>
              <input
                id="q-tanggal"
                type="date"
                className="field-well"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label htmlFor="q-porsi" className="field-label">
                Jumlah Porsi
              </label>
              <input
                id="q-porsi"
                type="number"
                min={1}
                placeholder="Contoh: 100"
                className="field-well tabular"
                value={porsi}
                onChange={(e) => setPorsi(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label htmlFor="q-lokasi" className="field-label">
                Area / Kecamatan
              </label>
              <input
                id="q-lokasi"
                type="text"
                placeholder="Contoh: Depok, Sleman"
                className="field-well"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary inquiry-submit">
              <span>Tanya via WA</span>
              <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
