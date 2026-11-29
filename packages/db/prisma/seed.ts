import { getDb, hashPassword } from '../src/index.js';

export async function seed() {
  const db = getDb();
  console.log('Seeding Smart Catering database via Prisma...');

  // 1. Seed Users (ADMIN and STAFF)
  const adminPasswordHash = hashPassword('Admin#2026!');
  const staffPasswordHash = hashPassword('Staff#2026!');

  const admin = await db.user.upsert({
    where: { username: 'admin_catering' },
    update: {
      name: 'Pengelola Katering (Owner)',
      role: 'ADMIN',
      whatsappNumber: '+6281234567890',
    },
    create: {
      username: 'admin_catering',
      passwordHash: adminPasswordHash,
      name: 'Pengelola Katering (Owner)',
      role: 'ADMIN',
      whatsappNumber: '+6281234567890',
      isActive: true,
    },
  });

  const staff = await db.user.upsert({
    where: { username: 'staf_dapur' },
    update: {
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      whatsappNumber: '+6281298765432',
    },
    create: {
      username: 'staf_dapur',
      passwordHash: staffPasswordHash,
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      whatsappNumber: '+6281298765432',
      isActive: true,
    },
  });

  console.log(`✓ Seeded users: ${admin.username} (ADMIN), ${staff.username} (STAFF)`);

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
      },
      create: ing,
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
    },
    create: {
      id: 'menu-ayam-lengkuas',
      name: 'Nasi Box Ayam Goreng Lengkuas',
      category: 'Nasi Box',
      price: 25_000,
      description: 'Nasi putih, ayam goreng lengkuas, tahu bacem, lalapan, sambal terasi.',
    },
  });

  const menuRendang = await db.menu.upsert({
    where: { id: 'menu-rendang' },
    update: {
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi putih, rendang daging empuk, daun singkong rebus, sambal ijo Padang.',
    },
    create: {
      id: 'menu-rendang',
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi putih, rendang daging empuk, daun singkong rebus, sambal ijo Padang.',
    },
  });

  const menuNasiKuning = await db.menu.upsert({
    where: { id: 'menu-nasi-kuning' },
    update: {
      name: 'Nasi Kotak Kuning Komplit',
      category: 'Nasi Box',
      price: 28_000,
      description: 'Nasi kuning wangi kelapa, ayam suwir pedas, telur balado, perkedel kentang.',
    },
    create: {
      id: 'menu-nasi-kuning',
      name: 'Nasi Kotak Kuning Komplit',
      category: 'Nasi Box',
      price: 28_000,
      description: 'Nasi kuning wangi kelapa, ayam suwir pedas, telur balado, perkedel kentang.',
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
    },
    create: {
      id: 'menu-prasmanan-nusantara',
      name: 'Prasmanan Tradisional Nusantara',
      category: 'Prasmanan',
      price: 65_000,
      description:
        'Paket prasmanan lengkap aneka lauk daging, ayam, sayur, sop, dan hidangan penutup.',
    },
  });

  // Attach recipes to Ayam Lengkuas
  const recipeAyamLengkuas = [
    { ingredient: 'Beras Putih', qty: 150 },
    { ingredient: 'Ayam Potong', qty: 125 },
    { ingredient: 'Lengkuas Parut', qty: 20 },
    { ingredient: 'Minyak Goreng', qty: 30 },
    { ingredient: 'Daun Salam', qty: 1 },
    { ingredient: 'Tahu Putih', qty: 1 },
  ];

  for (const r of recipeAyamLengkuas) {
    const ingredientId = ingredientMap.get(r.ingredient);
    if (!ingredientId) continue;
    await db.recipeItem.upsert({
      where: {
        menuId_ingredientId: {
          menuId: menuAyamLengkuas.id,
          ingredientId,
        },
      },
      update: { quantityPerPortion: r.qty },
      create: {
        menuId: menuAyamLengkuas.id,
        ingredientId,
        quantityPerPortion: r.qty,
      },
    });
  }

  // Attach recipes to Rendang
  const recipeRendang = [
    { ingredient: 'Beras Putih', qty: 150 },
    { ingredient: 'Daging Sapi', qty: 100 },
    { ingredient: 'Santan Kelapa', qty: 50 },
    { ingredient: 'Bumbu Rendang', qty: 25 },
    { ingredient: 'Minyak Goreng', qty: 20 },
  ];

  for (const r of recipeRendang) {
    const ingredientId = ingredientMap.get(r.ingredient);
    if (!ingredientId) continue;
    await db.recipeItem.upsert({
      where: {
        menuId_ingredientId: {
          menuId: menuRendang.id,
          ingredientId,
        },
      },
      update: { quantityPerPortion: r.qty },
      create: {
        menuId: menuRendang.id,
        ingredientId,
        quantityPerPortion: r.qty,
      },
    });
  }

  // Attach recipes to Nasi Kuning
  const recipeNasiKuning = [
    { ingredient: 'Beras Kuning', qty: 150 },
    { ingredient: 'Ayam Potong', qty: 100 },
    { ingredient: 'Telur Ayam', qty: 1 },
    { ingredient: 'Minyak Goreng', qty: 25 },
  ];

  for (const r of recipeNasiKuning) {
    const ingredientId = ingredientMap.get(r.ingredient);
    if (!ingredientId) continue;
    await db.recipeItem.upsert({
      where: {
        menuId_ingredientId: {
          menuId: menuNasiKuning.id,
          ingredientId,
        },
      },
      update: { quantityPerPortion: r.qty },
      create: {
        menuId: menuNasiKuning.id,
        ingredientId,
        quantityPerPortion: r.qty,
      },
    });
  }

  // Attach recipes to Prasmanan
  const recipePrasmanan = [
    { ingredient: 'Beras Putih', qty: 180 },
    { ingredient: 'Daging Sapi', qty: 80 },
    { ingredient: 'Ayam Potong', qty: 100 },
    { ingredient: 'Santan Kelapa', qty: 40 },
    { ingredient: 'Minyak Goreng', qty: 35 },
  ];

  for (const r of recipePrasmanan) {
    const ingredientId = ingredientMap.get(r.ingredient);
    if (!ingredientId) continue;
    await db.recipeItem.upsert({
      where: {
        menuId_ingredientId: {
          menuId: menuPrasmanan.id,
          ingredientId,
        },
      },
      update: { quantityPerPortion: r.qty },
      create: {
        menuId: menuPrasmanan.id,
        ingredientId,
        quantityPerPortion: r.qty,
      },
    });
  }

  console.log('✓ Seeded standard menus & recipe items');

  // 4. Seed Anonymized Customers
  const customerMandiri = await db.customer.upsert({
    where: { id: 'cust-mandiri' },
    update: { name: 'Bu Rina (Bank Mandiri)' },
    create: {
      id: 'cust-mandiri',
      name: 'Bu Rina (Bank Mandiri)',
      phone: '+628111222333',
      address: 'Jl. Pemuda No. 45, Semarang Tengah',
      notes: 'Pelanggan korporasi rutin.',
    },
  });

  const customerDisdik = await db.customer.upsert({
    where: { id: 'cust-disdik' },
    update: { name: 'Pak Bambang (Dinas Pendidikan)' },
    create: {
      id: 'cust-disdik',
      name: 'Pak Bambang (Dinas Pendidikan)',
      phone: '+62811444555',
      address: 'Jl. Pahlawan No. 1, Semarang Selatan',
      notes: 'Pemesanan acara dinas.',
    },
  });

  // 5. Seed Synthetic Orders with Invoices & Payments (All marked isSynthetic = true)
  const order1Total = 25_000 * 100; // 2.500.000
  const order1Dp = Math.ceil(order1Total * 0.6); // 1.500.000

  const order1 = await db.order.upsert({
    where: { orderNumber: 'ORD-20261125-001' },
    update: {
      status: 'IN_PREPARATION',
      totalAmount: order1Total,
      isSynthetic: true,
    },
    create: {
      id: 'order-sample-01',
      orderNumber: 'ORD-20261125-001',
      customerId: customerMandiri.id,
      customerName: customerMandiri.name,
      eventDate: new Date('2026-11-25T09:30:00Z'),
      eventTime: '09:30',
      deliveryAddress: customerMandiri.address ?? 'Semarang',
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
          payments: {
            create: [
              {
                paymentType: 'DOWN_PAYMENT',
                amount: order1Dp,
                method: 'TRANSFER_BCA',
                notes: 'Uang muka 60% terverifikasi',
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

  const order2 = await db.order.upsert({
    where: { orderNumber: 'ORD-20261125-002' },
    update: {
      status: 'READY',
      totalAmount: order2Total,
      isSynthetic: true,
    },
    create: {
      id: 'order-sample-02',
      orderNumber: 'ORD-20261125-002',
      customerId: customerDisdik.id,
      customerName: customerDisdik.name,
      eventDate: new Date('2026-11-25T11:30:00Z'),
      eventTime: '11:30',
      deliveryAddress: customerDisdik.address ?? 'Semarang',
      notes: 'Pengantaran tepat waktu di lobby utama lantai 1.',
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
          payments: {
            create: [
              {
                paymentType: 'DOWN_PAYMENT',
                amount: order2Dp,
                method: 'TRANSFER_BCA',
                notes: 'DP 60% diawal',
              },
              {
                paymentType: 'FINAL_PAYMENT',
                amount: order2Pelunasan,
                method: 'TRANSFER_BCA',
                notes: 'Pelunasan 40% sebelum pengiriman',
              },
            ],
          },
        },
      },
    },
  });

  console.log(`✓ Seeded synthetic orders: ${order1.orderNumber}, ${order2.orderNumber}`);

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

  // 7. Seed Synthetic Feedback for Sentiment Model Training/Validation
  const feedbackSample = await db.feedback.findFirst({
    where: { customerName: 'Bu Rina (Bank Mandiri)' },
  });

  if (!feedbackSample) {
    await db.feedback.create({
      data: {
        orderId: order1.id,
        customerName: 'Bu Rina (Bank Mandiri)',
        rating: 5,
        comment:
          'Rasa ayam goreng lengkuas sangat gurih dan porsi nasi box pas untuk rapat kantor.',
        sentiment: 'positive',
        isSynthetic: true,
      },
    });
  }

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
