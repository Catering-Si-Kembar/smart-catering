import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@smart-catering/db';
import { PrismaWahaChatStore, PrismaWahaUserDirectory } from './prisma-adapters.js';

const mockDb = {
  user: {
    findFirst: vi.fn(),
    count: vi.fn(),
  },
  customer: {
    findFirst: vi.fn(),
  },
  order: {
    findFirst: vi.fn(),
  },
  chatSession: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  chatLog: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
  },
  $transaction: vi.fn(),
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => mockDb,
  };
});

describe('WAHA Prisma DB-backed adapters (AI-14)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('PrismaWahaUserDirectory queries live User (isActive=true) and Customer.phone without caching', async () => {
    const dir = new PrismaWahaUserDirectory();

    mockDb.user.findFirst.mockResolvedValueOnce({
      id: 'usr_admin_1',
      role: 'ADMIN',
      name: 'Bu Owner',
      whatsappNumber: '+6281234567890',
    });
    const activeUser = await dir.findByWhatsappNumber('6281234567890');
    expect(activeUser).toEqual({
      userId: 'usr_admin_1',
      role: 'ADMIN',
      name: 'Bu Owner',
      whatsappNumber: '6281234567890',
    });
    expect(mockDb.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          whatsappNumber: {
            in: expect.arrayContaining(['6281234567890', '081234567890', '+6281234567890']),
          },
        }),
      }),
    );

    // E13: Second call after deactivation hits DB again (no cache) and returns null immediately
    mockDb.user.findFirst.mockResolvedValueOnce(null);
    const revokedUser = await dir.findByWhatsappNumber('6281234567890');
    expect(revokedUser).toBeNull();
    expect(mockDb.user.findFirst).toHaveBeenCalledTimes(2);

    mockDb.customer.findFirst.mockResolvedValueOnce({
      id: 'cust_01',
      name: 'Pak Budi',
      phone: '081234567890',
    });
    const externalCustomer = await dir.findExternalCustomerByPhone('6281234567890');
    expect(externalCustomer).toEqual({
      customerId: 'cust_01',
      name: 'Pak Budi',
      phone: '6281234567890',
    });

    // PR #135 Point 4: Falls back to Order.customerPhone when Customer row is absent,
    // binding customerId only if Customer.phone matches.
    mockDb.customer.findFirst.mockResolvedValueOnce(null);
    mockDb.order.findFirst.mockResolvedValueOnce({
      customerId: 'cust_corp_hq',
      customerName: 'Panitia Acara PT Besar',
      customer: { phone: '6281111111111' },
    });
    const orderContact = await dir.findExternalCustomerByPhone('6281500001234');
    expect(orderContact).toEqual({
      customerId: null,
      name: 'Panitia Acara PT Besar',
      phone: '6281500001234',
    });

    mockDb.user.count.mockResolvedValueOnce(3);
    expect(await dir.countWhitelistedUsers()).toBe(3);
  });

  it('PrismaWahaChatStore supports persistent dedup, audience-isolated sessions, E13 workflow clear, and P2002 race tolerance', async () => {
    const store = new PrismaWahaChatStore();

    mockDb.chatLog.findUnique.mockResolvedValueOnce({ id: 'log_existing' });
    expect(await store.hasProcessedInboundMessage('wamid.123')).toBe(true);

    mockDb.chatLog.findUnique.mockResolvedValueOnce(null);
    expect(await store.hasProcessedInboundMessage('wamid.999')).toBe(false);

    mockDb.chatSession.findFirst.mockResolvedValueOnce(null);
    mockDb.chatSession.create.mockResolvedValueOnce({
      id: 'ses_wa_ext_1',
      audience: 'EXTERNAL',
      whatsappNumber: '6281300000099',
      workflowStateJson: null,
    });
    const created = await store.getOrCreateSession({
      audience: 'EXTERNAL',
      whatsappNumber: '6281300000099',
      customerId: 'cust_1',
      customerPhone: '6281300000099',
      title: 'Tanya harga nasi box',
    });
    expect(created.id).toBe('ses_wa_ext_1');
    expect(created.audience).toBe('EXTERNAL');

    mockDb.chatSession.updateMany.mockResolvedValueOnce({ count: 1 });
    await store.clearInternalWorkflowStatesForPhone('6281234567890');
    expect(mockDb.chatSession.updateMany).toHaveBeenCalledWith({
      where: {
        audience: 'INTERNAL',
        channel: 'WHATSAPP',
        whatsappNumber: {
          in: expect.arrayContaining(['6281234567890', '081234567890', '+6281234567890']),
        },
      },
      data: { workflowStateJson: Prisma.DbNull },
    });

    // P2002 unique constraint race on inboundMessageId is swallowed cleanly
    mockDb.$transaction.mockRejectedValueOnce({ code: 'P2002' });
    await expect(
      store.recordExchange({
        channel: 'WHATSAPP',
        audience: 'EXTERNAL',
        conversationId: 'ses_wa_ext_1',
        userId: null,
        userRole: 'CUSTOMER',
        inboundMessageId: 'wamid.race',
        userMessage: 'Halo',
        assistantReply: 'Halo juga',
        isRelevant: true,
        toolsCalled: [],
        isFallback: false,
        deliveryStatus: 'SENT',
        requestId: 'req-1',
        createdAt: '2026-12-15T12:00:00.000Z',
      }),
    ).resolves.toBeUndefined();
  });

  it('PR #135 Blockers 1 & 2: clamps oversized history to <= 2000 chars and isolates INTERNAL sessions by userId and role', async () => {
    const store = new PrismaWahaChatStore();

    // Blocker 1: Long message (>2000) and long reply (>2000) are clamped to <= 2000 chars
    mockDb.chatLog.findMany.mockResolvedValueOnce([
      {
        message: 'P'.repeat(2800),
        reply: 'R'.repeat(3200),
      },
    ]);
    const history = await store.getRecentHistory('ses_long', 6);
    expect(history).toHaveLength(2);
    expect(history[0]?.content.length).toBeLessThanOrEqual(2000);
    expect(history[1]?.content.length).toBeLessThanOrEqual(2000);
    expect(history[0]?.content.endsWith('…')).toBe(true);
    expect(history[1]?.content.endsWith('…')).toBe(true);

    // Blocker 2: INTERNAL session query includes userId and role prefix, and clears stale workflows
    mockDb.chatSession.updateMany.mockResolvedValueOnce({ count: 1 });
    mockDb.chatSession.findFirst.mockResolvedValueOnce(null);
    mockDb.chatSession.create.mockResolvedValueOnce({
      id: 'ses_staff_clean',
      audience: 'INTERNAL',
      whatsappNumber: '6281200000001',
      userId: 'usr_staff_02',
      workflowStateJson: null,
    });

    const staffSession = await store.getOrCreateSession({
      audience: 'INTERNAL',
      whatsappNumber: '6281200000001',
      userId: 'usr_staff_02',
      userRole: 'STAFF',
      title: 'Cek jadwal dapur',
    });
    expect(staffSession.id).toBe('ses_staff_clean');
    expect(mockDb.chatSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          audience: 'INTERNAL',
          channel: 'WHATSAPP',
          userId: 'usr_staff_02',
          title: { startsWith: '[STAFF]' },
        }),
      }),
    );
    expect(mockDb.chatSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({
              userId: 'usr_staff_02',
              OR: [{ title: null }, { NOT: { title: { startsWith: '[STAFF]' } } }],
            }),
          ]),
        }),
        data: { workflowStateJson: Prisma.DbNull },
      }),
    );
  });
});
