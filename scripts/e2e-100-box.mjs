// FS-09 internal E2E: the 100 nasi box scenario through the REST API, timed per step.
//
// Measures server response time only, not operator time. Operator time (typing,
// reading, clicking) must be measured with a stopwatch during the PIC demo; see
// docs/pengukuran-waktu-proses.md.
//
// Creates real orders, invoices and payments, so run it only against a local or
// throwaway database. Defaults match the development seed users.
//
//   E2E_API_BASE=http://127.0.0.1:3001/api/v1 npm run e2e:100-box
const API = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001/api/v1';
const RUNS = Number(process.env.E2E_RUNS ?? 5);
const USERNAME = process.env.E2E_ADMIN_USERNAME ?? 'admin_catering';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';
if (!PASSWORD) {
  console.error('E2E_ADMIN_PASSWORD wajib diisi (lihat apps/web/e2e/.env.example).');
  process.exit(1);
}
const MENU_NAME = process.env.E2E_MENU_NAME ?? 'Lengkuas';
const PORTIONS = 100;

async function call(method, path, token, body, { raw = false } = {}) {
  const started = performance.now();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = raw ? await res.arrayBuffer() : await res.text();
  const ms = performance.now() - started;
  let json = null;
  if (!raw && payload) json = JSON.parse(payload);
  return {
    status: res.status,
    json,
    bytes: raw ? payload.byteLength : 0,
    ms,
    headers: res.headers,
  };
}

function expectStatus(step, res, expected) {
  if (res.status !== expected) {
    throw new Error(
      `${step}: expected ${expected}, got ${res.status} ${JSON.stringify(res.json)?.slice(0, 400)}`,
    );
  }
}

const login = await call('POST', '/auth/login', null, {
  username: USERNAME,
  password: PASSWORD,
});
expectStatus('login', login, 200);
const token = login.json.data.token;

const menus = (await call('GET', '/menus?limit=50', token)).json.data;
const menu = menus.find((m) => m.name.includes(MENU_NAME) && m.hasRecipe);
if (!menu) {
  throw new Error(`No active menu with a recipe matches "${MENU_NAME}". Set E2E_MENU_NAME.`);
}

const timings = {};
const record = (step, ms) => (timings[step] ??= []).push(ms);
const checks = [];

for (let run = 1; run <= RUNS; run += 1) {
  const eventDate = new Date(Date.now() + (2 + run) * 86_400_000);
  eventDate.setUTCHours(3, 0, 0, 0); // 10:00 WIB
  const dateOnly = eventDate.toISOString().slice(0, 10);

  // 1. Input pesanan 100 nasi box
  const order = await call('POST', '/orders', token, {
    customerName: `Uji E2E Internal ${run}`,
    customerPhone: '081200000000',
    eventDate: eventDate.toISOString(),
    deliveryAddress: 'Alamat uji internal (data sintetis)',
    notes: 'Skenario uji internal 100 nasi box',
    items: [{ menuId: menu.id, portion: PORTIONS }],
  });
  expectStatus('create order', order, 201);
  record('1. Input pesanan 100 box', order.ms);
  const orderId = order.json.data.id;

  // 2. Hitung bahan
  const calc = await call('POST', '/menus/calculate-ingredients', token, {
    items: [{ menuId: menu.id, portion: PORTIONS }],
  });
  expectStatus('calculate', calc, 200);
  record('2. Hitung bahan baku', calc.ms);

  // 3. Terbitkan invoice (reuse if the order already created one)
  let invoice = order.json.data.invoice ?? null;
  const inv = await call('POST', '/finance/invoices', token, { orderId });
  if (inv.status === 201 || inv.status === 200) {
    invoice = inv.json.data;
  } else if (inv.status !== 409 || !invoice) {
    expectStatus('create invoice', inv, 201);
  }
  record('3. Terbitkan invoice', inv.ms);
  const invoiceId = invoice.id;
  const detail = (await call('GET', `/finance/invoices/${invoiceId}`, token)).json.data;

  // 4. Unduh PDF invoice
  const pdf = await call('GET', `/finance/invoices/${invoiceId}/pdf`, token, null, { raw: true });
  expectStatus('pdf', pdf, 200);
  record('4. Unduh PDF invoice', pdf.ms);

  // 5. Catat DP 60%
  const dp = await call('POST', '/finance/payments', token, {
    invoiceId,
    paymentType: 'DOWN_PAYMENT',
    amount: detail.minDpAmount,
    method: 'TRANSFER_BCA',
  });
  expectStatus('down payment', dp, 201);
  record('5. Catat DP 60%', dp.ms);
  const afterDp = (await call('GET', `/orders/${orderId}`, token)).json.data;

  // 6. Catat pelunasan
  const remaining = detail.totalAmount - detail.minDpAmount;
  const fin = await call('POST', '/finance/payments', token, {
    invoiceId,
    paymentType: 'FINAL_PAYMENT',
    amount: remaining,
    method: 'TRANSFER_BCA',
  });
  expectStatus('final payment', fin, 201);
  record('6. Catat pelunasan', fin.ms);
  const paidInvoice = (await call('GET', `/finance/invoices/${invoiceId}`, token)).json.data;

  // 7. Dasbor jadwal produksi
  const sched = await call(
    'GET',
    `/orders/schedule?dateFrom=${dateOnly}&dateTo=${dateOnly}&limit=50`,
    token,
  );
  expectStatus('schedule', sched, 200);
  record('7. Muat jadwal produksi', sched.ms);

  // 8. Status dapur sampai terkirim
  let statusMs = 0;
  for (const status of ['IN_PREPARATION', 'READY', 'DELIVERED']) {
    const s = await call('PATCH', `/orders/${orderId}/status`, token, { status });
    expectStatus(`status ${status}`, s, 200);
    statusMs += s.ms;
  }
  record('8. Ubah status sampai Terkirim (3x)', statusMs);

  if (run === 1) {
    const beras = calc.json.data.ingredients.find((i) => i.name === 'Beras Putih');
    checks.push([
      'Total tagihan = 100 x harga menu',
      detail.totalAmount === PORTIONS * menu.price,
      `${detail.totalAmount} = ${PORTIONS} x ${menu.price}`,
    ]);
    checks.push([
      'DP minimal = 60% total',
      detail.minDpAmount === Math.round(detail.totalAmount * 0.6),
      `${detail.minDpAmount}`,
    ]);
    checks.push([
      'Pesanan otomatis Dikonfirmasi setelah DP',
      afterDp.status === 'CONFIRMED',
      afterDp.status,
    ]);
    checks.push([
      'Invoice LUNAS setelah pelunasan',
      paidInvoice.paymentStatus === 'PAID',
      paidInvoice.paymentStatus,
    ]);
    checks.push([
      'PDF invoice valid',
      pdf.headers.get('content-type')?.includes('pdf') && pdf.bytes > 1000,
      `${pdf.bytes} bytes`,
    ]);
    checks.push([
      'Pesanan muncul di jadwal produksi',
      sched.json.data.some((o) => o.id === orderId),
      dateOnly,
    ]);
    checks.push([
      'Hitung bahan mengembalikan daftar bahan',
      calc.json.data.ingredients.length > 0,
      beras
        ? `Beras Putih ${beras.displayAmount} ${beras.displayUnit}`
        : `${calc.json.data.ingredients.length} bahan`,
    ]);
  }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
console.log(`Menu: ${menu.name} (Rp${menu.price}/porsi), ${RUNS} runs x ${PORTIONS} porsi\n`);
console.log('| Langkah | Median (ms) | Maks (ms) |');
console.log('|---|---:|---:|');
let totalMedian = 0;
for (const [step, xs] of Object.entries(timings)) {
  totalMedian += median(xs);
  console.log(`| ${step} | ${median(xs).toFixed(0)} | ${Math.max(...xs).toFixed(0)} |`);
}
console.log(`| **Total alur** | **${totalMedian.toFixed(0)}** | |`);
console.log('\nPemeriksaan kebenaran (run 1):');
for (const [name, ok, info] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${info})`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
