import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  AQIQAH_BOKS_ITEMS,
  AQIQAH_KAMBING_ROWS,
  ATER_ATER_ITEMS,
  GUBUKAN_ROWS,
  MENU_PHOTO,
  NASI_BOKS_GROUPS,
  PRASMANAN_100_ITEMS,
  PRASMANAN_150_ITEMS,
  SERVICE_CATEGORIES,
  SNACK_BOKS_GROUPS,
  TASYAKURAN_ITEMS,
  TUMPENG_ITEMS,
  buildWhatsAppUrl,
  getServiceBySlug,
} from '@/lib/catalog-data';
import { OrderTriggerButton } from '@/components/landing/order-modal-context';
import {
  CategoryNavBar,
  PackageCard,
  PackageGroupList,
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

const WEDDING_INCLUDES = [
  'Catering Prasmanan',
  'Rias Pengantin',
  'Dekorasi Pelaminan',
  'Foto & Video Cinematic',
  'Orgen Tunggal / Qasidah',
  'Sound System & MC',
] as const;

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
                    <h2 className="catalog-group-title">Menu Gubuk &amp; Minuman</h2>
                    <span className="catalog-group-note">
                      Dapat dipadukan dengan paket prasmanan utama
                    </span>
                  </div>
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
                              <strong style={{ color: 'var(--brand-primary)' }}>{row.price}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </ScrollReveal>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Ingin menyesuaikan kombinasi lauk atau jadwal test food?
                  </h2>
                  <p className="note-box-desc">
                    Hubungi Admin WhatsApp kami atau kirim rincian tanggal dan jumlah tamu. Untuk
                    resepsi lengkap dengan rias, dekorasi, dan dokumentasi, lihat Paket Pernikahan
                    All-In.
                  </p>
                </div>
                <div className="note-box-actions">
                  <Link href="/paket/pernikahan" className="btn btn-secondary">
                    Paket Pernikahan
                  </Link>
                  <OrderTriggerButton
                    className="btn btn-primary"
                    defaultPaket={category.selectValue}
                  >
                    Isi Form Pemesanan
                  </OrderTriggerButton>
                </div>
              </div>
            </>
          ) : null}

          {category.slug === 'pernikahan' ? (
            <>
              <ScrollReveal>
                <div>
                  <div className="catalog-group-head">
                    <h2 className="catalog-group-title">Paket Pernikahan All-In</h2>
                    <span className="catalog-group-note">
                      Resepsi di rumah maupun gedung tanpa repot mengatur vendor terpisah
                    </span>
                  </div>
                  <div className="wedding-grid">
                    <div className="wedding-media">
                      <Image
                        src={MENU_PHOTO.mejaResepsi}
                        alt="Foto ilustrasi penataan meja resepsi pernikahan"
                        fill
                        sizes="(max-width: 860px) 100vw, 60vw"
                        style={{ objectFit: 'cover' }}
                      />
                      <span className="pkg-media-badge">Foto ilustrasi</span>
                    </div>

                    <div className="wedding-card-dark">
                      <div>
                        <p className="wedding-kicker">One-Stop Wedding Yogyakarta</p>
                        <h3 className="wedding-title">Satu Paket, Semua Kebutuhan Resepsi</h3>
                        <p className="wedding-desc">
                          Tim kami mengatur catering sekaligus vendor pendukung, sehingga keluarga
                          cukup berkoordinasi dengan satu kontak:
                        </p>
                        <ul className="wedding-list">
                          {WEDDING_INCLUDES.map((entry) => (
                            <li key={entry}>• {entry}</li>
                          ))}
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
                  <h2 className="note-box-title">Pilih menu catering resepsi Anda</h2>
                  <p className="note-box-desc">
                    Menu catering pernikahan dapat dipilih dari paket Prasmanan 100 dan 150+ porsi,
                    lengkap dengan aneka gubukan dan minuman segar.
                  </p>
                </div>
                <div className="note-box-actions">
                  <Link href="/paket/prasmanan" className="btn btn-secondary">
                    Lihat Menu Prasmanan
                  </Link>
                  <OrderTriggerButton
                    className="btn btn-primary"
                    defaultPaket={category.selectValue}
                  >
                    Isi Form Pemesanan
                  </OrderTriggerButton>
                </div>
              </div>
            </>
          ) : null}

          {category.slug === 'nasi-boks' ? (
            <>
              <PackageGroupList groups={NASI_BOKS_GROUPS} categoryLabel="Nasi Boks" />
              <div className="note-box">
                <div>
                  <h2 className="note-box-title">
                    Ingin tukar lauk atau tambah air mineral / buah?
                  </h2>
                  <p className="note-box-desc">
                    Semua paket nasi boks dapat disesuaikan dengan anggaran maupun tema acara Anda.
                  </p>
                </div>
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
                  Request Menu Custom
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'snack-boks' ? (
            <>
              <PackageGroupList groups={SNACK_BOKS_GROUPS} categoryLabel="Snack Boks" />
              <div className="note-box">
                <div>
                  <h2 className="note-box-title">Ingin kombinasi kue atau tambah air mineral?</h2>
                  <p className="note-box-desc">
                    Isi snack boks dapat disesuaikan dengan selera tamu, anggaran, maupun tema acara
                    Anda.
                  </p>
                </div>
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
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
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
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
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
                  Pesan via Form Cepat
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'ater-ater' ? (
            <>
              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Paket Ater-Ater Tradisi Jawa</h2>
                  <span className="catalog-group-note">
                    Hantaran rapi untuk kerabat, sesepuh, maupun peresmian kantor
                  </span>
                </div>
                <div className="pkg-grid">
                  {ATER_ATER_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Ater-Ater"
                      delayMs={(idx % 3) * 60}
                    />
                  ))}
                </div>
              </div>

              <div className="note-box">
                <div>
                  <h2 className="note-box-title">Butuh hantaran dalam jumlah banyak?</h2>
                  <p className="note-box-desc">
                    Informasikan jumlah paket, pilihan lauk, dan alamat pengantaran agar tim kami
                    menyiapkan jadwal masak dan kemasan yang sesuai.
                  </p>
                </div>
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
                  Pesan Ater-Ater
                </OrderTriggerButton>
              </div>
            </>
          ) : null}

          {category.slug === 'tumpeng' ? (
            <>
              <div>
                <div className="catalog-group-head">
                  <h2 className="catalog-group-title">Nasi Tumpeng Hias</h2>
                  <span className="catalog-group-note">
                    Pilihan tumpeng kuning atau putih · Ukuran menyesuaikan jumlah porsi
                  </span>
                </div>
                <div className="pkg-grid">
                  {TUMPENG_ITEMS.map((item, idx) => (
                    <PackageCard
                      key={item.name}
                      item={item}
                      categoryLabel="Nasi Tumpeng"
                      delayMs={idx * 60}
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
                <OrderTriggerButton className="btn btn-primary" defaultPaket={category.selectValue}>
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
