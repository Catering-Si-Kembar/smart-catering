import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  AQIQAH_BOKS_ITEMS,
  AQIQAH_KAMBING_ROWS,
  ATER_TUMPENG_ITEMS,
  GUBUKAN_ROWS,
  PRASMANAN_100_ITEMS,
  PRASMANAN_150_ITEMS,
  SERVICE_CATEGORIES,
  TASYAKURAN_ITEMS,
  buildWhatsAppUrl,
  getServiceBySlug,
} from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';
import {
  CategoryNavBar,
  NasiSnackCatalog,
  PackageCard,
} from '@/components/landing/package-components';
import { ScrollReveal } from '@/components/landing/scroll-reveal';

export function generateStaticParams() {
  return SERVICE_CATEGORIES.map((category) => ({ slug: category.slug }));
}

type CategoryPageProps = Readonly<{
  params: Promise<{ slug: string }>;
}>;

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = getServiceBySlug(slug);
  if (!category) {
    return { title: 'Kategori Paket Tidak Ditemukan' };
  }
  return {
    title: category.seoTitle,
    description: category.seoDescription,
  };
}

export default async function PackageCategoryPage({ params }: CategoryPageProps) {
  const { slug } = await params;
  const category = getServiceBySlug(slug);
  if (!category) {
    notFound();
  }

  return (
    <>
      <section className="page-hero">
        <div className="page-hero-bg" aria-hidden="true">
          <Image
            src={category.img}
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
            <Link href="/paket">Paket &amp; Harga</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{category.title}</span>
          </nav>
          <div className="page-hero-flex">
            <div>
              <p className="page-hero-kicker tabular csk-hero-enter">{category.heroKicker}</p>
              <h1 className="page-hero-title csk-hero-enter-delay-1">{category.heroTitle}</h1>
              <p className="page-hero-sub csk-hero-enter-delay-2">{category.heroSubtitle}</p>
            </div>
            <div className="hero-cta-row csk-hero-enter-delay-3">
              <OrderTriggerButton className="btn btn-gold" defaultPaket={category.selectValue}>
                Pesan {category.shortTitle} →
              </OrderTriggerButton>
              <Link href="/tanya" className="btn btn-hero-ghost">
                Tanya Asisten AI
              </Link>
            </div>
          </div>
        </div>
      </section>

      <CategoryNavBar activeSlug={category.slug} />

      <section className="section pattern-detail-page">
        <div className="container catalog-stack">
          {category.slug === 'prasmanan' ? (
            <>
              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Prasmanan Min. 100 Porsi</h2>
                  <span className="catalog-group-note">
                    Termasuk alat makan · Belum termasuk meja · Jarak &gt;7 km tambah ongkir
                  </span>
                </div>
                <div className="pkg-grid">
                  {PRASMANAN_100_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Prasmanan 100 Porsi"
                      delayMs={idx * 60}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Prasmanan Min. 150 Porsi</h2>
                  <span className="catalog-group-note">
                    Termasuk alat makan &amp; meja prasmanan · Jarak &gt;10 km tambah ongkir
                  </span>
                </div>
                <div className="pkg-grid">
                  {PRASMANAN_150_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Prasmanan 150 Porsi"
                      delayMs={idx * 60}
                    />
                  ))}
                </div>
              </div>

              <ScrollReveal>
                <div>
                  <div className="catalog-group-head">
                    <h2 className="catalog-group-title">
                      Menu Gubuk, Minuman &amp; Wedding All-In
                    </h2>
                    <span className="catalog-group-note">
                      Dapat dipadukan dengan paket prasmanan utama
                    </span>
                  </div>
                  <div className="wedding-grid">
                    <div className="tactile-table-wrap">
                      <table className="tactile-table">
                        <thead>
                          <tr>
                            <th>Menu Gubuk &amp; Minuman</th>
                            <th>Harga / porsi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {GUBUKAN_ROWS.map((row) => (
                            <tr key={row.item}>
                              <td data-label="Menu Gubuk & Minuman">{row.item}</td>
                              <td data-label="Harga / Porsi" className="tabular">
                                <strong style={{ color: 'var(--brand-primary)' }}>
                                  {row.price}
                                </strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="wedding-card-dark">
                      <div>
                        <p
                          style={{
                            margin: '0 0 6px',
                            fontSize: '0.75rem',
                            color: 'var(--gold-light)',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.08em',
                          }}
                        >
                          One-Stop Wedding Yogyakarta
                        </p>
                        <h3 style={{ margin: '0 0 12px', fontSize: '1.25rem', fontWeight: 700 }}>
                          Paket Pernikahan All-In
                        </h3>
                        <p
                          style={{
                            margin: '0 0 16px',
                            fontSize: '0.85rem',
                            color: 'rgb(255 247 240 / 0.8)',
                            lineHeight: 1.55,
                          }}
                        >
                          Solusi praktis untuk resepsi rumah maupun gedung tanpa repot mengatur
                          vendor terpisah:
                        </p>
                        <ul className="wedding-list">
                          <li>• Catering Prasmanan</li>
                          <li>• Rias Pengantin</li>
                          <li>• Dekorasi Pelaminan</li>
                          <li>• Foto &amp; Video Cinematic</li>
                          <li>• Orgen Tunggal / Qasidah</li>
                          <li>• Sound System &amp; MC</li>
                        </ul>
                      </div>
                      <a
                        href={buildWhatsAppUrl(
                          'Halo Catering Si Kembar Jogja, saya ingin konsultasi Paket Pernikahan All-In.',
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-gold"
                      >
                        Konsultasi Paket Wedding →
                      </a>
                    </div>
                  </div>
                </div>
              </ScrollReveal>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Ingin menyesuaikan kombinasi lauk atau jadwal test food?
                  </h2>
                  <p className="note-box-desc">
                    Hubungi Admin WhatsApp kami atau kirim rincian tanggal dan jumlah tamu agar tim
                    bisa menyiapkan penawaran menu yang pas.
                  </p>
                </div>
                <OrderTriggerButton
                  className="btn btn-primary"
                  defaultPaket="Prasmanan / Pernikahan"
                >
                  Isi Form Pemesanan
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'nasi-snack' ? (
            <>
              <NasiSnackCatalog />
              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Ingin tukar lauk atau tambah air mineral / buah?
                  </h2>
                  <p className="note-box-desc">
                    Semua paket nasi boks dan snack boks dapat disesuaikan dengan anggaran maupun
                    tema acara Anda.
                  </p>
                </div>
                <OrderTriggerButton
                  className="btn btn-primary"
                  defaultPaket="Nasi Boks (10rb-23rb)"
                >
                  Request Menu Custom
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'aqiqah' ? (
            <>
              <ScrollReveal>
                <div>
                  <div className="catalog-group-head">
                    <h2 className="catalog-group-title">Paket Kambing &amp; Jasa Masak Aqiqah</h2>
                    <span className="catalog-group-note">
                      Harga kambing sewaktu-waktu dapat menyesuaikan harga pasar
                    </span>
                  </div>
                  <div className="tactile-table-wrap">
                    <table className="tactile-table">
                      <thead>
                        <tr>
                          <th>Harga Kambing</th>
                          <th>Masak Tongseng / Gulai</th>
                          <th>Masak + Sate</th>
                          <th>Pesan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {AQIQAH_KAMBING_ROWS.map((row) => (
                          <tr key={row.kambing}>
                            <td data-label="Harga Kambing" className="tabular">
                              <strong
                                style={{ color: 'var(--brand-primary)', fontSize: '0.95rem' }}
                              >
                                {row.kambing}
                              </strong>
                            </td>
                            <td data-label="Masak Tongseng / Gulai">
                              <strong className="tabular">{row.masak}</strong> · {row.porsi}
                            </td>
                            <td data-label="Masak + Sate">
                              <strong className="tabular">{row.sate}</strong> · {row.tusuk}
                            </td>
                            <td className="td-action">
                              <a
                                href={buildWhatsAppUrl(
                                  `Halo Catering Si Kembar Jogja, saya ingin pesan Paket Aqiqah Kambing ${row.kambing}.`,
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-primary btn-sm"
                              >
                                Pesan Paket Ini
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </ScrollReveal>

              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Nasi Boks Pendamping Aqiqah</h2>
                  <span className="catalog-group-note">
                    Pilihan ukuran 16x16 cm hingga 24x24 cm Spesial
                  </span>
                </div>
                <div className="pkg-grid">
                  {AQIQAH_BOKS_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Nasi Boks Aqiqah"
                      delayMs={idx * 60}
                    />
                  ))}
                </div>
              </div>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">Konsultasikan porsi &amp; kartu ucapan aqiqah</h2>
                  <p className="note-box-desc">
                    Tim kami membantu mencocokkan ukuran kambing dengan jumlah boks yang ingin
                    dibagikan, termasuk pilihan cetak kartu nama buah hati.
                  </p>
                </div>
                <OrderTriggerButton className="btn btn-primary" defaultPaket="Paket Aqiqah">
                  Konsultasi Aqiqah via WA
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'tasyakuran' ? (
            <>
              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Paket Tasyakuran, Mitoni &amp; Selametan</h2>
                  <span className="catalog-group-note">
                    Gratis kartu ucapan · Opsional tambah 2 snack (+Rp6.000)
                  </span>
                </div>
                <div className="pkg-grid">
                  {TASYAKURAN_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Tasyakuran & Kenduri"
                      delayMs={(idx % 3) * 60}
                    />
                  ))}
                </div>
              </div>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Termasuk layanan cetak kartu ucapan &amp; request lauk tradisi
                  </h2>
                  <p className="note-box-desc">
                    Kirimkan redaksi nama dan doa acara melalui WhatsApp saat pemesanan agar kartu
                    ucapan dicetak rapi di setiap boks.
                  </p>
                </div>
                <OrderTriggerButton
                  className="btn btn-primary"
                  defaultPaket="Tasyakuran / Kenduri"
                >
                  Pesan via Form Cepat
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'ater-tumpeng' ? (
            <>
              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">
                    Paket Ater-Ater Tradisi Jawa &amp; Nasi Tumpeng
                  </h2>
                  <span className="catalog-group-note">
                    Hantaran rapi untuk kerabat, sesepuh, maupun peresmian kantor
                  </span>
                </div>
                <div className="pkg-grid">
                  {ATER_TUMPENG_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Ater-Ater & Tumpeng"
                      delayMs={(idx % 3) * 60}
                    />
                  ))}
                </div>
              </div>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Pesan Nasi Tumpeng untuk 10, 20, hingga 30+ porsi?
                  </h2>
                  <p className="note-box-desc">
                    Informasikan jumlah tamu dan tema acara Anda (syukuran, ulang tahun, atau grand
                    opening) untuk rekomendasi ukuran dan hiasan tumpeng.
                  </p>
                </div>
                <OrderTriggerButton
                  className="btn btn-primary"
                  defaultPaket="Ater-Ater / Nasi Tumpeng"
                >
                  Konsultasi Ukuran Tumpeng
                </OrderTriggerButton>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}
