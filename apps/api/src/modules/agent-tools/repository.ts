import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AgentToolsRepository,
  InvoiceToolRecord,
  MenuCatalogToolRecord,
  MenuRecipeToolRecord,
  OrderToolRecord,
  QueryIngredientsFilter,
  QueryInvoicesFilter,
  QueryMenuCatalogFilter,
  QueryOrdersFilter,
  QueryScheduleFilter,
} from './types.js';

const GENERIC_MENU_QUERY_TOKENS = new Set([
  'paket',
  'menu',
  'nasi',
  'box',
  'boks',
  'kotak',
  'porsi',
  'rp',
]);

const PRICE_HINT_PATTERN =
  /(?:^|\s)(?:rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{1,3}\s*(?:rb|ribu|k)|\d{4,6})(?=\s|$|[^0-9a-z])/i;

const PACKAGE_LETTER_PATTERN =
  /(?:^|\s)paket(?:\s+nasi)?(?:\s+(?:boks|box|kotak|snack))?\s+([a-f])(?=\s|$|[^0-9a-z])/i;

export function expandMenuSearchTerms(rawTerm: string): readonly string[] {
  const trimmed = rawTerm.trim();
  if (!trimmed) {
    return Object.freeze([]);
  }
  const matchCase = (source: string, replacement: string): string =>
    source[0] !== undefined && source[0] === source[0].toUpperCase()
      ? `${replacement[0]!.toUpperCase()}${replacement.slice(1)}`
      : replacement;

  const variants = new Set<string>([trimmed]);
  if (/\bbox\b/i.test(trimmed)) {
    variants.add(trimmed.replace(/\bbox\b/gi, (m) => matchCase(m, 'boks')));
  }
  if (/\bboks\b/i.test(trimmed)) {
    variants.add(trimmed.replace(/\bboks\b/gi, (m) => matchCase(m, 'box')));
  }
  if (/\bkotak\b/i.test(trimmed)) {
    variants.add(trimmed.replace(/\bkotak\b/gi, (m) => matchCase(m, 'boks')));
    variants.add(trimmed.replace(/\bkotak\b/gi, (m) => matchCase(m, 'box')));
  }
  if (/\bbuffet\b/i.test(trimmed)) {
    variants.add(trimmed.replace(/\bbuffet\b/gi, (m) => matchCase(m, 'prasmanan')));
  }
  return Object.freeze([...variants]);
}

export function parseMenuPriceHint(
  rawQuery: string,
): Readonly<{ price: number | null; cleanedQuery: string }> {
  const match = PRICE_HINT_PATTERN.exec(rawQuery);
  if (!match || !match[1]) {
    return Object.freeze({ price: null, cleanedQuery: rawQuery.trim() });
  }
  const token = match[1].trim().toLowerCase();
  let price: number | null = null;
  const kMatch = /^(\d{1,3})\s*(?:rb|ribu|k)$/.exec(token);
  if (kMatch && kMatch[1]) {
    price = Number.parseInt(kMatch[1], 10) * 1000;
  } else {
    const digits = token.replace(/[.,]/g, '');
    const parsed = Number.parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed >= 5_000 && parsed <= 10_000_000) {
      price = parsed;
    }
  }
  if (price === null || !Number.isFinite(price) || price < 5_000) {
    return Object.freeze({ price: null, cleanedQuery: rawQuery.trim() });
  }
  const cleanedQuery = rawQuery.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  return Object.freeze({ price, cleanedQuery });
}

export function extractPackageLetter(rawQuery: string): string | null {
  const match = PACKAGE_LETTER_PATTERN.exec(rawQuery);
  return match && match[1] ? match[1].toLowerCase() : null;
}

function matchesPackageLetter(menuName: string, letter: string): boolean {
  const escaped = letter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(?:^|\\s)paket(?:\\s+nasi)?(?:\\s+(?:boks|box|kotak|snack))?\\s+${escaped}(?=\\s|$|[^0-9a-z])`,
    'i',
  );
  return pattern.test(menuName);
}

function extractMenuQueryTokens(rawQuery: string): readonly string[] {
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/[^0-9a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  const specific = cleaned.filter((token) => !GENERIC_MENU_QUERY_TOKENS.has(token));
  return specific.length > 0 ? specific : cleaned;
}

function buildEventDateFilter(startDate?: Date, endDate?: Date): Prisma.DateTimeFilter | undefined {
  if (startDate === undefined && endDate === undefined) {
    return undefined;
  }
  return {
    ...(startDate !== undefined ? { gte: startDate } : {}),
    ...(endDate !== undefined ? { lte: endDate } : {}),
  };
}

function buildOrderOwnershipWhere(
  customerId?: string,
  verifiedPhoneVariants?: readonly string[],
): Prisma.OrderWhereInput | undefined {
  const ownershipClauses: Prisma.OrderWhereInput[] = [];
  if (customerId !== undefined && customerId.length > 0) {
    ownershipClauses.push({ customerId });
  }
  if (verifiedPhoneVariants !== undefined && verifiedPhoneVariants.length > 0) {
    ownershipClauses.push({ customerPhone: { in: [...verifiedPhoneVariants] } });
    ownershipClauses.push({ customer: { phone: { in: [...verifiedPhoneVariants] } } });
  }
  if (ownershipClauses.length === 0) {
    return undefined;
  }
  return { OR: ownershipClauses };
}

export class PrismaAgentToolsRepository implements AgentToolsRepository {
  public async findOrders(filter: QueryOrdersFilter): Promise<readonly OrderToolRecord[]> {
    const db = getDb();
    const andClauses: Prisma.OrderWhereInput[] = [];

    if (filter.q !== undefined && filter.q.trim().length > 0) {
      const term = filter.q.trim();
      andClauses.push({
        OR: [
          { orderNumber: { contains: term, mode: 'insensitive' } },
          { customerName: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const eventDateFilter = buildEventDateFilter(filter.startDate, filter.endDate);
    if (eventDateFilter !== undefined) {
      andClauses.push({ eventDate: eventDateFilter });
    }

    if (filter.status !== undefined) {
      andClauses.push({ status: filter.status });
    }

    const ownershipWhere = buildOrderOwnershipWhere(
      filter.customerId,
      filter.verifiedPhoneVariants,
    );
    if (ownershipWhere !== undefined) {
      andClauses.push(ownershipWhere);
    }

    const where: Prisma.OrderWhereInput = andClauses.length > 0 ? { AND: andClauses } : {};

    const rows = await db.order.findMany({
      where,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        eventDate: true,
        eventTime: true,
        deliveryAddress: true,
        notes: true,
        status: true,
        totalAmount: true,
        isSynthetic: true,
        items: {
          select: {
            menuName: true,
            unitPrice: true,
            portion: true,
            subtotal: true,
            notes: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
      take: filter.limit,
    });

    return rows;
  }

  public async findSchedule(filter: QueryScheduleFilter): Promise<readonly OrderToolRecord[]> {
    const db = getDb();
    const where: Prisma.OrderWhereInput = {};

    const eventDateFilter = buildEventDateFilter(filter.startDate, filter.endDate);
    if (eventDateFilter !== undefined) {
      where.eventDate = eventDateFilter;
    }

    if (filter.status !== undefined) {
      where.status = filter.status;
    } else {
      where.status = { not: 'CANCELLED' };
    }

    const rows = await db.order.findMany({
      where,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        eventDate: true,
        eventTime: true,
        deliveryAddress: true,
        notes: true,
        status: true,
        totalAmount: true,
        isSynthetic: true,
        items: {
          select: {
            menuName: true,
            unitPrice: true,
            portion: true,
            subtotal: true,
            notes: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }],
      take: filter.limit,
    });

    return rows;
  }

  public async findInvoices(filter: QueryInvoicesFilter): Promise<readonly InvoiceToolRecord[]> {
    const db = getDb();
    const andClauses: Prisma.InvoiceWhereInput[] = [];

    if (filter.q !== undefined && filter.q.trim().length > 0) {
      const term = filter.q.trim();
      andClauses.push({
        OR: [
          { invoiceNumber: { contains: term, mode: 'insensitive' } },
          { order: { orderNumber: { contains: term, mode: 'insensitive' } } },
          { order: { customerName: { contains: term, mode: 'insensitive' } } },
        ],
      });
    }

    if (filter.paymentStatus !== undefined) {
      andClauses.push({ paymentStatus: filter.paymentStatus });
    }

    const ownershipWhere = buildOrderOwnershipWhere(
      filter.customerId,
      filter.verifiedPhoneVariants,
    );
    if (ownershipWhere !== undefined) {
      andClauses.push({ order: ownershipWhere });
    }

    const where: Prisma.InvoiceWhereInput = andClauses.length > 0 ? { AND: andClauses } : {};

    const rows = await db.invoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        orderId: true,
        totalAmount: true,
        minDpPercentage: true,
        minDpAmount: true,
        paidAmount: true,
        paymentStatus: true,
        issuedAt: true,
        dueDate: true,
        order: {
          select: {
            orderNumber: true,
            customerName: true,
            eventDate: true,
            status: true,
            isSynthetic: true,
          },
        },
        payments: {
          select: {
            id: true,
            paymentType: true,
            amount: true,
            method: true,
            paidAt: true,
            notes: true,
          },
          orderBy: { paidAt: 'asc' },
        },
      },
      orderBy: { issuedAt: 'desc' },
      take: filter.limit,
    });

    return rows.map((row) =>
      Object.freeze({
        ...row,
        minDpPercentage: Number(row.minDpPercentage),
      }),
    );
  }

  public async findMenusWithRecipesByQuery(
    filter: QueryIngredientsFilter,
  ): Promise<readonly MenuRecipeToolRecord[]> {
    const db = getDb();
    const term = filter.menuQuery.trim();
    const menuSelect = {
      id: true,
      name: true,
      category: true,
      recipeConfirmedByPic: true,
      isSynthetic: true,
      recipeItems: {
        select: {
          quantityPerPortion: true,
          ingredient: {
            select: {
              id: true,
              name: true,
              baseUnit: true,
              shoppingUnit: true,
              conversionFactor: true,
            },
          },
        },
        orderBy: { ingredient: { name: 'asc' as const } },
      },
    };

    let rows = await db.menu.findMany({
      where: {
        isActive: true,
        name: { contains: term, mode: 'insensitive' },
      },
      select: menuSelect,
      orderBy: [{ name: 'asc' }],
      take: filter.limit,
    });

    if (rows.length === 0) {
      const tokens = extractMenuQueryTokens(term);
      if (tokens.length > 0) {
        rows = await db.menu.findMany({
          where: {
            isActive: true,
            AND: tokens.map((token) => ({
              name: { contains: token, mode: 'insensitive' as const },
            })),
          },
          select: menuSelect,
          orderBy: [{ name: 'asc' }],
          take: filter.limit,
        });
      }
    }

    return rows.map((row) =>
      Object.freeze({
        id: row.id,
        name: row.name,
        category: row.category,
        recipeConfirmedByPic: row.recipeConfirmedByPic,
        isSynthetic: row.isSynthetic,
        recipeItems: Object.freeze(
          row.recipeItems.map((item) =>
            Object.freeze({
              quantityPerPortion: Number(item.quantityPerPortion),
              ingredient: Object.freeze({
                id: item.ingredient.id,
                name: item.ingredient.name,
                baseUnit: item.ingredient.baseUnit,
                shoppingUnit: item.ingredient.shoppingUnit,
                conversionFactor: item.ingredient.conversionFactor,
              }),
            }),
          ),
        ),
      }),
    );
  }

  public async findMenuCatalog(
    filter: QueryMenuCatalogFilter,
  ): Promise<readonly MenuCatalogToolRecord[]> {
    const db = getDb();
    const andClauses: Prisma.MenuWhereInput[] = [];
    if (filter.isActive !== undefined) {
      andClauses.push({ isActive: filter.isActive });
    }
    if (filter.category !== undefined && filter.category.trim().length > 0) {
      const categoryVariants = expandMenuSearchTerms(filter.category);
      andClauses.push({
        OR: categoryVariants.map((variant) => ({
          category: { contains: variant, mode: 'insensitive' as const },
        })),
      });
    }

    const menuSelect = {
      id: true,
      name: true,
      category: true,
      price: true,
      description: true,
      isActive: true,
      recipeConfirmedByPic: true,
      isSynthetic: true,
    };

    const term = filter.q?.trim();
    const termVariants = term && term.length > 0 ? expandMenuSearchTerms(term) : [];
    let rows = await db.menu.findMany({
      where:
        termVariants.length > 0
          ? {
              AND: [
                ...andClauses,
                {
                  OR: termVariants.flatMap((variant) => [
                    { name: { contains: variant, mode: 'insensitive' as const } },
                    { description: { contains: variant, mode: 'insensitive' as const } },
                    { category: { contains: variant, mode: 'insensitive' as const } },
                  ]),
                },
              ],
            }
          : andClauses.length > 0
            ? { AND: andClauses }
            : {},
      select: menuSelect,
      orderBy: [{ price: 'asc' }, { category: 'asc' }, { name: 'asc' }],
      take: filter.limit,
    });

    if (rows.length === 0 && term && term.length > 0) {
      const tokens = extractMenuQueryTokens(term);
      if (tokens.length > 0) {
        rows = await db.menu.findMany({
          where: {
            AND: [
              ...andClauses,
              ...tokens.map((token) => ({
                OR: expandMenuSearchTerms(token).map((variant) => ({
                  name: { contains: variant, mode: 'insensitive' as const },
                })),
              })),
            ],
          },
          select: menuSelect,
          orderBy: [{ price: 'asc' }, { name: 'asc' }],
          take: filter.limit,
        });
      }
    }

    return rows.map((row) => Object.freeze({ ...row }));
  }

  public async findActiveMenuByIdOrQuery(
    params: Readonly<{ menuId?: string | undefined; menuQuery?: string | undefined }>,
  ): Promise<MenuCatalogToolRecord | null> {
    const db = getDb();
    const menuSelect = {
      id: true,
      name: true,
      category: true,
      price: true,
      description: true,
      isActive: true,
      recipeConfirmedByPic: true,
      isSynthetic: true,
    };

    if (params.menuId !== undefined && params.menuId.trim().length > 0) {
      const byId = await db.menu.findFirst({
        where: { id: params.menuId.trim(), isActive: true },
        select: menuSelect,
      });
      return byId ? Object.freeze({ ...byId }) : null;
    }

    const term = params.menuQuery?.trim();
    if (!term) {
      return null;
    }

    const { price: priceHint, cleanedQuery } = parseMenuPriceHint(term);
    const packageLetter = extractPackageLetter(cleanedQuery || term);

    // 1. Price-aware disambiguation first (e.g. "paket A 16rb" -> Paket Nasi Boks A Rp. 16.000).
    if (priceHint !== null) {
      const priceMatches = await db.menu.findMany({
        where: { isActive: true, price: priceHint },
        select: menuSelect,
        orderBy: [{ name: 'asc' }],
      });
      if (priceMatches.length > 0) {
        const specificTokens = extractMenuQueryTokens(cleanedQuery).filter(
          (tok) => !GENERIC_MENU_QUERY_TOKENS.has(tok),
        );
        const filtered = priceMatches.filter((row) => {
          const lowerName = row.name.toLowerCase();
          if (packageLetter !== null && !matchesPackageLetter(row.name, packageLetter)) {
            return false;
          }
          return specificTokens.every((tok) =>
            expandMenuSearchTerms(tok).some((variant) => lowerName.includes(variant.toLowerCase())),
          );
        });
        if (filtered.length > 0) {
          return Object.freeze({ ...filtered[0]! });
        }
        if (packageLetter !== null) {
          const letterOnly = priceMatches.find((row) =>
            matchesPackageLetter(row.name, packageLetter),
          );
          if (letterOnly) {
            return Object.freeze({ ...letterOnly });
          }
        }
      }
    }

    // 2. Direct substring match with box/boks expansion.
    const termVariants = expandMenuSearchTerms(cleanedQuery || term);
    const direct = await db.menu.findFirst({
      where: {
        isActive: true,
        OR: termVariants.map((variant) => ({
          name: { contains: variant, mode: 'insensitive' as const },
        })),
      },
      select: menuSelect,
      orderBy: [{ price: 'asc' }, { name: 'asc' }],
    });
    if (direct && (packageLetter === null || matchesPackageLetter(direct.name, packageLetter))) {
      return Object.freeze({ ...direct });
    }

    // 3. Package-letter match (e.g. "paket A" without price hint) combined with specific tokens.
    if (packageLetter !== null) {
      const candidates = await db.menu.findMany({
        where: { isActive: true, name: { contains: 'paket', mode: 'insensitive' } },
        select: menuSelect,
        orderBy: [{ price: 'asc' }, { name: 'asc' }],
      });
      const specificTokens = extractMenuQueryTokens(cleanedQuery).filter(
        (tok) => !GENERIC_MENU_QUERY_TOKENS.has(tok),
      );
      const matched = candidates.find((row) => {
        if (!matchesPackageLetter(row.name, packageLetter)) {
          return false;
        }
        const lowerName = row.name.toLowerCase();
        return specificTokens.every((tok) =>
          expandMenuSearchTerms(tok).some((variant) => lowerName.includes(variant.toLowerCase())),
        );
      });
      if (matched) {
        return Object.freeze({ ...matched });
      }
    }

    const tokens = extractMenuQueryTokens(cleanedQuery || term);
    if (tokens.length === 0) {
      return null;
    }

    const byTokens = await db.menu.findFirst({
      where: {
        isActive: true,
        AND: tokens.map((token) => ({
          OR: expandMenuSearchTerms(token).map((variant) => ({
            name: { contains: variant, mode: 'insensitive' as const },
          })),
        })),
      },
      select: menuSelect,
      orderBy: [{ price: 'asc' }, { name: 'asc' }],
    });
    return byTokens ? Object.freeze({ ...byTokens }) : null;
  }
}
