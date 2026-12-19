import { randomBytes } from 'node:crypto';

import { getDb, hashPassword } from '../src/index.js';
import { seedCsvDataset } from '../src/seed-csv.js';

type SeedRole = 'ADMIN' | 'STAFF';

interface SeedTeamUser {
  username: string;
  name: string;
  role: SeedRole;
  whatsappNumber?: string;
}

function optionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function resolveSeedPassword(envName: string, label: string): string {
  const fromEnv = optionalEnv(envName);
  if (fromEnv) {
    if (fromEnv.length < 12) {
      throw new Error(`${envName} minimal 12 karakter.`);
    }
    return fromEnv;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${envName} wajib diisi saat seeder dijalankan dengan NODE_ENV=production.`);
  }
  const generated = randomBytes(12).toString('base64url');
  console.warn(
    `! ${envName} kosong. Kata sandi acak untuk ${label} (hanya dipakai bila akun baru dibuat di lingkungan lokal): ${generated}`,
  );
  return generated;
}

function parseTeamUsers(raw: string | undefined): SeedTeamUser[] {
  if (!raw?.trim()) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('SEED_TEAM_USERS harus berupa JSON array.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('SEED_TEAM_USERS harus berupa JSON array.');
  }
  return parsed.map((item: unknown, index: number): SeedTeamUser => {
    const entry = (item ?? {}) as Partial<SeedTeamUser>;
    if (typeof entry.username !== 'string' || typeof entry.name !== 'string') {
      throw new Error(`SEED_TEAM_USERS[${index}] wajib memiliki username dan name.`);
    }
    const role: SeedRole = entry.role === 'STAFF' ? 'STAFF' : 'ADMIN';
    return {
      username: entry.username,
      name: entry.name,
      role,
      ...(typeof entry.whatsappNumber === 'string' && entry.whatsappNumber
        ? { whatsappNumber: entry.whatsappNumber }
        : {}),
    };
  });
}

export async function seed() {
  const db = getDb();
  console.log('Seeding Smart Catering database via Prisma...');

  // 1. Seed Users (ADMIN and STAFF)
  // Kata sandi dan nomor WhatsApp tidak ditulis di kode karena repositori bersifat publik.
  const adminPasswordHash = hashPassword(
    resolveSeedPassword('SEED_ADMIN_PASSWORD', 'admin_catering'),
  );
  const staffPasswordHash = hashPassword(resolveSeedPassword('SEED_STAFF_PASSWORD', 'staf_dapur'));
  const adminWhatsapp = optionalEnv('SEED_ADMIN_WHATSAPP');
  const staffWhatsapp = optionalEnv('SEED_STAFF_WHATSAPP');

  const admin = await db.user.upsert({
    where: { username: 'admin_catering' },
    update: {
      name: 'Pengelola Katering (Owner)',
      role: 'ADMIN',
      ...(adminWhatsapp ? { whatsappNumber: adminWhatsapp } : {}),
    },
    create: {
      username: 'admin_catering',
      passwordHash: adminPasswordHash,
      name: 'Pengelola Katering (Owner)',
      role: 'ADMIN',
      whatsappNumber: adminWhatsapp ?? null,
      isActive: true,
    },
  });

  const staff = await db.user.upsert({
    where: { username: 'staf_dapur' },
    update: {
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      ...(staffWhatsapp ? { whatsappNumber: staffWhatsapp } : {}),
    },
    create: {
      username: 'staf_dapur',
      passwordHash: staffPasswordHash,
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      whatsappNumber: staffWhatsapp ?? null,
      isActive: true,
    },
  });

  // Akun anggota tim opsional: hanya dibuat bila SEED_TEAM_USERS diisi.
  // Kata sandi akun yang sudah ada tidak pernah ditimpa agar rotasi kata sandi di produksi aman.
  const internalTeamUsers = parseTeamUsers(process.env.SEED_TEAM_USERS);
  const teamPasswordHash =
    internalTeamUsers.length > 0
      ? hashPassword(resolveSeedPassword('SEED_TEAM_PASSWORD', 'akun anggota tim'))
      : '';

  const seededTeamUsernames: string[] = [];
  for (const member of internalTeamUsers) {
    const seededMember = await db.user.upsert({
      where: { username: member.username },
      update: {
        name: member.name,
        role: member.role,
        ...(member.whatsappNumber ? { whatsappNumber: member.whatsappNumber } : {}),
        isActive: true,
      },
      create: {
        username: member.username,
        passwordHash: teamPasswordHash,
        name: member.name,
        role: member.role,
        whatsappNumber: member.whatsappNumber ?? null,
        isActive: true,
      },
    });
    seededTeamUsernames.push(seededMember.username);
  }

  console.log(
    `✓ Seeded users: ${admin.username} (ADMIN), ${staff.username} (STAFF)` +
      (seededTeamUsernames.length > 0
        ? `, team (${seededTeamUsernames.join(', ')})`
        : ', team: dilewati (SEED_TEAM_USERS kosong)'),
  );

  // 2. Seed Standard Ingredients
  const ingredientsData = [
    { name: 'Beras Putih', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Ayam Potong', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Daging Sapi', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Lengkuas Parut', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Minyak Goreng', baseUnit: 'ml', shoppingUnit: 'liter', conversionFactor: 1000 },
    { name: 'Daun Salam', baseUnit: 'lembar', shoppingUnit: 'pack', conversionFactor: 50 },
    { name: 'Tahu Putih', baseUnit: 'butir', shoppingUnit: 'pack', conversionFactor: 10 },
    { name: 'Santan Kelapa', baseUnit: 'ml', shoppingUnit: 'liter', conversionFactor: 1000 },
    { name: 'Bumbu Rendang', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Beras Kuning', baseUnit: 'gram', shoppingUnit: 'kg', conversionFactor: 1000 },
    { name: 'Telur Ayam', baseUnit: 'butir', shoppingUnit: 'kg', conversionFactor: 16 },
  ];

  const ingredientMap = new Map<string, string>();
  for (const ing of ingredientsData) {
    const item = await db.ingredient.upsert({
      where: { name: ing.name },
      update: {
        baseUnit: ing.baseUnit,
        shoppingUnit: ing.shoppingUnit,
        conversionFactor: ing.conversionFactor,
        isSynthetic: true,
      },
      create: {
        ...ing,
        isSynthetic: true,
      },
    });
    ingredientMap.set(ing.name, item.id);
  }
  console.log(`✓ Seeded ${ingredientMap.size} standard ingredients`);

  // 3. Seed Menus and Recipe Items
  const menuAyamLengkuas = await db.menu.upsert({
    where: { id: 'menu-ayam-lengkuas' },
    update: {
      name: 'Nasi Box Ayam Goreng Lengkuas',
      category: 'Nasi Box',
      price: 25_000,
      description: 'Nasi putih, ayam goreng lengkuas, tahu bacem, lalapan, sambal terasi.',
      isSynthetic: true,
    },
    create: {
      id: 'menu-ayam-lengkuas',
      name: 'Nasi Box Ayam Goreng Lengkuas',
      category: 'Nasi Box',
      price: 25_000,
      description: 'Nasi putih, ayam goreng lengkuas, tahu bacem, lalapan, sambal terasi.',
      isSynthetic: true,
    },
  });

  const menuRendang = await db.menu.upsert({
    where: { id: 'menu-rendang' },
    update: {
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi putih, rendang daging empuk, daun singkong rebus, sambal ijo Padang.',
      isSynthetic: true,
    },
    create: {
      id: 'menu-rendang',
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi putih, rendang daging empuk, daun singkong rebus, sambal ijo Padang.',
      isSynthetic: true,
    },
  });

  const menuNasiKuning = await db.menu.upsert({
    where: { id: 'menu-nasi-kuning' },
    update: {
      name: 'Nasi Kotak Kuning Komplit',
      category: 'Nasi Box',
      price: 28_000,
      description: 'Nasi kuning wangi kelapa, ayam suwir pedas, telur balado, perkedel kentang.',
      isSynthetic: true,
    },
    create: {
      id: 'menu-nasi-kuning',
      name: 'Nasi Kotak Kuning Komplit',
      category: 'Nasi Box',
      price: 28_000,
      description: 'Nasi kuning wangi kelapa, ayam suwir pedas, telur balado, perkedel kentang.',
      isSynthetic: true,
    },
  });

  const menuPrasmanan = await db.menu.upsert({
    where: { id: 'menu-prasmanan-nusantara' },
    update: {
      name: 'Prasmanan Tradisional Nusantara',
      category: 'Prasmanan',
      price: 65_000,
      description:
        'Paket prasmanan lengkap aneka lauk daging, ayam, sayur, sop, dan hidangan penutup.',
      isSynthetic: true,
    },
    create: {
      id: 'menu-prasmanan-nusantara',
      name: 'Prasmanan Tradisional Nusantara',
      category: 'Prasmanan',
      price: 65_000,
      description:
        'Paket prasmanan lengkap aneka lauk daging, ayam, sayur, sop, dan hidangan penutup.',
      isSynthetic: true,
    },
  });

  // Active menu without RecipeItem (essential for testing 'menu without recipe' warning in FS-04 & Project Plan §6)
  const menuKerupuk = await db.menu.upsert({
    where: { id: 'menu-kerupuk-udang' },
    update: {
      name: 'Kerupuk Udang Kaleng',
      category: 'Snack Box',
      price: 5_000,
      description:
        'Pelengkap renyah kerupuk udang premium (menu pelengkap tanpa resep olahan dapur).',
      isActive: true,
      isSynthetic: true,
    },
    create: {
      id: 'menu-kerupuk-udang',
      name: 'Kerupuk Udang Kaleng',
      category: 'Snack Box',
      price: 5_000,
      description:
        'Pelengkap renyah kerupuk udang premium (menu pelengkap tanpa resep olahan dapur).',
      isActive: true,
      isSynthetic: true,
    },
  });

  async function attachRecipeItems(
    menuId: string,
    items: Array<{ ingredient: string; qty: number }>,
  ) {
    for (const r of items) {
      const ingredientId = ingredientMap.get(r.ingredient);
      if (!ingredientId) continue;
      await db.recipeItem.upsert({
        where: {
          menuId_ingredientId: {
            menuId,
            ingredientId,
          },
        },
        update: { quantityPerPortion: r.qty, isSynthetic: true },
        create: {
          menuId,
          ingredientId,
          quantityPerPortion: r.qty,
          isSynthetic: true,
        },
      });
    }
  }

  // Attach recipes to Ayam Lengkuas
  await attachRecipeItems(menuAyamLengkuas.id, [
    { ingredient: 'Beras Putih', qty: 150 },
    { ingredient: 'Ayam Potong', qty: 125 },
    { ingredient: 'Lengkuas Parut', qty: 20 },
    { ingredient: 'Minyak Goreng', qty: 30 },
    { ingredient: 'Daun Salam', qty: 1 },
    { ingredient: 'Tahu Putih', qty: 1 },
  ]);

  // Attach recipes to Rendang
  await attachRecipeItems(menuRendang.id, [
    { ingredient: 'Beras Putih', qty: 150 },
    { ingredient: 'Daging Sapi', qty: 100 },
    { ingredient: 'Santan Kelapa', qty: 50 },
    { ingredient: 'Bumbu Rendang', qty: 25 },
    { ingredient: 'Minyak Goreng', qty: 20 },
  ]);

  // Attach recipes to Nasi Kuning
  await attachRecipeItems(menuNasiKuning.id, [
    { ingredient: 'Beras Kuning', qty: 150 },
    { ingredient: 'Ayam Potong', qty: 100 },
    { ingredient: 'Telur Ayam', qty: 1 },
    { ingredient: 'Minyak Goreng', qty: 25 },
  ]);

  // Attach recipes to Prasmanan
  await attachRecipeItems(menuPrasmanan.id, [
    { ingredient: 'Beras Putih', qty: 180 },
    { ingredient: 'Daging Sapi', qty: 80 },
    { ingredient: 'Ayam Potong', qty: 100 },
    { ingredient: 'Santan Kelapa', qty: 40 },
    { ingredient: 'Minyak Goreng', qty: 35 },
  ]);

  console.log(`✓ Seeded standard menus (${menuKerupuk.name} without recipe) & recipe items`);

  // 4. Seed Anonymized Customers (Kota Yogyakarta / DIY service area aliases aligned with DS-01, zero real PII)
  const customerRina = await db.customer.upsert({
    where: { id: 'cust-rina' },
    update: {
      name: 'Bu Rina (Kantor Swasta Gondokusuman)',
      phone: '+628111222333',
      address: 'Jl. Jenderal Sudirman No. 120, Gondokusuman, Kota Yogyakarta',
      notes: 'Pelanggan korporasi rutin area perkantoran Gondokusuman.',
      isSynthetic: true,
    },
    create: {
      id: 'cust-rina',
      name: 'Bu Rina (Kantor Swasta Gondokusuman)',
      phone: '+628111222333',
      address: 'Jl. Jenderal Sudirman No. 120, Gondokusuman, Kota Yogyakarta',
      notes: 'Pelanggan korporasi rutin area perkantoran Gondokusuman.',
      isSynthetic: true,
    },
  });

  const customerBambang = await db.customer.upsert({
    where: { id: 'cust-bambang' },
    update: {
      name: 'Pak Bambang (Komunitas Umbulharjo Yogyakarta)',
      phone: '+62811444555',
      address: 'Jl. Kusumanegara No. 85, Umbulharjo, Kota Yogyakarta',
      notes: 'Pemesanan acara gathering komunitas Umbulharjo.',
      isSynthetic: true,
    },
    create: {
      id: 'cust-bambang',
      name: 'Pak Bambang (Komunitas Umbulharjo Yogyakarta)',
      phone: '+62811444555',
      address: 'Jl. Kusumanegara No. 85, Umbulharjo, Kota Yogyakarta',
      notes: 'Pemesanan acara gathering komunitas Umbulharjo.',
      isSynthetic: true,
    },
  });

  const customerSiti = await db.customer.upsert({
    where: { id: 'cust-siti' },
    update: {
      name: 'Ibu Siti (Warga Kotagede)',
      phone: '+62811777888',
      address: 'Jl. Kemasan No. 12, Kotagede, Kota Yogyakarta',
      notes: 'Pemesanan syukuran keluarga warga Kotagede.',
      isSynthetic: true,
    },
    create: {
      id: 'cust-siti',
      name: 'Ibu Siti (Warga Kotagede)',
      phone: '+62811777888',
      address: 'Jl. Kemasan No. 12, Kotagede, Kota Yogyakarta',
      notes: 'Pemesanan syukuran keluarga warga Kotagede.',
      isSynthetic: true,
    },
  });

  // 5. Seed Synthetic Orders with Invoices & Payments (All marked isSynthetic = true)
  const order1Total = 25_000 * 100; // 2.500.000
  const order1Dp = Math.ceil(order1Total * 0.6); // 1.500.000
  const order1DpPaidAt = new Date('2026-11-18T10:00:00Z');

  const order1 = await db.order.upsert({
    where: { orderNumber: 'ORD-20261125-001' },
    update: {
      status: 'IN_PREPARATION',
      customerName: customerRina.name,
      customerPhone: customerRina.phone,
      deliveryAddress: customerRina.address ?? 'Kota Yogyakarta',
      totalAmount: order1Total,
      isSynthetic: true,
      items: {
        updateMany: {
          where: {},
          data: { isSynthetic: true },
        },
      },
      invoice: {
        update: {
          totalAmount: order1Total,
          minDpPercentage: 0.6,
          minDpAmount: order1Dp,
          paidAmount: order1Dp,
          paymentStatus: 'PARTIALLY_PAID',
          dpPaidAt: order1DpPaidAt,
          paidOffAt: null,
          isSynthetic: true,
          payments: {
            updateMany: {
              where: {},
              data: { isSynthetic: true },
            },
          },
        },
      },
    },
    create: {
      id: 'order-sample-01',
      orderNumber: 'ORD-20261125-001',
      customerId: customerRina.id,
      customerName: customerRina.name,
      customerPhone: customerRina.phone,
      eventDate: new Date('2026-11-25T09:30:00Z'),
      eventTime: '09:30',
      deliveryAddress: customerRina.address ?? 'Kota Yogyakarta',
      notes: 'Sambal dipisah per box. Minta sendok plastik higienis.',
      status: 'IN_PREPARATION',
      totalAmount: order1Total,
      isSynthetic: true,
      items: {
        create: [
          {
            menuId: menuAyamLengkuas.id,
            menuName: menuAyamLengkuas.name,
            unitPrice: menuAyamLengkuas.price,
            portion: 100,
            subtotal: order1Total,
            isSynthetic: true,
          },
        ],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-20261125-001',
          totalAmount: order1Total,
          minDpPercentage: 0.6,
          minDpAmount: order1Dp,
          paidAmount: order1Dp,
          paymentStatus: 'PARTIALLY_PAID',
          dpPaidAt: order1DpPaidAt,
          paidOffAt: null,
          isSynthetic: true,
          payments: {
            create: [
              {
                paymentType: 'DOWN_PAYMENT',
                amount: order1Dp,
                method: 'TRANSFER_BCA',
                paidAt: order1DpPaidAt,
                notes: 'Uang muka 60% terverifikasi',
                isSynthetic: true,
              },
            ],
          },
        },
      },
    },
  });

  const order2Total = 35_000 * 50; // 1.750.000
  const order2Dp = Math.ceil(order2Total * 0.6); // 1.050.000
  const order2Pelunasan = order2Total - order2Dp; // 700.000
  const order2DpPaidAt = new Date('2026-11-17T09:00:00Z');
  const order2PaidOffAt = new Date('2026-11-23T14:00:00Z');

  const order2 = await db.order.upsert({
    where: { orderNumber: 'ORD-20261125-002' },
    update: {
      status: 'READY',
      customerName: customerBambang.name,
      customerPhone: customerBambang.phone,
      deliveryAddress: customerBambang.address ?? 'Kota Yogyakarta',
      totalAmount: order2Total,
      isSynthetic: true,
      items: {
        updateMany: {
          where: {},
          data: { isSynthetic: true },
        },
      },
      invoice: {
        update: {
          totalAmount: order2Total,
          minDpPercentage: 0.6,
          minDpAmount: order2Dp,
          paidAmount: order2Total,
          paymentStatus: 'PAID',
          dpPaidAt: order2DpPaidAt,
          paidOffAt: order2PaidOffAt,
          isSynthetic: true,
          payments: {
            updateMany: {
              where: {},
              data: { isSynthetic: true },
            },
          },
        },
      },
    },
    create: {
      id: 'order-sample-02',
      orderNumber: 'ORD-20261125-002',
      customerId: customerBambang.id,
      customerName: customerBambang.name,
      customerPhone: customerBambang.phone,
      eventDate: new Date('2026-11-25T11:30:00Z'),
      eventTime: '11:30',
      deliveryAddress: customerBambang.address ?? 'Kota Yogyakarta',
      notes: 'Pengantaran tepat waktu di lobby utama gedung Umbulharjo.',
      status: 'READY',
      totalAmount: order2Total,
      isSynthetic: true,
      items: {
        create: [
          {
            menuId: menuRendang.id,
            menuName: menuRendang.name,
            unitPrice: menuRendang.price,
            portion: 50,
            subtotal: order2Total,
            isSynthetic: true,
          },
        ],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-20261125-002',
          totalAmount: order2Total,
          minDpPercentage: 0.6,
          minDpAmount: order2Dp,
          paidAmount: order2Total,
          paymentStatus: 'PAID',
          dpPaidAt: order2DpPaidAt,
          paidOffAt: order2PaidOffAt,
          isSynthetic: true,
          payments: {
            create: [
              {
                paymentType: 'DOWN_PAYMENT',
                amount: order2Dp,
                method: 'TRANSFER_BCA',
                paidAt: order2DpPaidAt,
                notes: 'DP 60% diawal',
                isSynthetic: true,
              },
              {
                paymentType: 'FINAL_PAYMENT',
                amount: order2Pelunasan,
                method: 'TRANSFER_BCA',
                paidAt: order2PaidOffAt,
                notes: 'Pelunasan 40% sebelum pengiriman',
                isSynthetic: true,
              },
            ],
          },
        },
      },
    },
  });

  // Order 3: DRAFT order with UNPAID invoice (readies DP recording test flow for FS-06)
  const order3Total = 28_000 * 30; // 840.000
  const order3MinDp = Math.ceil(order3Total * 0.6); // 504.000

  const order3 = await db.order.upsert({
    where: { orderNumber: 'ORD-20261125-003' },
    update: {
      status: 'DRAFT',
      customerName: customerSiti.name,
      customerPhone: customerSiti.phone,
      deliveryAddress: customerSiti.address ?? 'Kota Yogyakarta',
      totalAmount: order3Total,
      isSynthetic: true,
      items: {
        updateMany: {
          where: {},
          data: { isSynthetic: true },
        },
      },
      invoice: {
        update: {
          totalAmount: order3Total,
          minDpPercentage: 0.6,
          minDpAmount: order3MinDp,
          paidAmount: 0,
          paymentStatus: 'UNPAID',
          dpPaidAt: null,
          paidOffAt: null,
          isSynthetic: true,
        },
      },
    },
    create: {
      id: 'order-sample-03',
      orderNumber: 'ORD-20261125-003',
      customerId: customerSiti.id,
      customerName: customerSiti.name,
      customerPhone: customerSiti.phone,
      eventDate: new Date('2026-11-28T10:00:00Z'),
      eventTime: '10:00',
      deliveryAddress: customerSiti.address ?? 'Kota Yogyakarta',
      notes: 'Pesanan baru menunggu verifikasi uang muka (DP 60%).',
      status: 'DRAFT',
      totalAmount: order3Total,
      isSynthetic: true,
      items: {
        create: [
          {
            menuId: menuNasiKuning.id,
            menuName: menuNasiKuning.name,
            unitPrice: menuNasiKuning.price,
            portion: 30,
            subtotal: order3Total,
            isSynthetic: true,
          },
        ],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-20261125-003',
          totalAmount: order3Total,
          minDpPercentage: 0.6,
          minDpAmount: order3MinDp,
          paidAmount: 0,
          paymentStatus: 'UNPAID',
          dpPaidAt: null,
          paidOffAt: null,
          isSynthetic: true,
        },
      },
    },
  });

  console.log(
    `✓ Seeded synthetic orders: ${order1.orderNumber}, ${order2.orderNumber}, ${order3.orderNumber} (DRAFT/UNPAID)`,
  );

  // 6. Seed Idempotent Notification Logs
  await db.notificationLog.upsert({
    where: { idempotencyKey: 'notif_h1_ORD-20261125-001' },
    update: { status: 'SENT' },
    create: {
      idempotencyKey: 'notif_h1_ORD-20261125-001',
      type: 'H_MINUS_1',
      channel: 'WHATSAPP',
      recipient: admin.whatsappNumber ?? '+6281234567890',
      title: 'Pengingat Jadwal Produksi H-1',
      message: 'Pesanan ORD-20261125-001 untuk Bu Rina dijadwalkan besok pukul 09:30 WIB.',
      status: 'SENT',
      sentAt: new Date(),
    },
  });

  await db.notificationLog.upsert({
    where: { idempotencyKey: 'notif_weekly_finance_2026w48' },
    update: { status: 'SENT' },
    create: {
      idempotencyKey: 'notif_weekly_finance_2026w48',
      type: 'WEEKLY_FINANCE_SUMMARY',
      channel: 'IN_APP',
      recipient: admin.username,
      title: 'Ringkasan Keuangan Mingguan',
      message:
        'Laporan omzet mingguan katering telah tersedia untuk ditinjau oleh Admin di dasbor analitik.',
      status: 'SENT',
      sentAt: new Date(),
    },
  });

  // 7. Seed Synthetic Feedback with Deterministic ID
  await db.feedback.upsert({
    where: { id: 'fb-ord-001' },
    update: {
      customerName: customerRina.name,
      rating: 5,
      comment: 'Rasa ayam goreng lengkuas sangat gurih dan porsi nasi box pas untuk rapat kantor.',
      sentiment: 'positive',
      isSynthetic: true,
    },
    create: {
      id: 'fb-ord-001',
      orderId: order1.id,
      customerName: customerRina.name,
      rating: 5,
      comment: 'Rasa ayam goreng lengkuas sangat gurih dan porsi nasi box pas untuk rapat kantor.',
      sentiment: 'positive',
      isSynthetic: true,
    },
  });

  // 8. Seed DS Synthetic CSV Dataset (Master -> Transactional, idempotent via upsert)
  const csvSummary = await seedCsvDataset(db);
  console.log(
    `✓ Seeded DS CSV dataset: ${csvSummary.customers} customers, ${csvSummary.ingredients} ingredients, ${csvSummary.menus} menus, ${csvSummary.recipeItems} recipe items, ${csvSummary.orders} orders, ${csvSummary.orderItems} order items, ${csvSummary.invoices} invoices, ${csvSummary.payments} payments, ${csvSummary.feedbacks} feedbacks`,
  );

  console.log('✓ Seeding complete: All entities populated cleanly with isSynthetic = true');
}

// Auto-run if executed directly
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  seed()
    .catch((err) => {
      console.error('Seeding error:', err);
      process.exit(1);
    })
    .finally(async () => {
      const db = getDb();
      await db.$disconnect();
    });
}
