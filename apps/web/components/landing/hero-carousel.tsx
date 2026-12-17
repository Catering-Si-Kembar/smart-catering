'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { HERO_SLIDES } from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';

export function HeroAndInquiry() {
  const [heroIdx, setHeroIdx] = React.useState(0);
  const [heroPaused, setHeroPaused] = React.useState(false);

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
            <h1 className="hero-title csk-hero-enter-delay-1" style={{ fontWeight: 600 }}>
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
    </>
  );
}
