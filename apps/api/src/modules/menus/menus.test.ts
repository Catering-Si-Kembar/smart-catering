import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import { generateOpenApiDocument } from '../../lib/openapi.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  MenusService,
  PrismaMenusRepository,
  calculateIngredientsForMenuItems,
  resolveIngredientDisplayConversion,
  type CalculateIngredientsResultDto,
  type CreateMenuInput,
  type ListMenusRepoQuery,
  type ListMenusRepoResult,
  type MenuDto,
  type MenuIngredientRecord,
  type MenuRecord,
  type MenusRepository,
  type UpdateMenuInput,
  type UpsertRecipeItemInput,
} from './index.js';

const mockPrismaTx = {
  menu: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  ingredient: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  recipeItem: {
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
};

const mockPrismaDb = {
  menu: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(async (arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (tx: typeof mockPrismaTx) => Promise<unknown>)(mockPrismaTx);
    }
    return Promise.all(arg as readonly Promise<unknown>[]);
  }),
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => mockPrismaDb,
  };
});

const FIXED_NOW = new Date('2026-12-10T03:00:00.000Z');
const TEST_TOKEN_SECRET = '0123456789abcdef0123456789abcdef';

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(seedUsers: readonly UserRecord[]) {
    for (const user of seedUsers) {
      this.users.set(user.id, user);
    }
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.username === username) {
        return user;
      }
    }
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async listUsers(): Promise<readonly UserRecord[]> {
    return Array.from(this.users.values());
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used in menus tests');
  }

  public async updateUserStatus(): Promise<UserRecord | null> {
    throw new Error('Not used in menus tests');
  }
}

function makeSeedIngredients(): Record<string, MenuIngredientRecord> {
  return {
    beras: {
      id: 'ing-beras',
      name: 'Beras Putih',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
      conversionFactor: 1000,
    },
    ayam: {
      id: 'ing-ayam',
      name: 'Ayam Potong',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
      conversionFactor: 1000,
    },
    daging: {
      id: 'ing-daging',
      name: 'Daging Sapi',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
      conversionFactor: 1000,
    },
    minyak: {
      id: 'ing-minyak',
      name: 'Minyak Goreng',
      baseUnit: 'ml',
      shoppingUnit: 'liter',
      conversionFactor: 1000,
    },
    daunSalam: {
      id: 'ing-salam',
      name: 'Daun Salam',
      baseUnit: 'lembar',
      shoppingUnit: 'pack',
      conversionFactor: 50,
    },
    telur: {
      id: 'ing-telur',
      name: 'Telur Ayam',
      baseUnit: 'butir',
      shoppingUnit: 'kg',
      conversionFactor: 16,
    },
  };
}

function makeSeedMenus(): MenuRecord[] {
  const ing = makeSeedIngredients();
  return [
    {
      id: 'menu-ayam-lengkuas',
      name: 'Nasi Box Ayam Goreng Lengkuas',
      category: 'Nasi Box',
      price: 25_000,
      description: 'Nasi putih, ayam goreng lengkuas, tahu bacem, lalapan, sambal terasi.',
      isActive: true,
      recipeConfirmedByPic: true,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      recipeItems: [
        {
          id: 'rec-1',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: ing.beras!.id,
          quantityPerPortion: '150.00',
          notes: null,
          ingredient: ing.beras!,
        },
        {
          id: 'rec-2',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: ing.ayam!.id,
          quantityPerPortion: '125.00',
          notes: null,
          ingredient: ing.ayam!,
        },
        {
          id: 'rec-3',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: ing.minyak!.id,
          quantityPerPortion: '30.00',
          notes: null,
          ingredient: ing.minyak!,
        },
        {
          id: 'rec-4',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: ing.daunSalam!.id,
          quantityPerPortion: '1.00',
          notes: null,
          ingredient: ing.daunSalam!,
        },
      ],
    },
    {
      id: 'menu-rendang',
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi putih, rendang daging empuk, daun singkong, sambal ijo.',
      isActive: true,
      recipeConfirmedByPic: false,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      recipeItems: [
        {
          id: 'rec-5',
          menuId: 'menu-rendang',
          ingredientId: ing.beras!.id,
          quantityPerPortion: '150.00',
          notes: null,
          ingredient: ing.beras!,
        },
        {
          id: 'rec-6',
          menuId: 'menu-rendang',
          ingredientId: ing.daging!.id,
          quantityPerPortion: '100.00',
          notes: null,
          ingredient: ing.daging!,
        },
      ],
    },
    {
      id: 'menu-kerupuk-kaleng',
      name: 'Kerupuk Udang Kaleng',
      category: 'Snack Box',
      price: 15_000,
      description: 'Menu pelengkap tanpa formulasi resep bahan baku.',
      isActive: true,
      recipeConfirmedByPic: false,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      recipeItems: [],
    },
    {
      id: 'menu-nonaktif',
      name: 'Paket Lebaran Musiman',
      category: 'Prasmanan',
      price: 50_000,
      description: null,
      isActive: false,
      recipeConfirmedByPic: false,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      recipeItems: [],
    },
  ];
}

class InMemoryMenusRepository implements MenusRepository {
  private readonly menus = new Map<string, MenuRecord>();
  private readonly ingredientsByName = new Map<string, MenuIngredientRecord>();
  private seq = 1;

  public constructor(seed: readonly MenuRecord[]) {
    for (const menu of seed) {
      this.menus.set(menu.id, menu);
      for (const item of menu.recipeItems) {
        this.ingredientsByName.set(item.ingredient.name.toLowerCase(), item.ingredient);
      }
    }
  }

  public async listMenus(query: ListMenusRepoQuery): Promise<ListMenusRepoResult> {
    let items = Array.from(this.menus.values());

    if (query.category) {
      const cat = query.category.toLowerCase();
      items = items.filter((m) => m.category.toLowerCase() === cat);
    }
    if (query.isActive !== undefined) {
      items = items.filter((m) => m.isActive === query.isActive);
    }
    if (query.hasRecipe !== undefined) {
      items = items.filter((m) => m.recipeItems.length > 0 === query.hasRecipe);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      items = items.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          (m.description?.toLowerCase().includes(q) ?? false),
      );
    }

    items.sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
    const total = items.length;
    const paged = items.slice(query.offset, query.offset + query.limit);
    return { items: paged, total };
  }

  public async findMenuById(menuId: string): Promise<MenuRecord | null> {
    return this.menus.get(menuId) ?? null;
  }

  public async findMenusByIds(menuIds: readonly string[]): Promise<readonly MenuRecord[]> {
    return menuIds
      .map((id) => this.menus.get(id))
      .filter((menu): menu is MenuRecord => menu !== undefined);
  }

  public async createMenu(input: CreateMenuInput): Promise<MenuRecord> {
    const id = `menu-created-${this.seq++}`;
    const created: MenuRecord = {
      id,
      name: input.name.trim(),
      category: input.category.trim(),
      price: input.price,
      description: input.description?.trim() ? input.description.trim() : null,
      isActive: input.isActive ?? true,
      recipeConfirmedByPic: false,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      recipeItems: [],
    };
    this.menus.set(id, created);
    return created;
  }

  public async updateMenu(menuId: string, input: UpdateMenuInput): Promise<MenuRecord | null> {
    const existing = this.menus.get(menuId);
    if (!existing) {
      return null;
    }
    const updated: MenuRecord = {
      ...existing,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      category: input.category !== undefined ? input.category.trim() : existing.category,
      price: input.price !== undefined ? input.price : existing.price,
      description:
        input.description !== undefined
          ? input.description?.trim()
            ? input.description.trim()
            : null
          : existing.description,
      isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
      recipeConfirmedByPic:
        input.isConfirmedByPic !== undefined
          ? input.isConfirmedByPic
          : existing.recipeConfirmedByPic,
      updatedAt: new Date(FIXED_NOW.getTime() + 1000),
    };
    this.menus.set(menuId, updated);
    return updated;
  }

  public async replaceMenuRecipe(
    menuId: string,
    items: readonly UpsertRecipeItemInput[],
  ): Promise<MenuRecord | null> {
    const existing = this.menus.get(menuId);
    if (!existing) {
      return null;
    }

    const recipeItems = items.map((item, idx) => {
      const name = item.name.trim();
      const key = name.toLowerCase();
      let ingredient = this.ingredientsByName.get(key);
      const shoppingUnit = item.shoppingUnit?.trim() ? item.shoppingUnit.trim() : null;
      const conversionFactor = shoppingUnit !== null ? (item.conversionFactor ?? null) : null;

      if (!ingredient) {
        ingredient = {
          id: item.ingredientId ?? `ing-new-${this.seq++}`,
          name,
          baseUnit: item.baseUnit.trim(),
          shoppingUnit,
          conversionFactor,
        };
        this.ingredientsByName.set(key, ingredient);
      }

      return {
        id: `rec-new-${menuId}-${idx + 1}`,
        menuId,
        ingredientId: ingredient.id,
        quantityPerPortion: item.quantityPerPortion,
        notes: item.notes?.trim() ? item.notes.trim() : null,
        ingredient,
      };
    });

    const updated: MenuRecord = {
      ...existing,
      recipeItems,
      recipeConfirmedByPic: false,
      updatedAt: new Date(FIXED_NOW.getTime() + 2000),
    };
    this.menus.set(menuId, updated);
    return updated;
  }
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.clearAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

async function startMenusApi(seedMenus = makeSeedMenus()): Promise<{
  origin: string;
  adminToken: string;
  staffToken: string;
}> {
  const adminUser: UserRecord = {
    id: 'usr-admin',
    username: 'admin_catering',
    passwordHash: hashPassword('Uji-Admin#Lokal-2026'),
    name: 'Pengelola Katering',
    role: 'ADMIN',
    whatsappNumber: '+6281234567890',
    isActive: true,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
  };
  const staffUser: UserRecord = {
    id: 'usr-staff',
    username: 'staf_dapur',
    passwordHash: hashPassword('Uji-Staf#Lokal-2026'),
    name: 'Staf Dapur',
    role: 'STAFF',
    whatsappNumber: '+6281298765432',
    isActive: true,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
  };

  const authRepo = new InMemoryAuthRepository([adminUser, staffUser]);
  const tokenManager = new AuthTokenManager({
    envOverride: { AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
  });
  const authService = new AuthService({ repository: authRepo, tokenManager });
  const menusRepo = new InMemoryMenusRepository(seedMenus);
  const menusService = new MenusService({ repository: menusRepo });

  const app = createApiApp(
    { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
    { authService, menusService },
  );

  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening(`http://127.0.0.1:${port}`);
    });
  });

  const adminLogin = await authService.login({
    username: 'admin_catering',
    password: 'Uji-Admin#Lokal-2026',
  });
  const staffLogin = await authService.login({
    username: 'staf_dapur',
    password: 'Uji-Staf#Lokal-2026',
  });

  return {
    origin,
    adminToken: adminLogin.token,
    staffToken: staffLogin.token,
  };
}

describe('FS-04 ingredient calculator & unit conversion (pure domain service)', () => {
  it('matches manual UMKM calculation identically for 10, 50, and 100 portions', () => {
    const menus = makeSeedMenus();
    const menuMap = new Map(menus.map((m) => [m.id, m]));

    // 10 portions: Beras 1500g -> 1.5 kg, Ayam 1250g -> 1.25 kg, Minyak 300ml (stays ml), Daun Salam 10 lembar (stays lembar)
    const p10 = calculateIngredientsForMenuItems(
      [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
      menuMap,
    );
    expect(p10.warnings).toEqual([]);
    expect(p10.summary).toEqual({ totalPortions: 10, uniqueIngredientsCount: 4 });
    expect(p10.ingredients).toEqual([
      {
        ingredientId: 'ing-ayam',
        name: 'Ayam Potong',
        baseAmount: 1250,
        baseUnit: 'gram',
        displayAmount: 1.25,
        displayUnit: 'kg',
      },
      {
        ingredientId: 'ing-beras',
        name: 'Beras Putih',
        baseAmount: 1500,
        baseUnit: 'gram',
        displayAmount: 1.5,
        displayUnit: 'kg',
      },
      {
        ingredientId: 'ing-salam',
        name: 'Daun Salam',
        baseAmount: 10,
        baseUnit: 'lembar',
        displayAmount: 10,
        displayUnit: 'lembar',
      },
      {
        ingredientId: 'ing-minyak',
        name: 'Minyak Goreng',
        baseAmount: 300,
        baseUnit: 'ml',
        displayAmount: 300,
        displayUnit: 'ml',
      },
    ]);

    // 50 portions: Beras 7.5 kg, Ayam 6.25 kg, Minyak 1.5 liter, Daun Salam 1 pack (50 lembar)
    const p50 = calculateIngredientsForMenuItems(
      [{ menuId: 'menu-ayam-lengkuas', portion: 50 }],
      menuMap,
    );
    expect(p50.ingredients.find((i) => i.name === 'Beras Putih')).toMatchObject({
      baseAmount: 7500,
      displayAmount: 7.5,
      displayUnit: 'kg',
    });
    expect(p50.ingredients.find((i) => i.name === 'Ayam Potong')).toMatchObject({
      baseAmount: 6250,
      displayAmount: 6.25,
      displayUnit: 'kg',
    });
    expect(p50.ingredients.find((i) => i.name === 'Minyak Goreng')).toMatchObject({
      baseAmount: 1500,
      displayAmount: 1.5,
      displayUnit: 'liter',
    });
    expect(p50.ingredients.find((i) => i.name === 'Daun Salam')).toMatchObject({
      baseAmount: 50,
      displayAmount: 1,
      displayUnit: 'pack',
    });

    // 100 portions: Beras 15 kg, Ayam 12.5 kg, Minyak 3 liter, Daun Salam 2 pack
    const p100 = calculateIngredientsForMenuItems(
      [{ menuId: 'menu-ayam-lengkuas', portion: 100 }],
      menuMap,
    );
    expect(p100.ingredients.find((i) => i.name === 'Beras Putih')).toMatchObject({
      baseAmount: 15000,
      displayAmount: 15,
      displayUnit: 'kg',
    });
    expect(p100.ingredients.find((i) => i.name === 'Ayam Potong')).toMatchObject({
      baseAmount: 12500,
      displayAmount: 12.5,
      displayUnit: 'kg',
    });
    expect(p100.ingredients.find((i) => i.name === 'Minyak Goreng')).toMatchObject({
      baseAmount: 3000,
      displayAmount: 3,
      displayUnit: 'liter',
    });
    expect(p100.ingredients.find((i) => i.name === 'Daun Salam')).toMatchObject({
      baseAmount: 100,
      displayAmount: 2,
      displayUnit: 'pack',
    });
  });

  it('aggregates shared ingredients across multiple menus and emits explicit warnings for menus without recipes', () => {
    const menus = makeSeedMenus();
    const menuMap = new Map(menus.map((m) => [m.id, m]));

    const result = calculateIngredientsForMenuItems(
      [
        { menuId: 'menu-ayam-lengkuas', portion: 100 },
        { menuId: 'menu-rendang', portion: 50 },
        { menuId: 'menu-kerupuk-kaleng', portion: 25 },
      ],
      menuMap,
    );

    expect(result.summary).toEqual({ totalPortions: 175, uniqueIngredientsCount: 5 });
    expect(result.ingredients.find((i) => i.name === 'Beras Putih')).toMatchObject({
      baseAmount: 22500,
      displayAmount: 22.5,
      displayUnit: 'kg',
    });
    expect(result.ingredients.find((i) => i.name === 'Daging Sapi')).toMatchObject({
      baseAmount: 5000,
      displayAmount: 5,
      displayUnit: 'kg',
    });
    expect(result.warnings).toEqual([
      {
        menuId: 'menu-kerupuk-kaleng',
        menuName: 'Kerupuk Udang Kaleng',
        message: 'Menu "Kerupuk Udang Kaleng" belum memiliki formulasi resep bahan baku.',
      },
    ]);
  });

  it('auto-converts gram -> kg and ml -> liter at >= 1000 even when shoppingUnit is null', () => {
    expect(
      resolveIngredientDisplayConversion(2500, {
        baseUnit: 'gram',
        shoppingUnit: null,
        conversionFactor: null,
      }),
    ).toEqual({ displayAmount: 2.5, displayUnit: 'kg' });

    expect(
      resolveIngredientDisplayConversion(1750, {
        baseUnit: 'ml',
        shoppingUnit: null,
        conversionFactor: null,
      }),
    ).toEqual({ displayAmount: 1.75, displayUnit: 'liter' });

    expect(
      resolveIngredientDisplayConversion(500, {
        baseUnit: 'gram',
        shoppingUnit: null,
        conversionFactor: null,
      }),
    ).toEqual({ displayAmount: 500, displayUnit: 'gram' });
  });
});

describe('FS-04 /api/v1/menus HTTP routes, RBAC, and Joi validation', () => {
  it('allows ADMIN and STAFF to list, filter, and inspect menus, and blocks unauthenticated callers with 401', async () => {
    const { origin, staffToken } = await startMenusApi();

    const unauth = await fetch(`${origin}/api/v1/menus`);
    expect(unauth.status).toBe(401);

    const listRes = await fetch(`${origin}/api/v1/menus?isActive=true&hasRecipe=true`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as ApiSuccess<readonly MenuDto[]>;
    expect(listBody.data).toHaveLength(2);
    expect(listBody.data.every((m) => m.isActive && m.hasRecipe)).toBe(true);
    expect(listBody.meta.pagination?.total).toBe(2);

    const searchRes = await fetch(`${origin}/api/v1/menus?search=kerupuk`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as ApiSuccess<readonly MenuDto[]>;
    expect(searchBody.data).toHaveLength(1);
    expect(searchBody.data[0]?.id).toBe('menu-kerupuk-kaleng');
    expect(searchBody.data[0]?.hasRecipe).toBe(false);

    const headRes = await fetch(`${origin}/api/v1/menus/menu-ayam-lengkuas`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const detailRes = await fetch(`${origin}/api/v1/menus/menu-ayam-lengkuas`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as ApiSuccess<MenuDto>;
    expect(detailBody.data.recipeItems).toHaveLength(4);
    expect(detailBody.data.recipeCount).toBe(4);

    const missingRes = await fetch(`${origin}/api/v1/menus/menu-does-not-exist`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get('content-type')).toContain('application/problem+json');
  });

  it('enforces ADMIN-only mutations on POST, PATCH, and PUT recipe while rejecting STAFF with 403', async () => {
    const { origin, adminToken, staffToken } = await startMenusApi();

    // STAFF blocked on create, update, and recipe replace
    const staffCreate = await fetch(`${origin}/api/v1/menus`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Nasi Box Ayam Bakar', category: 'Nasi Box', price: 27000 }),
    });
    expect(staffCreate.status).toBe(403);

    const staffPatch = await fetch(`${origin}/api/v1/menus/menu-ayam-lengkuas`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: 26000 }),
    });
    expect(staffPatch.status).toBe(403);

    const staffPutRecipe = await fetch(`${origin}/api/v1/menus/menu-kerupuk-kaleng/recipe`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [] }),
    });
    expect(staffPutRecipe.status).toBe(403);

    // ADMIN creates menu (201 + Location)
    const createRes = await fetch(`${origin}/api/v1/menus`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Nasi Box Ayam Bakar Madu',
        category: 'Nasi Box',
        price: 29000,
        description: 'Ayam bakar madu dengan lalapan segar',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as ApiSuccess<MenuDto>;
    expect(createRes.headers.get('location')).toBe(`/api/v1/menus/${createdBody.data.id}`);
    expect(createdBody.data.price).toBe(29000);
    expect(createdBody.data.hasRecipe).toBe(false);

    // ADMIN updates menu (PATCH)
    const patchRes = await fetch(`${origin}/api/v1/menus/${createdBody.data.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: 30000, isActive: true }),
    });
    expect(patchRes.status).toBe(200);
    const patchedBody = (await patchRes.json()) as ApiSuccess<MenuDto>;
    expect(patchedBody.data.price).toBe(30000);

    // ADMIN sets recipe (PUT)
    const putRecipeRes = await fetch(`${origin}/api/v1/menus/${createdBody.data.id}/recipe`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          {
            name: 'Beras Putih',
            quantityPerPortion: 150,
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
          {
            name: 'Madu Murni',
            quantityPerPortion: 15,
            baseUnit: 'ml',
            shoppingUnit: 'liter',
            conversionFactor: 1000,
          },
        ],
      }),
    });
    expect(putRecipeRes.status).toBe(200);
    const recipeBody = (await putRecipeRes.json()) as ApiSuccess<MenuDto>;
    expect(recipeBody.data.hasRecipe).toBe(true);
    expect(recipeBody.data.recipeCount).toBe(2);

    // Duplicate ingredient names in same recipe rejected with 422
    const dupRecipeRes = await fetch(`${origin}/api/v1/menus/${createdBody.data.id}/recipe`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { name: 'Beras Putih', quantityPerPortion: 150, baseUnit: 'gram' },
          { name: 'beras putih', quantityPerPortion: 50, baseUnit: 'gram' },
        ],
      }),
    });
    expect(dupRecipeRes.status).toBe(422);
    const dupProblem = (await dupRecipeRes.json()) as ProblemDetails;
    expect(dupProblem.errors?.[0]?.path).toBe('items[1].name');
  });

  it('tracks PIC recipe confirmation explicitly and resets it when the recipe changes', async () => {
    const { origin, adminToken, staffToken } = await startMenusApi();
    const adminJson = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    const listRes = await fetch(`${origin}/api/v1/menus?limit=50`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    const listBody = (await listRes.json()) as ApiSuccess<readonly MenuDto[]>;
    const byId = new Map(listBody.data.map((menu) => [menu.id, menu]));
    // Having a recipe is not the same as being confirmed by the PIC.
    expect(byId.get('menu-ayam-lengkuas')?.isConfirmedByPic).toBe(true);
    expect(byId.get('menu-rendang')?.hasRecipe).toBe(true);
    expect(byId.get('menu-rendang')?.isConfirmedByPic).toBe(false);

    const staffConfirm = await fetch(`${origin}/api/v1/menus/menu-rendang`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isConfirmedByPic: true }),
    });
    expect(staffConfirm.status).toBe(403);

    const noRecipeConfirm = await fetch(`${origin}/api/v1/menus/menu-kerupuk-kaleng`, {
      method: 'PATCH',
      headers: adminJson,
      body: JSON.stringify({ isConfirmedByPic: true }),
    });
    expect(noRecipeConfirm.status).toBe(422);

    const confirmRes = await fetch(`${origin}/api/v1/menus/menu-rendang`, {
      method: 'PATCH',
      headers: adminJson,
      body: JSON.stringify({ isConfirmedByPic: true }),
    });
    expect(confirmRes.status).toBe(200);
    expect(((await confirmRes.json()) as ApiSuccess<MenuDto>).data.isConfirmedByPic).toBe(true);

    const recipeRes = await fetch(`${origin}/api/v1/menus/menu-rendang/recipe`, {
      method: 'PUT',
      headers: adminJson,
      body: JSON.stringify({
        items: [{ name: 'Daging Sapi', quantityPerPortion: 110, baseUnit: 'gram' }],
      }),
    });
    expect(recipeRes.status).toBe(200);
    expect(((await recipeRes.json()) as ApiSuccess<MenuDto>).data.isConfirmedByPic).toBe(false);
  });

  it('validates calculate-ingredients strictly (rejects 0, negative, string, decimal with 422) and returns 404 for unknown menuId', async () => {
    const { origin, staffToken } = await startMenusApi();

    for (const badBody of [
      { items: [] },
      { items: [{ menuId: 'menu-ayam-lengkuas', portion: 0 }] },
      { items: [{ menuId: 'menu-ayam-lengkuas', portion: -10 }] },
      { items: [{ menuId: 'menu-ayam-lengkuas', portion: 12.5 }] },
      { items: [{ menuId: 'menu-ayam-lengkuas', portion: '100' }] },
    ]) {
      const res = await fetch(`${origin}/api/v1/menus/calculate-ingredients`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(badBody),
      });
      expect(res.status).toBe(422);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    }

    const unknownMenuRes = await fetch(`${origin}/api/v1/menus/calculate-ingredients`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ menuId: 'menu-missing', portion: 50 }] }),
    });
    expect(unknownMenuRes.status).toBe(404);

    const okRes = await fetch(`${origin}/api/v1/menus/calculate-ingredients`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { menuId: 'menu-ayam-lengkuas', portion: 100 },
          { menuId: 'menu-kerupuk-kaleng', portion: 100 },
        ],
      }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as ApiSuccess<CalculateIngredientsResultDto>;
    expect(okBody.data.summary).toEqual({ totalPortions: 200, uniqueIngredientsCount: 4 });
    expect(okBody.data.warnings).toHaveLength(1);
    expect(okBody.data.warnings[0]?.menuName).toBe('Kerupuk Udang Kaleng');

    // Unsupported HTTP method -> 405
    const methodNotAllowed = await fetch(`${origin}/api/v1/menus/calculate-ingredients`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(methodNotAllowed.status).toBe(405);
    expect(methodNotAllowed.headers.get('allow')).toBe('POST');
  });

  it('registers all 6 FS-04 menu endpoints and schemas in OpenAPI 3.1.0 specification', () => {
    const doc = generateOpenApiDocument();
    expect(doc.tags?.some((tag) => tag.name === 'Menus')).toBe(true);
    expect(doc.paths?.['/api/v1/menus']).toBeDefined();
    expect(doc.paths?.['/api/v1/menus/calculate-ingredients']).toBeDefined();
    expect(doc.paths?.['/api/v1/menus/{id}']).toBeDefined();
    expect(doc.paths?.['/api/v1/menus/{id}/recipe']).toBeDefined();
    expect(doc.components?.schemas?.['MenuDto']).toBeDefined();
    expect(doc.components?.schemas?.['CalculateIngredientsResultDto']).toBeDefined();
  });
});

describe('PrismaMenusRepository persistence delegation', () => {
  it('queries filtered menus, updates menu fields, and replaces recipes transactionally', async () => {
    const seed = makeSeedMenus();
    mockPrismaDb.menu.findMany.mockResolvedValue([seed[0]]);
    mockPrismaDb.menu.count.mockResolvedValue(1);
    mockPrismaDb.menu.findUnique.mockResolvedValue(seed[0]);
    mockPrismaDb.menu.create.mockResolvedValue(seed[0]);
    mockPrismaDb.menu.update.mockResolvedValue(seed[0]);

    const repo = new PrismaMenusRepository();

    const listed = await repo.listMenus({
      offset: 0,
      limit: 20,
      search: 'ayam',
      category: 'Nasi Box',
      isActive: true,
      hasRecipe: true,
    });
    expect(listed.total).toBe(1);
    expect(mockPrismaDb.menu.findMany).toHaveBeenCalledTimes(1);

    const found = await repo.findMenuById('menu-ayam-lengkuas');
    expect(found?.id).toBe('menu-ayam-lengkuas');

    const emptyLookup = await repo.findMenusByIds([]);
    expect(emptyLookup).toEqual([]);

    await repo.createMenu({
      name: 'Nasi Box Baru',
      category: 'Nasi Box',
      price: 25000,
    });
    expect(mockPrismaDb.menu.create).toHaveBeenCalledTimes(1);

    await repo.updateMenu('menu-ayam-lengkuas', { price: 27000 });
    expect(mockPrismaDb.menu.update).toHaveBeenCalledTimes(1);

    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-ayam-lengkuas' });
    mockPrismaTx.menu.update.mockResolvedValueOnce(seed[0]);
    mockPrismaTx.ingredient.findFirst.mockResolvedValueOnce({
      id: 'ing-beras',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
    });
    mockPrismaTx.recipeItem.deleteMany.mockResolvedValue({ count: 1 });
    mockPrismaTx.recipeItem.createMany.mockResolvedValue({ count: 1 });

    const replaced = await repo.replaceMenuRecipe('menu-ayam-lengkuas', [
      {
        name: 'Beras Putih',
        quantityPerPortion: 150,
        baseUnit: 'gram',
        shoppingUnit: 'kg',
        conversionFactor: 1000,
      },
    ]);
    expect(replaced?.id).toBe('menu-ayam-lengkuas');
    expect(mockPrismaTx.recipeItem.deleteMany).toHaveBeenCalledWith({
      where: { menuId: 'menu-ayam-lengkuas' },
    });
    expect(mockPrismaTx.recipeItem.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrismaTx.ingredient.update).not.toHaveBeenCalled();
    expect(mockPrismaTx.menu.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { recipeConfirmedByPic: false } }),
    );
  });

  it('never rewrites shared ingredient units when another menu saves its recipe', async () => {
    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    // "beras putih" matches the shared "Beras Putih" (gram) case-insensitively.
    mockPrismaTx.ingredient.findFirst.mockResolvedValueOnce({
      id: 'ing-beras',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
    });

    const repo = new PrismaMenusRepository();
    await expect(
      repo.replaceMenuRecipe('menu-rendang', [
        { name: 'beras putih', quantityPerPortion: 0.15, baseUnit: 'kg' },
      ]),
    ).rejects.toMatchObject({
      status: 422,
      errors: [expect.objectContaining({ path: 'items[0].baseUnit' })],
    });

    expect(mockPrismaTx.ingredient.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: { equals: 'beras putih', mode: 'insensitive' } },
      }),
    );
    expect(mockPrismaTx.ingredient.update).not.toHaveBeenCalled();
    expect(mockPrismaTx.ingredient.create).not.toHaveBeenCalled();
    expect(mockPrismaTx.recipeItem.deleteMany).not.toHaveBeenCalled();
  });

  it('reuses an existing ingredient by case-insensitive name instead of creating a duplicate', async () => {
    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    mockPrismaTx.menu.update.mockResolvedValueOnce(makeSeedMenus()[1]);
    mockPrismaTx.ingredient.findFirst.mockResolvedValueOnce({
      id: 'ing-beras',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
    });

    const repo = new PrismaMenusRepository();
    await repo.replaceMenuRecipe('menu-rendang', [
      { name: 'beras putih', quantityPerPortion: 150, baseUnit: 'Gram' },
    ]);

    expect(mockPrismaTx.ingredient.create).not.toHaveBeenCalled();
    expect(mockPrismaTx.recipeItem.createMany).toHaveBeenCalledWith({
      data: [
        {
          menuId: 'menu-rendang',
          ingredientId: 'ing-beras',
          quantityPerPortion: 150,
          notes: null,
        },
      ],
    });
  });

  it('only fills in a missing shopping unit and leaves configured ones untouched', async () => {
    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    mockPrismaTx.menu.update.mockResolvedValueOnce(makeSeedMenus()[1]);
    mockPrismaTx.ingredient.findFirst
      .mockResolvedValueOnce({ id: 'ing-garam', baseUnit: 'gram', shoppingUnit: null })
      .mockResolvedValueOnce({ id: 'ing-beras', baseUnit: 'gram', shoppingUnit: 'kg' });

    const repo = new PrismaMenusRepository();
    await repo.replaceMenuRecipe('menu-rendang', [
      {
        name: 'Garam',
        quantityPerPortion: 2,
        baseUnit: 'gram',
        shoppingUnit: 'kg',
        conversionFactor: 1000,
      },
      {
        name: 'Beras Putih',
        quantityPerPortion: 150,
        baseUnit: 'gram',
        shoppingUnit: 'karung',
        conversionFactor: 25000,
      },
    ]);

    expect(mockPrismaTx.ingredient.update).toHaveBeenCalledTimes(1);
    expect(mockPrismaTx.ingredient.update).toHaveBeenCalledWith({
      where: { id: 'ing-garam' },
      data: { shoppingUnit: 'kg', conversionFactor: 1000 },
    });
  });

  it('returns 422 instead of a database error when two items resolve to the same ingredient', async () => {
    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    mockPrismaTx.ingredient.findUnique.mockResolvedValueOnce({
      id: 'ing-beras',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
    });
    mockPrismaTx.ingredient.findFirst.mockResolvedValueOnce({
      id: 'ing-beras',
      baseUnit: 'gram',
      shoppingUnit: 'kg',
    });

    const repo = new PrismaMenusRepository();
    await expect(
      repo.replaceMenuRecipe('menu-rendang', [
        { ingredientId: 'ing-beras', name: 'Beras', quantityPerPortion: 100, baseUnit: 'gram' },
        { name: 'Beras Putih', quantityPerPortion: 50, baseUnit: 'gram' },
      ]),
    ).rejects.toMatchObject({
      status: 422,
      errors: [expect.objectContaining({ path: 'items[1].name' })],
    });
    expect(mockPrismaTx.recipeItem.createMany).not.toHaveBeenCalled();
  });

  it('rejects an unknown ingredientId with 422 instead of silently creating a new ingredient', async () => {
    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    mockPrismaTx.ingredient.findUnique.mockResolvedValueOnce(null);

    const repo = new PrismaMenusRepository();
    await expect(
      repo.replaceMenuRecipe('menu-rendang', [
        { ingredientId: 'ing-missing', name: 'Kunyit', quantityPerPortion: 1, baseUnit: 'gram' },
      ]),
    ).rejects.toMatchObject({
      status: 422,
      errors: [expect.objectContaining({ path: 'items[0].ingredientId' })],
    });
    expect(mockPrismaTx.ingredient.create).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique-constraint race to 409 and a vanished menu to null', async () => {
    const repo = new PrismaMenusRepository();

    mockPrismaTx.menu.findUnique.mockResolvedValueOnce({ id: 'menu-rendang' });
    mockPrismaTx.ingredient.findFirst.mockResolvedValueOnce(null);
    mockPrismaTx.ingredient.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    await expect(
      repo.replaceMenuRecipe('menu-rendang', [
        { name: 'Kunyit', quantityPerPortion: 1, baseUnit: 'gram' },
      ]),
    ).rejects.toMatchObject({ status: 409 });

    mockPrismaDb.menu.update.mockRejectedValueOnce(
      Object.assign(new Error('Record not found'), { code: 'P2025' }),
    );
    await expect(repo.updateMenu('menu-gone', { price: 1000 })).resolves.toBeNull();
  });
});
