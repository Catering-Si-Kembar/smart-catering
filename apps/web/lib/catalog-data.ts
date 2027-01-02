export const WA_NUMBER = '6283845438372';
export const WA_DISPLAY = '+62 838-4543-8372';
export const MAPS_PLACE_URL =
  'https://www.google.com/maps/place/catering+si+kembar+jogja/data=!4m2!3m1!1s0x2e7a5bebaad72f2b:0x4ae7c2e961ff0514';
export const MAPS_EMBED_URL =
  'https://maps.google.com/maps?q=Catering%20Si%20Kembar%20Jogja%20Maguwoharjo%20Sleman&t=&z=15&ie=UTF8&iwloc=&output=embed';
export const INSTAGRAM_URL = 'https://instagram.com/cateringsikembar_jogja';
export const TIKTOK_URL = 'https://tiktok.com/@cateringsikembar_jogja';
export const FROZEN_IG_URL = 'https://instagram.com/frozenfoodsikembar';
export const LINKTREE_URL = 'https://linktr.ee/cateringsikembarjogja';

const ID_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function formatIndonesianDate(rawDate: string): string {
  const trimmed = rawDate.trim();
  if (!trimmed) return 'Belum ditentukan';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = ID_MONTH_NAMES[monthIdx];
  if (!monthName || day < 1 || day > 31) return trimmed;
  return `${day} ${monthName} ${year}`;
}

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function formatEventTime(rawTime: string): string {
  const trimmed = rawTime.trim();
  if (!trimmed) return 'Belum ditentukan';
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
  if (!match) return trimmed;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return trimmed;
  return `${String(hours).padStart(2, '0')}:${match[2]} WIB`;
}

export interface OrderFormWhatsAppInput {
  readonly nama: string;
  readonly wa: string;
  readonly paket: string;
  readonly tanggal: string;
  readonly jam: string;
  readonly porsi: string;
  readonly alamat: string;
  readonly catatan: string;
}

export function buildOrderFormWhatsAppMessage(input: OrderFormWhatsAppInput): string {
  const nama = input.nama.trim() || '-';
  const wa = input.wa.trim() || '-';
  const paket = input.paket.trim() || '-';
  const tanggal = formatIndonesianDate(input.tanggal);
  const jam = formatEventTime(input.jam);
  const rawPorsi = input.porsi.trim();
  const porsi = rawPorsi
    ? /^\d+$/.test(rawPorsi)
      ? `${rawPorsi} porsi`
      : rawPorsi
    : 'Belum ditentukan';
  const alamat = input.alamat.trim() || 'Belum ditentukan';
  const catatan = input.catatan.trim();

  const lines = [
    'Halo Admin Catering Si Kembar Jogja,',
    'Saya ingin berkonsultasi dan mengajukan pemesanan katering dengan rincian berikut:',
    '',
    '*DATA PEMESAN*',
    `Nama Pemesan: ${nama}`,
    `Nomor WhatsApp: ${wa}`,
    '',
    '*DETAIL PESANAN & ACARA*',
    `Jenis Paket: ${paket}`,
    `Tanggal Acara: ${tanggal}`,
    `Jam Acara: ${jam}`,
    `Perkiraan Jumlah: ${porsi}`,
    `Lokasi / Kecamatan: ${alamat}`,
  ];

  if (catatan) {
    lines.push(`Catatan Tambahan: ${catatan}`);
  }

  lines.push(
    '',
    'Mohon informasi ketersediaan jadwal, rincian menu, serta estimasi biayanya. Terima kasih.',
  );

  return lines.join('\n');
}

export interface QuickInquiryWhatsAppInput {
  readonly paket: string;
  readonly tanggal: string;
  readonly porsi: string;
  readonly lokasi: string;
}

export function buildQuickInquiryWhatsAppMessage(input: QuickInquiryWhatsAppInput): string {
  const paket = input.paket.trim() || 'Nasi Boks & Snack Boks';
  const tanggal = formatIndonesianDate(input.tanggal);
  const rawPorsi = input.porsi.trim();
  const porsi = rawPorsi
    ? /^\d+$/.test(rawPorsi)
      ? `${rawPorsi} porsi`
      : rawPorsi
    : 'Belum ditentukan';
  const lokasi = input.lokasi.trim() || 'Sleman / Yogyakarta';

  return [
    'Halo Admin Catering Si Kembar Jogja,',
    'Saya ingin menanyakan ketersediaan jadwal dan rekomendasi paket katering berikut:',
    '',
    '*CEK KETERSEDIAAN & REKOMENDASI*',
    `Jenis Layanan: ${paket}`,
    `Tanggal Acara: ${tanggal}`,
    `Perkiraan Jumlah: ${porsi}`,
    `Lokasi Acara: ${lokasi}`,
    '',
    'Mohon informasi ketersediaan tanggal dan pilihan menunya. Terima kasih.',
  ].join('\n');
}

export function buildPackageInquiryWhatsAppMessage(
  categoryLabel: string,
  packageName: string,
  price: string,
): string {
  return [
    'Halo Admin Catering Si Kembar Jogja,',
    'Saya tertarik memesan paket berikut:',
    '',
    `*${categoryLabel}*`,
    `Nama Paket: ${packageName}`,
    `Harga: ${price}`,
    '',
    'Mohon informasi ketersediaan jadwal dan cara pemesanannya. Terima kasih.',
  ].join('\n');
}

export type ServiceSlug =
  | 'prasmanan'
  | 'pernikahan'
  | 'nasi-boks'
  | 'snack-boks'
  | 'aqiqah'
  | 'tasyakuran'
  | 'ater-ater'
  | 'tumpeng';

export type ServiceIconKey =
  'prasmanan' | 'wedding' | 'box' | 'snack' | 'aqiqah' | 'tasyakuran' | 'ater' | 'tumpeng';

/**
 * Old combined category slugs that were shared before the categories were split.
 * They are redirected permanently in next.config.ts so shared links keep working.
 */
export const LEGACY_SERVICE_SLUG_REDIRECTS = [
  { from: 'nasi-snack', to: 'nasi-boks' },
  { from: 'ater-tumpeng', to: 'ater-ater' },
] as const satisfies readonly { readonly from: string; readonly to: ServiceSlug }[];

export interface ServiceCategory {
  readonly slug: ServiceSlug;
  readonly href: `/paket/${ServiceSlug}`;
  readonly title: string;
  readonly shortTitle: string;
  readonly heroKicker: string;
  readonly heroTitle: string;
  readonly heroSubtitle: string;
  readonly price: string;
  readonly compactPrice: string;
  readonly selectValue: string;
  readonly desc: string;
  readonly tags: readonly string[];
  readonly icon: ServiceIconKey;
  readonly img: string;
  readonly seoTitle: string;
  readonly seoDescription: string;
}

export interface PackageItem {
  readonly name: string;
  readonly price: string;
  readonly menu: readonly string[];
  /** Photo shown on top of the package card (local path or allowed remote URL). */
  readonly image: string;
  /** Optional descriptive alt text; the card falls back to the package name. */
  readonly imageAlt?: string;
}

export interface PackageGroup {
  readonly label: string;
  readonly note: string;
  readonly items: readonly PackageItem[];
}

export interface GubukanRow {
  readonly item: string;
  readonly price: string;
}

export interface AqiqahKambingRow {
  readonly kambing: string;
  readonly masak: string;
  readonly porsi: string;
  readonly sate: string;
  readonly tusuk: string;
}

export interface GalleryItem {
  readonly cat: 'nasiboks' | 'prasmanan' | 'tasyakuran' | 'tumpeng';
  readonly href: `/paket/${ServiceSlug}`;
  readonly label: string;
  readonly title: string;
  readonly desc: string;
  readonly img: string;
}

export const HERO_SLIDES = [
  {
    src: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1600&q=80',
    alt: 'Hidangan prasmanan hangat Catering Si Kembar Jogja',
  },
  {
    src: 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1600&q=80',
    alt: 'Penataan meja resepsi pernikahan dan jamuan keluarga',
  },
  {
    src: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1600&q=80',
    alt: 'Aneka menu katering rumahan dimasak segar setiap hari',
  },
] as const;

function unsplashPhoto(photoId: string, width = 900): string {
  return `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=${width}&q=80`;
}

/**
 * Temporary illustration photos (Unsplash License) used until the official Catering Si Kembar
 * menu photos are collected. Replace a value with a local path such as
 * `/images/menu/nasi-boks-paket-a.webp` once the real photo is available, then set
 * MENU_PHOTOS_ARE_ILLUSTRATIONS to false when every photo is official.
 */
export const MENU_PHOTOS_ARE_ILLUSTRATIONS = true;

export const MENU_PHOTO = {
  ayamGoreng: unsplashPhoto('photo-1569058242253-92a9c755a0ec'),
  ayamGorengSambal: unsplashPhoto('photo-1626645738196-c2a7c87a8f58'),
  ayamFilletCrispy: unsplashPhoto('photo-1562967914-608f82629710'),
  ayamBakar: unsplashPhoto('photo-1707896543059-ce6884f5c0d2'),
  ayamKuah: unsplashPhoto('photo-1631515243349-e0cb75fb8d3a'),
  nasiAyamTelur: unsplashPhoto('photo-1564671165093-20688ff1fffa'),
  nasiTelurKerupuk: unsplashPhoto('photo-1647093953000-9065ed6f85ef'),
  nasiRendang: unsplashPhoto('photo-1791012833696-f167d14d6cdf'),
  nasiCampurDaun: unsplashPhoto('photo-1638569099509-2f46eb4bb94e'),
  nasiKuning: unsplashPhoto('photo-1682142882858-0d46ae1234ad'),
  mieGoreng: unsplashPhoto('photo-1585032226651-759b368d7246'),
  nilaBakar: unsplashPhoto('photo-1556814901-18c866c057da'),
  dagingIris: unsplashPhoto('photo-1558030006-450675393462'),
  sateAyam: unsplashPhoto('photo-1599487488170-d11ec9c172f0'),
  hidanganNusantara: unsplashPhoto('photo-1791559219438-e07803de6d1a'),
  tampahHantaran: unsplashPhoto('photo-1768966741466-95aec5f70d0a'),
  ketupat: unsplashPhoto('photo-1779810888620-522b14f38ff3'),
  jajanPasar: unsplashPhoto('photo-1528034731963-671a69eb642f'),
  kueTradisional: unsplashPhoto('photo-1754617438035-712ddf5500ef'),
  puding: unsplashPhoto('photo-1488477181946-6428a0291777'),
  kueLapis: unsplashPhoto('photo-1565958011703-44f9829ba187'),
  kueKering: unsplashPhoto('photo-1558961363-fa8fdf82db35'),
  prasmananBuffet: unsplashPhoto('photo-1555244162-803834f70033'),
  mejaPrasmanan: unsplashPhoto('photo-1530062845289-9109b2c9c868'),
  mejaResepsi: unsplashPhoto('photo-1511795409834-ef04bbd61622'),
} as const;

export const SERVICE_CATEGORIES: readonly ServiceCategory[] = [
  {
    slug: 'prasmanan',
    href: '/paket/prasmanan',
    title: 'Prasmanan & Gubukan',
    shortTitle: 'Prasmanan',
    heroKicker: 'Mulai Rp20.000 / porsi · Min. 100 Porsi',
    heroTitle: 'Prasmanan & Menu Gubukan',
    heroSubtitle:
      'Pilihan prasmanan 100 dan 150+ porsi lengkap dengan alat makan, aneka pondokan gubukan, serta minuman segar untuk acara keluarga, kantor, maupun resepsi di Sleman dan Yogyakarta.',
    price: 'Mulai Rp20.000/porsi',
    compactPrice: 'Rp20.000/porsi',
    selectValue: 'Prasmanan (min. 100 porsi)',
    desc: 'Prasmanan 100-150+ porsi lengkap dengan aneka gubukan dan minuman segar.',
    tags: ['Prasmanan 100 Porsi', 'Prasmanan 150 Porsi', 'Gubukan & Minuman'],
    icon: 'prasmanan',
    img: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Prasmanan & Menu Gubukan',
    seoDescription:
      'Daftar harga paket prasmanan Catering Si Kembar Jogja mulai Rp20.000/porsi untuk 100 dan 150+ porsi, serta menu gubukan dan minuman mulai Rp4.000.',
  },
  {
    slug: 'pernikahan',
    href: '/paket/pernikahan',
    title: 'Pernikahan / Wedding',
    shortTitle: 'Pernikahan',
    heroKicker: 'One-Stop Wedding Yogyakarta · Konsultasi Gratis',
    heroTitle: 'Paket Pernikahan All-In',
    heroSubtitle:
      'Catering prasmanan, rias pengantin, dekorasi pelaminan, dokumentasi, hiburan, hingga sound system dan MC dalam satu paket untuk resepsi di rumah maupun gedung.',
    price: 'Paket All-In · Konsultasi',
    compactPrice: 'Konsultasi',
    selectValue: 'Pernikahan / Wedding All-In',
    desc: 'Satu paket resepsi: catering, rias, dekorasi, dokumentasi, hiburan, dan MC.',
    tags: ['Wedding All-In', 'Rias & Dekorasi', 'Foto & Video'],
    icon: 'wedding',
    img: 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Pernikahan All-In Yogyakarta',
    seoDescription:
      'Paket Pernikahan All-In Catering Si Kembar Jogja: catering prasmanan, rias pengantin, dekorasi pelaminan, foto & video, hiburan, sound system, dan MC.',
  },
  {
    slug: 'nasi-boks',
    href: '/paket/nasi-boks',
    title: 'Nasi Boks',
    shortTitle: 'Nasi Boks',
    heroKicker: 'Mulai Rp10.000 / boks · Bebas Request Lauk',
    heroTitle: 'Paket Nasi Boks',
    heroSubtitle:
      'Pilihan nasi boks Rp10.000 hingga Rp23.000 yang praktis dan higienis untuk rapat instansi, pengajian, seminar kampus, hingga kegiatan komunitas di Sleman dan Yogyakarta.',
    price: 'Mulai Rp10.000/boks',
    compactPrice: 'Rp10.000/boks',
    selectValue: 'Nasi Boks (10rb-23rb)',
    desc: 'Nasi boks praktis untuk rapat, pengajian, dan seminar dengan lauk fleksibel.',
    tags: ['Rp10rb - Rp23rb', 'Nasi Uduk & Kuning', 'Bebas Request Lauk'],
    icon: 'box',
    img: 'https://images.unsplash.com/photo-1564671165093-20688ff1fffa?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Nasi Boks',
    seoDescription:
      'Daftar harga Nasi Boks Catering Si Kembar Jogja Rp10.000 hingga Rp23.000 untuk rapat, pengajian, seminar, dan acara keluarga.',
  },
  {
    slug: 'snack-boks',
    href: '/paket/snack-boks',
    title: 'Snack Boks',
    shortTitle: 'Snack Boks',
    heroKicker: 'Mulai Rp9.000 / boks · Fresh Setiap Pagi',
    heroTitle: 'Paket Snack Boks & Jajan Pasar',
    heroSubtitle:
      'Kombinasi kue tradisional dan modern Rp9.000 hingga Rp15.000 per boks, dibuat segar setiap pagi untuk rapat, seminar, arisan, hingga jamuan tamu kehormatan.',
    price: 'Mulai Rp9.000/boks',
    compactPrice: 'Rp9.000/boks',
    selectValue: 'Snack Boks (9rb-15rb)',
    desc: 'Kue tradisional dan modern fresh setiap pagi untuk rapat dan seminar.',
    tags: ['Rp9rb - Rp15rb', 'Jajan Pasar', 'Kue Modern'],
    icon: 'snack',
    img: 'https://images.unsplash.com/photo-1528034731963-671a69eb642f?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Snack Boks & Jajan Pasar',
    seoDescription:
      'Daftar harga Snack Boks Catering Si Kembar Jogja Rp9.000 hingga Rp15.000 berisi kue tradisional dan modern untuk rapat, seminar, dan arisan.',
  },
  {
    slug: 'aqiqah',
    href: '/paket/aqiqah',
    title: 'Paket Aqiqah',
    shortTitle: 'Paket Aqiqah',
    heroKicker: 'Kambing mulai Rp2.500.000 · Boks mulai Rp9.000',
    heroTitle: 'Paket Aqiqah & Syukuran Bayi',
    heroSubtitle:
      'Pilihan kambing siap masak tongseng, gulai, atau sate beserta nasi boks pendamping berbagai ukuran. Praktis, higienis, dan siap dibagikan untuk keluarga dan tetangga.',
    price: 'Kambing mulai Rp2,5 jt',
    compactPrice: 'Mulai Rp2,5 jt',
    selectValue: 'Paket Aqiqah',
    desc: 'Kambing siap masak tongseng, gulai, atau sate lengkap dengan nasi boks aqiqah.',
    tags: ['Tongseng & Gulai', 'Opsi + Sate', 'Boks 16x16 s.d. 24x24'],
    icon: 'aqiqah',
    img: 'https://images.unsplash.com/photo-1529042410759-befb1204b468?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Aqiqah Kambing & Nasi Boks',
    seoDescription:
      'Daftar harga Paket Aqiqah Catering Si Kembar Jogja: pilihan kambing, jasa masak tongseng/gulai/sate, dan nasi boks pendamping 16x16 s.d. 24x24 cm.',
  },
  {
    slug: 'tasyakuran',
    href: '/paket/tasyakuran',
    title: 'Tasyakuran & Kenduri',
    shortTitle: 'Tasyakuran & Kenduri',
    heroKicker: 'Mulai Rp18.000 / boks · Gratis Kartu Ucapan',
    heroTitle: 'Tasyakuran, Mitoni & Kenduri',
    heroSubtitle:
      'Sajian tradisi kenduri Jawa, syukuran rumah, mitoni 7 bulanan, hingga selametan dan tahlilan dengan kemasan rapi dan opsi tambah 2 snack (+Rp6.000).',
    price: 'Mulai Rp18.000/boks',
    compactPrice: 'Rp18.000/boks',
    selectValue: 'Tasyakuran / Kenduri',
    desc: 'Paket syukuran, mitoni, selametan, dan tahlilan gratis kartu ucapan.',
    tags: ['Tasyakuran 18rb-42rb', 'Kenduri Mitoni', 'Selametan / Tahlilan'],
    icon: 'tasyakuran',
    img: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Tasyakuran, Mitoni & Selametan',
    seoDescription:
      'Daftar harga paket Tasyakuran, Kenduri Mitoni, dan Selametan/Tahlilan Catering Si Kembar Jogja mulai Rp18.000/boks gratis kartu ucapan.',
  },
  {
    slug: 'ater-ater',
    href: '/paket/ater-ater',
    title: 'Ater-Ater',
    shortTitle: 'Ater-Ater',
    heroKicker: 'Mulai Rp52.000 / paket · Hantaran Tradisi Jawa',
    heroTitle: 'Paket Ater-Ater Tradisi Jawa',
    heroSubtitle:
      'Hantaran ater-ater dengan pilihan ayam utuh, ayam separo, nila bakar, atau bandeng goreng, dikemas rapi untuk kerabat, sesepuh, maupun peresmian kantor.',
    price: 'Mulai Rp52.000/paket',
    compactPrice: 'Rp52.000/paket',
    selectValue: 'Ater-Ater',
    desc: 'Hantaran tradisi ayam utuh, ayam separo, nila bakar, atau bandeng goreng.',
    tags: ['Rp52rb - Rp92rb', 'Ayam Utuh & Separo', 'Nila & Bandeng'],
    icon: 'ater',
    img: 'https://images.unsplash.com/photo-1768966741466-95aec5f70d0a?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Ater-Ater Tradisi Jawa',
    seoDescription:
      'Daftar harga Paket Ater-Ater tradisi Jawa Catering Si Kembar Jogja Rp52.000 hingga Rp92.000 dengan pilihan ayam utuh, nila bakar, atau bandeng goreng.',
  },
  {
    slug: 'tumpeng',
    href: '/paket/tumpeng',
    title: 'Nasi Tumpeng',
    shortTitle: 'Nasi Tumpeng',
    heroKicker: 'Tumpeng Hias Custom · Kuning atau Putih',
    heroTitle: 'Nasi Tumpeng Hias',
    heroSubtitle:
      'Nasi tumpeng kuning atau putih hias dengan lauk Nusantara lengkap dan ukiran sayur. Ukuran menyesuaikan jumlah porsi syukuran, ulang tahun, hingga grand opening.',
    price: 'Harga sesuai porsi',
    compactPrice: 'Tanya Admin',
    selectValue: 'Nasi Tumpeng',
    desc: 'Tumpeng kuning atau putih hias dengan lauk Nusantara, ukuran sesuai porsi.',
    tags: ['Tumpeng Kuning', 'Tumpeng Putih', 'Custom Porsi'],
    icon: 'tumpeng',
    img: 'https://images.unsplash.com/photo-1638569099509-2f46eb4bb94e?auto=format&fit=crop&w=900&q=80',
    seoTitle: 'Paket Nasi Tumpeng Hias',
    seoDescription:
      'Pesan Nasi Tumpeng Kuning atau Putih hias Catering Si Kembar Jogja dengan lauk Nusantara lengkap, ukuran menyesuaikan jumlah porsi acara.',
  },
] as const;

export const ORDER_SELECT_OPTIONS: readonly string[] = SERVICE_CATEGORIES.map(
  (category) => category.selectValue,
);

export const DEFAULT_ORDER_PAKET = 'Nasi Boks (10rb-23rb)';

export function getServiceBySlug(slug: string): ServiceCategory | undefined {
  return SERVICE_CATEGORIES.find((item) => item.slug === slug);
}

export const GALLERY_ITEMS: readonly GalleryItem[] = [
  {
    cat: 'nasiboks',
    href: '/paket/nasi-boks',
    label: 'Nasi Boks',
    title: 'Nasi Boks Rapi & Higienis',
    desc: 'Pilihan paket Rp10.000 hingga Rp23.000, bebas request menu sesuai acara.',
    img: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=900&q=80',
  },
  {
    cat: 'prasmanan',
    href: '/paket/prasmanan',
    label: 'Prasmanan',
    title: 'Setup Prasmanan & Gubukan',
    desc: 'Prasmanan mulai Rp20.000/porsi, gubukan mulai Rp8.000, dan paket wedding all-in.',
    img: 'https://images.unsplash.com/photo-1530062845289-9109b2c9c868?auto=format&fit=crop&w=900&q=80',
  },
  {
    cat: 'tasyakuran',
    href: '/paket/tasyakuran',
    label: 'Tasyakuran',
    title: 'Paket Tasyakuran & Kenduri',
    desc: 'Lengkap ayam kremes atau bacem, sambel goreng krecek, dan gratis kartu ucapan.',
    img: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80',
  },
  {
    cat: 'tumpeng',
    href: '/paket/tumpeng',
    label: 'Nasi Tumpeng',
    title: 'Nasi Tumpeng Kuning Hias',
    desc: 'Nasi tumpeng kuning dan putih hias dengan lauk Nusantara lengkap.',
    img: 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?auto=format&fit=crop&w=900&q=80',
  },
  {
    cat: 'nasiboks',
    href: '/paket/snack-boks',
    label: 'Snack Boks',
    title: 'Snack Boks & Jajan Pasar',
    desc: 'Pilihan jajanan tradisional dan kue modern mulai Rp9.000 hingga Rp15.000 per boks.',
    img: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=80',
  },
  {
    cat: 'prasmanan',
    href: '/paket/pernikahan',
    label: 'Pernikahan',
    title: 'Banquet & Wedding All-In',
    desc: 'Layanan resepsi lengkap: prasmanan, rias pengantin, dekorasi, dokumentasi, dan MC.',
    img: 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=900&q=80',
  },
] as const;

export const NASI_BOKS_GROUPS: readonly PackageGroup[] = [
  {
    label: 'Nasi Boks Rp10.000 / boks',
    note: 'Praktis untuk rapat, pengajian, dan kegiatan harian',
    items: [
      {
        name: 'Paket A (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.ayamGoreng,
        menu: ['Nasi Putih', 'Ayam Crispy', 'Sambal', 'Lalapan', 'Kerupuk'],
      },
      {
        name: 'Paket B (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.ayamKuah,
        menu: ['Nasi Putih', 'Ayam Tongseng', 'Acar', 'Kerupuk'],
      },
      {
        name: 'Paket C (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.nasiRendang,
        menu: ['Nasi Putih', 'Ayam Rendang', 'Mie Bihun', 'Kerupuk'],
      },
      {
        name: 'Paket D (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.mieGoreng,
        menu: ['Nasi Putih', 'Ayam Semur', 'Mie Goreng', 'Kerupuk'],
      },
    ],
  },
  {
    label: 'Nasi Boks Rp13.000 / boks',
    note: 'Lengkap dengan sayur/mie dan buah segar',
    items: [
      {
        name: 'Paket A (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.ayamGorengSambal,
        menu: ['Nasi Putih', 'Ayam Crispy', 'Oseng Tempe', 'Buah', 'Kerupuk'],
      },
      {
        name: 'Paket B (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.nasiTelurKerupuk,
        menu: ['Nasi Putih', 'Telur Semur', 'Tempe Kering', 'Mie Goreng / Buah', 'Kerupuk'],
      },
      {
        name: 'Paket C (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.nasiCampurDaun,
        menu: [
          'Nasi Putih',
          'Telur Balado',
          'Orak-arik / Oseng Tempe',
          'Mie Soun / Buah',
          'Kerupuk',
        ],
      },
      {
        name: 'Paket D (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.nasiRendang,
        menu: ['Nasi Putih', 'Ayam Tongseng / Rendang', 'Mie Goreng / Bihun', 'Buah', 'Kerupuk'],
      },
    ],
  },
  {
    label: 'Nasi Boks Rp16.000 / boks',
    note: 'Pilihan Nasi Putih, Nasi Uduk, atau Nasi Kuning',
    items: [
      {
        name: 'Paket A (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.ayamGoreng,
        menu: ['Nasi Putih', 'Ayam Crispy / Bacem', 'Sambal', 'Lalapan', 'Buah', 'Kerupuk'],
      },
      {
        name: 'Paket B (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.nasiCampurDaun,
        menu: ['Nasi Uduk', 'Ayam Crispy', 'Tempe Kering', 'Sambal', 'Buah', 'Kerupuk'],
      },
      {
        name: 'Paket C (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.nasiKuning,
        menu: [
          'Nasi Kuning',
          'Ayam Bacem / Crispy',
          'Tempe Kering',
          'Telur Dadar / Mie',
          'Buah',
          'Kerupuk',
        ],
      },
      {
        name: 'Paket D (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.mieGoreng,
        menu: [
          'Nasi Putih',
          'Ayam Crispy / Semur',
          'Oseng Janggel / Lombok Ijo / Buncis',
          'Mie Goreng',
          'Buah',
          'Kerupuk',
        ],
      },
      {
        name: 'Paket E (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.nasiRendang,
        menu: [
          'Nasi Putih',
          'Ayam Rendang / Bacem',
          'Sambel Goreng Krecek',
          'Acar',
          'Buah',
          'Kerupuk',
        ],
      },
      {
        name: 'Paket F (16rb)',
        price: 'Rp16.000',
        image: MENU_PHOTO.ayamKuah,
        menu: [
          'Nasi Putih',
          'Ayam Tongseng',
          'Oseng Tempe Lombok Ijo',
          'Mie Bihun',
          'Buah',
          'Kerupuk',
        ],
      },
    ],
  },
  {
    label: 'Nasi Boks Rp19.000 & Rp23.000 / boks',
    note: 'Favorit untuk rapat instansi dan acara keluarga besar',
    items: [
      {
        name: 'Paket A (19rb)',
        price: 'Rp19.000',
        image: MENU_PHOTO.ayamBakar,
        menu: ['Nasi Putih', 'Ayam Bakar', 'Capcay', 'Sambal', 'Lalapan', 'Kerupuk'],
      },
      {
        name: 'Paket B (19rb)',
        price: 'Rp19.000',
        image: MENU_PHOTO.dagingIris,
        menu: ['Nasi Putih', 'Daging Bistik / Rendang', 'Sambel Goreng Kentang', 'Kerupuk'],
      },
      {
        name: 'Paket D (19rb)',
        price: 'Rp19.000',
        image: MENU_PHOTO.nilaBakar,
        menu: ['Nasi Putih', 'Nila Bakar', 'Sambal', 'Lalapan'],
      },
      {
        name: 'Paket A (23rb)',
        price: 'Rp23.000',
        image: MENU_PHOTO.hidanganNusantara,
        menu: [
          'Nasi Putih',
          'Ayam Bakar / Bacem',
          'Gudangan',
          'Oseng Tempe Lombok Ijo',
          'Buah',
          'Kerupuk',
        ],
      },
      {
        name: 'Paket C (23rb)',
        price: 'Rp23.000',
        image: MENU_PHOTO.nilaBakar,
        menu: ['Nasi Putih', 'Nila Bakar', 'Gudangan', 'Sambal', 'Lalapan', 'Buah', 'Kerupuk'],
      },
      {
        name: 'Paket F (23rb)',
        price: 'Rp23.000',
        image: MENU_PHOTO.ayamFilletCrispy,
        menu: [
          'Nasi Putih',
          'Ayam Crispy / Bacem',
          'Capcay / Kentang',
          'Sambal',
          'Lalapan',
          'Buah',
          'Kerupuk',
          'Air Mineral',
        ],
      },
    ],
  },
] as const;

export const SNACK_BOKS_GROUPS: readonly PackageGroup[] = [
  {
    label: 'Snack Boks Rp9.000 - Rp10.000',
    note: '3 pilihan kue tradisional dan modern fresh setiap pagi',
    items: [
      {
        name: 'Pilihan 1 (9rb)',
        price: 'Rp9.000',
        image: MENU_PHOTO.jajanPasar,
        menu: ['Risol / Pastel', 'Kue Talam / Klepon', 'Cemilan'],
      },
      {
        name: 'Pilihan 2 (9rb)',
        price: 'Rp9.000',
        image: MENU_PHOTO.kueTradisional,
        menu: ['Lemper / Arem-arem', 'Tahu Bakso / Pastel', 'Cemilan'],
      },
      {
        name: 'Pilihan 1 (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.puding,
        menu: ['Risol / Martabak', 'Lemper / Arem-arem', 'Klepon / Puding / Kue Talam'],
      },
      {
        name: 'Pilihan 2 (10rb)',
        price: 'Rp10.000',
        image: MENU_PHOTO.kueLapis,
        menu: ['Pastel / Tahu Bakso', 'Kue Iris / Lemper / Sus Fla', 'Cemilan / Air Mineral'],
      },
    ],
  },
  {
    label: 'Snack Boks Rp13.000 - Rp15.000',
    note: 'Pilihan komplit 4-5 item untuk seminar dan tamu kehormatan',
    items: [
      {
        name: 'Pilihan 1 (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.kueKering,
        menu: ['Lemper / Arem-arem', 'Pastel', 'Pie Buah', 'Kue Iris / Sus Fla'],
      },
      {
        name: 'Pilihan 2 (13rb)',
        price: 'Rp13.000',
        image: MENU_PHOTO.jajanPasar,
        menu: ['Arem-arem', 'Risol', 'Klepon', 'Cemilan', 'Air Mineral'],
      },
      {
        name: 'Paket Komplit 5 Kategori (15rb)',
        price: 'Rp15.000',
        image: MENU_PHOTO.kueTradisional,
        menu: [
          'Arem-arem / Lemper / Kue Iris',
          'Tahu Bakso / Pastel / Risol / Martabak',
          'Klepon / Sus Fla / Puding / Pie Buah',
          'Dadar Gulung / Kue Talam / Bolu Kukus',
          'Cemilan / Air Mineral',
        ],
      },
    ],
  },
] as const;

export const PRASMANAN_100_ITEMS: readonly PackageItem[] = [
  {
    name: 'Prasmanan Paket A',
    price: 'Rp20.000',
    image: MENU_PHOTO.prasmananBuffet,
    menu: [
      'Nasi Putih',
      'Sambel Goreng Krecek / Telur Puyuh',
      'Ayam Fillet Crispy',
      'Telur Semur / Oseng Daun Kates / Mie',
      'Acar & Kerupuk',
    ],
  },
  {
    name: 'Prasmanan Paket B',
    price: 'Rp22.000',
    image: MENU_PHOTO.mejaPrasmanan,
    menu: [
      'Nasi Putih',
      'Sambel Goreng Krecek Kreni',
      'Ayam Fillet Crispy',
      'Gelantin',
      'Mie Goreng / Soun Pedas',
      'Acar & Kerupuk',
    ],
  },
  {
    name: 'Prasmanan Paket C',
    price: 'Rp22.000',
    image: MENU_PHOTO.hidanganNusantara,
    menu: [
      'Nasi Putih',
      'Sambel Goreng Krecek Kreni',
      'Ayam Semur / Bacem / Crispy',
      'Telur Semur Separo',
      'Oseng Janggel / Mie Soun Pedas',
      'Acar & Kerupuk',
    ],
  },
] as const;

export const PRASMANAN_150_ITEMS: readonly PackageItem[] = [
  {
    name: 'Prasmanan 150 · Paket A',
    price: 'Rp25.000',
    image: MENU_PHOTO.ayamFilletCrispy,
    menu: [
      'Nasi Putih & Soup',
      'Sambel Goreng Krecek Telur Puyuh',
      'Ayam Fillet Crispy / Teriyaki',
      'Mie Goreng',
      'Acar & Kerupuk',
    ],
  },
  {
    name: 'Prasmanan 150 · Paket B',
    price: 'Rp30.000',
    image: MENU_PHOTO.sateAyam,
    menu: [
      'Nasi Putih & Soup',
      'Sambel Goreng Kreni / Krecek',
      'Fillet Ikan Gurameh / Ayam Crispy',
      'Sate Ayam / Ayam Teriyaki',
      'Asam-asam Janggel / Soun Pedas',
      'Acar & Kerupuk',
    ],
  },
  {
    name: 'Prasmanan 150 · Paket C',
    price: 'Rp35.000',
    image: MENU_PHOTO.dagingIris,
    menu: [
      'Nasi Putih & Soup',
      'Sambel Goreng Krecek Kreni',
      'Fillet Ikan / Ayam Crispy & Bistik Gelantin',
      'Oseng Daging Lombok Ijo / Sate Ayam',
      'Capcay, Acar & Kerupuk',
    ],
  },
] as const;

export const GUBUKAN_ROWS: readonly GubukanRow[] = [
  { item: 'Soto Ayam, Siomay, Bakso, Pempek', price: 'Rp8.000' },
  {
    item: 'Empal Gentong, Soto Daging, Sate Ayam + Lontong, Selat Solo, Rawon, Dimsum',
    price: 'Rp10.000',
  },
  { item: 'Tengkleng, Sate / Gule / Tongseng Kambing, Gule Sapi', price: 'Rp12.000' },
  { item: 'Soft Drink / Jus Jambu · Es Dawet / Es Cream · Sup Buah', price: 'Rp4.000 - Rp6.000' },
] as const;

export const AQIQAH_KAMBING_ROWS: readonly AqiqahKambingRow[] = [
  {
    kambing: 'Rp2.500.000',
    masak: 'Rp750.000',
    porsi: '100-140 porsi',
    sate: 'Rp950.000',
    tusuk: '160-200 tusuk + 50-70 porsi',
  },
  {
    kambing: 'Rp3.000.000',
    masak: 'Rp800.000',
    porsi: '160-200 porsi',
    sate: 'Rp1.000.000',
    tusuk: '200-250 tusuk + 80-110 porsi',
  },
  {
    kambing: 'Rp3.500.000',
    masak: 'Rp850.000',
    porsi: '210-260 porsi',
    sate: 'Rp1.100.000',
    tusuk: '250-280 tusuk + 120-140 porsi',
  },
] as const;

export const AQIQAH_BOKS_ITEMS: readonly PackageItem[] = [
  {
    name: 'Boks 16x16 / 18x15 cm',
    price: 'Rp9.000 - Rp10.000',
    image: MENU_PHOTO.nasiTelurKerupuk,
    menu: ['Nasi Putih', 'Acar', 'Pisang', 'Kerupuk'],
  },
  {
    name: 'Boks 20x20 cm (Standar / +Mie)',
    price: 'Rp15.000 - Rp20.000',
    image: MENU_PHOTO.nasiCampurDaun,
    menu: [
      'Nasi Putih',
      'Gudangan / Urap',
      'Telur',
      'Opsional Mie Goreng',
      'Acar, Pisang & Kerupuk',
    ],
  },
  {
    name: 'Boks 20x20 (+Ayam) / 22x22 / 24x24',
    price: 'Rp25.000 - Rp42.000',
    image: MENU_PHOTO.ayamGoreng,
    menu: [
      'Nasi Putih / Uduk Ayam Kampung',
      'Gudangan, Sambel Goreng Krecek',
      'Telur, Ayam Goreng, Mie Goreng',
      'Kerupuk + Peyek & Bonus Jajan Pasar',
    ],
  },
] as const;

export const TASYAKURAN_ITEMS: readonly PackageItem[] = [
  {
    name: 'Tasyakuran 18x18 cm',
    price: 'Rp18.000',
    image: MENU_PHOTO.hidanganNusantara,
    menu: ['Nasi Putih', 'Gudangan / Urap', 'Telur', 'Mie Goreng', 'Pisang & Kerupuk'],
  },
  {
    name: 'Tasyakuran 20x20 - 22x22 cm',
    price: 'Rp25.000 - Rp35.000',
    image: MENU_PHOTO.ayamGorengSambal,
    menu: [
      'Nasi Putih',
      'Gudangan / Urap & Sambel Goreng Krecek',
      'Ayam Goreng / Semur, Telur, Mie Goreng',
      'Pisang & Kerupuk',
    ],
  },
  {
    name: 'Tasyakuran 22x22 Komplit',
    price: 'Rp42.000',
    image: MENU_PHOTO.nasiCampurDaun,
    menu: [
      'Nasi Putih & Nasi Uduk Ayam Kampung',
      'Gudangan, Sambel Goreng Krecek',
      'Telur, Ayam Goreng, Mie',
      'Kerupuk + Peyek & Bonus Jajan Pasar',
    ],
  },
  {
    name: 'Kenduri Mitoni (Paket A / B)',
    price: 'Rp42.000 - Rp47.000',
    image: MENU_PHOTO.ketupat,
    menu: [
      'Nasi Putih / Uduk Ayam Kampung',
      'Krecek, Mie, Ayam, Telur Rebus, Gudangan',
      'Pisang Emas, Ketupat, Rujak & Kerupuk',
    ],
  },
  {
    name: 'Selametan / Tahlilan (A / B)',
    price: 'Rp39.000 - Rp44.000',
    image: MENU_PHOTO.tampahHantaran,
    menu: [
      'Nasi Putih / Uduk Ayam Kampung',
      'Krecek, Mie, Ayam Goreng, Telur',
      'Ketan + Apem, Kolak, Pisang & Kerupuk',
    ],
  },
] as const;

export const ATER_ATER_ITEMS: readonly PackageItem[] = [
  {
    name: 'Ater-Ater 52rb & 62rb',
    price: 'Rp52.000 - Rp62.000',
    image: MENU_PHOTO.ayamGoreng,
    menu: [
      'Nasi Putih',
      'Ayam Kremes / Bacem Separo',
      'Opsional Krecek, Telur Mentah (3), Mie Goreng',
      'Sambal, Lalapan & Kerupuk',
    ],
  },
  {
    name: 'Ater-Ater 67rb - 77rb',
    price: 'Rp67.000 - Rp77.000',
    image: MENU_PHOTO.tampahHantaran,
    menu: [
      'Pilihan Ayam Kremes/Bacem Utuh atau Nila Bakar (4 ekor)',
      'Atau paket lengkap Krecek, Telur Asin/Mentah, Capjae, Mie',
      'Sambal, Lalapan & Kerupuk',
    ],
  },
  {
    name: 'Ater-Ater 82rb - 92rb',
    price: 'Rp82.000 - Rp92.000',
    image: MENU_PHOTO.nilaBakar,
    menu: [
      'Pilihan Ayam Utuh, Bandeng Goreng, atau Nila Bakar (4-5 ekor)',
      'Krecek, Telur Asin, Mie Soun Pedas, Capjae',
      'Sambal, Lalapan & Kerupuk',
    ],
  },
] as const;

export const TUMPENG_ITEMS: readonly PackageItem[] = [
  {
    name: 'Nasi Tumpeng Kuning Hias',
    price: 'Tanya Admin',
    image: MENU_PHOTO.nasiKuning,
    menu: [
      'Nasi kuning bentuk kerucut dengan ukiran sayur',
      'Lauk Nusantara lengkap',
      'Ukuran menyesuaikan jumlah porsi acara',
    ],
  },
  {
    name: 'Nasi Tumpeng Putih Hias',
    price: 'Tanya Admin',
    image: MENU_PHOTO.nasiCampurDaun,
    menu: [
      'Nasi putih bentuk kerucut dengan ukiran sayur',
      'Lauk Nusantara lengkap',
      'Ukuran menyesuaikan jumlah porsi acara',
    ],
  },
] as const;
