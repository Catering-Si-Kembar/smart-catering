'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import {
  calculateMenuIngredients,
  createMenu,
  getMenuById,
  listMenus,
  updateMenu,
  updateMenuRecipe,
  type CalculateIngredientsResultDto,
  type MenuDto,
  type UpsertRecipeItemPayload,
} from '@/lib/api/menus';
import {
  BASE_UNIT_OPTIONS,
  MENU_CATEGORIES,
  SHOPPING_UNIT_OPTIONS,
  formatQuantity,
  formatRupiah,
} from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const PORTION_PRESETS = [10, 50, 100, 200] as const;

interface CalculatorRow {
  readonly rowKey: string;
  readonly menuId: string;
  readonly portionsInput: string;
}

interface MenuFormState {
  name: string;
  category: string;
  priceInput: string;
  description: string;
  isActive: boolean;
}

interface RecipeRowForm {
  readonly rowKey: string;
  readonly ingredientId?: string;
  readonly name: string;
  readonly quantityInput: string;
  readonly baseUnit: string;
  readonly shoppingUnit: string;
  readonly conversionFactorInput: string;
  readonly notes: string;
}

const INITIAL_MENU_FORM: MenuFormState = {
  name: '',
  category: MENU_CATEGORIES[0],
  priceInput: '25000',
  description: '',
  isActive: true,
};

function createEmptyRecipeRow(index: number): RecipeRowForm {
  return {
    rowKey: `recipe-row-${Date.now()}-${index}`,
    name: '',
    quantityInput: '',
    baseUnit: 'gram',
    shoppingUnit: 'kg',
    conversionFactorInput: '1000',
    notes: '',
  };
}

function MenuCatalogAndCalculatorContent() {
  const { role } = useSession();
  const isAdmin = role === 'ADMIN';
  const searchParams = useSearchParams();
  const menuIdParam = searchParams.get('menuId');
  const portionsParam = searchParams.get('portions');

  // Catalog state
  const [menus, setMenus] = React.useState<readonly MenuDto[]>([]);
  const [isLoadingMenus, setIsLoadingMenus] = React.useState(true);
  const [menusError, setMenusError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [searchInput, setSearchInput] = React.useState('');
  const [appliedSearch, setAppliedSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState<string>('ALL');
  const [recipeFilter, setRecipeFilter] = React.useState<'ALL' | 'WITH_RECIPE' | 'NO_RECIPE'>(
    'ALL',
  );

  // Page feedback banner
  const [feedback, setFeedback] = React.useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    detail: string;
  } | null>(null);

  // Calculator state
  const [visibleMenuCount, setVisibleMenuCount] = React.useState(9);
  const [calcRows, setCalcRows] = React.useState<readonly CalculatorRow[]>([]);
  const [calcResult, setCalcResult] = React.useState<CalculateIngredientsResultDto | null>(null);
  const [isCalculating, setIsCalculating] = React.useState(false);
  const [calcError, setCalcError] = React.useState<string | null>(null);
  const calcRequestSeqRef = React.useRef(0);
  const initializedFromParamsRef = React.useRef(false);

  // Create/Edit Menu modal state (ADMIN)
  const [isMenuModalOpen, setIsMenuModalOpen] = React.useState(false);
  const [editingMenu, setEditingMenu] = React.useState<MenuDto | null>(null);
  const [menuForm, setMenuForm] = React.useState<MenuFormState>(INITIAL_MENU_FORM);
  const [menuFormErrors, setMenuFormErrors] = React.useState<Record<string, string>>({});
  const [menuSubmitError, setMenuSubmitError] = React.useState<string | null>(null);
  const [isSavingMenu, setIsSavingMenu] = React.useState(false);

  // Recipe View / Edit modal state
  const [recipeModalMenu, setRecipeModalMenu] = React.useState<MenuDto | null>(null);
  const [isLoadingRecipe, setIsLoadingRecipe] = React.useState(false);
  const [recipeLoadError, setRecipeLoadError] = React.useState<string | null>(null);
  const [recipeRows, setRecipeRows] = React.useState<readonly RecipeRowForm[]>([]);
  const [recipeSubmitError, setRecipeSubmitError] = React.useState<string | null>(null);
  const [isSavingRecipe, setIsSavingRecipe] = React.useState(false);
  const [isUpdatingConfirmation, setIsUpdatingConfirmation] = React.useState(false);
  const [confirmationError, setConfirmationError] = React.useState<string | null>(null);

  const triggerReload = React.useCallback(() => {
    setIsLoadingMenus(true);
    setMenusError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  const runCalculation = React.useCallback(async (rows: readonly CalculatorRow[]) => {
    const validItems: { menuId: string; portion: number }[] = [];
    for (const row of rows) {
      const parsed = Number.parseInt(row.portionsInput, 10);
      if (!row.menuId) {
        setCalcError('Pilih menu terlebih dahulu sebelum menghitung kebutuhan bahan.');
        return;
      }
      if (!Number.isInteger(parsed) || parsed < 1) {
        setCalcError('Jumlah porsi harus berupa bilangan bulat minimal 1 porsi.');
        return;
      }
      validItems.push({ menuId: row.menuId, portion: parsed });
    }

    if (validItems.length === 0) {
      setCalcError('Tambahkan minimal satu menu untuk dihitung.');
      return;
    }

    const requestId = ++calcRequestSeqRef.current;
    setIsCalculating(true);
    setCalcError(null);

    try {
      const result = await calculateMenuIngredients(validItems);
      if (calcRequestSeqRef.current !== requestId) {
        return;
      }
      setCalcResult(result);
    } catch (error) {
      if (calcRequestSeqRef.current !== requestId) {
        return;
      }
      const problem = normalizeApiError(error, '/api/v1/menus/calculate-ingredients');
      setCalcError(formatProblemMessageId(problem));
      setCalcResult(null);
    } finally {
      if (calcRequestSeqRef.current === requestId) {
        setIsCalculating(false);
      }
    }
  }, []);

  // Load menus from real API and initialize calculator row asynchronously
  React.useEffect(() => {
    let cancelled = false;

    async function loadAllMenus() {
      try {
        const result = await listMenus({ limit: 100 });
        if (cancelled) {
          return;
        }
        setMenus(result.items);
        setMenusError(null);

        if (result.items.length > 0 && !initializedFromParamsRef.current) {
          initializedFromParamsRef.current = true;
          const parsedPortions = Number.parseInt(portionsParam ?? '100', 10);
          const safePortions =
            Number.isFinite(parsedPortions) && parsedPortions > 0 ? parsedPortions : 100;
          const matchedMenu = menuIdParam
            ? result.items.find((item) => item.id === menuIdParam)
            : undefined;
          // Open on a menu that can actually be calculated, so the first screen
          // shows a shopping list instead of a "no recipe" warning.
          const targetMenu =
            matchedMenu ??
            result.items.find((item) => item.isActive && item.hasRecipe) ??
            result.items[0];
          if (targetMenu) {
            const initialRows: readonly CalculatorRow[] = [
              {
                rowKey: 'calc-row-0',
                menuId: targetMenu.id,
                portionsInput: String(safePortions),
              },
            ];
            setCalcRows(initialRows);
            await runCalculation(initialRows);
          }
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        const problem = normalizeApiError(error, '/api/v1/menus');
        setMenusError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoadingMenus(false);
        }
      }
    }

    void loadAllMenus();

    return () => {
      cancelled = true;
    };
  }, [menuIdParam, portionsParam, reloadTick, runCalculation]);

  // Escape key closes open modals
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isMenuModalOpen && !isSavingMenu) {
        setIsMenuModalOpen(false);
      }
      if (recipeModalMenu && !isSavingRecipe) {
        setRecipeModalMenu(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMenuModalOpen, isSavingMenu, isSavingRecipe, recipeModalMenu]);

  const filteredMenus = React.useMemo(() => {
    const query = appliedSearch.toLowerCase();
    return menus.filter((menu) => {
      const matchSearch =
        query.length === 0 ||
        menu.name.toLowerCase().includes(query) ||
        menu.category.toLowerCase().includes(query) ||
        (menu.description?.toLowerCase().includes(query) ?? false);
      const matchCategory = categoryFilter === 'ALL' || menu.category === categoryFilter;
      const matchRecipe =
        recipeFilter === 'ALL'
          ? true
          : recipeFilter === 'WITH_RECIPE'
            ? menu.hasRecipe
            : !menu.hasRecipe;
      return matchSearch && matchCategory && matchRecipe;
    });
  }, [appliedSearch, categoryFilter, menus, recipeFilter]);

  const estimatedTotalValue = React.useMemo(() => {
    let total = 0;
    for (const row of calcRows) {
      const menu = menus.find((m) => m.id === row.menuId);
      const qty = Number.parseInt(row.portionsInput, 10);
      if (menu && Number.isFinite(qty) && qty > 0) {
        total += menu.price * qty;
      }
    }
    return total;
  }, [calcRows, menus]);

  const selectedMenusWithoutRecipe = React.useMemo(() => {
    return calcRows
      .map((row) => menus.find((m) => m.id === row.menuId))
      .filter((m): m is MenuDto => Boolean(m && !m.hasRecipe));
  }, [calcRows, menus]);

  const selectedMenusAwaitingPicConfirmation = React.useMemo(() => {
    return calcRows
      .map((row) => menus.find((m) => m.id === row.menuId))
      .filter((m): m is MenuDto => Boolean(m && m.hasRecipe && !m.isConfirmedByPic));
  }, [calcRows, menus]);

  const handleSelectMenuForCalculator = (menu: MenuDto) => {
    const existingPortion = calcRows[0]?.portionsInput || '100';
    const nextRows: readonly CalculatorRow[] = [
      {
        rowKey: 'calc-row-0',
        menuId: menu.id,
        portionsInput: existingPortion,
      },
    ];
    setCalcRows(nextRows);
    void runCalculation(nextRows);
    const el = document.getElementById('kalkulator-bahan');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openCreateMenuModal = () => {
    setEditingMenu(null);
    setMenuForm(INITIAL_MENU_FORM);
    setMenuFormErrors({});
    setMenuSubmitError(null);
    setIsMenuModalOpen(true);
  };

  const openEditMenuModal = (menu: MenuDto) => {
    setEditingMenu(menu);
    setMenuForm({
      name: menu.name,
      category: menu.category,
      priceInput: String(menu.price),
      description: menu.description ?? '',
      isActive: menu.isActive,
    });
    setMenuFormErrors({});
    setMenuSubmitError(null);
    setIsMenuModalOpen(true);
  };

  const handleSaveMenu = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: Record<string, string> = {};
    const trimmedName = menuForm.name.trim();
    const parsedPrice = Number.parseInt(menuForm.priceInput, 10);

    if (!trimmedName) {
      errors.name = 'Nama menu wajib diisi.';
    } else if (trimmedName.length > 120) {
      errors.name = 'Nama menu maksimal 120 karakter.';
    }

    if (!menuForm.category.trim()) {
      errors.category = 'Kategori menu wajib dipilih.';
    }

    if (!Number.isInteger(parsedPrice) || parsedPrice <= 0) {
      errors.price = 'Harga resmi harus berupa angka bulat lebih dari Rp 0.';
    }

    if (Object.keys(errors).length > 0) {
      setMenuFormErrors(errors);
      return;
    }

    setMenuFormErrors({});
    setMenuSubmitError(null);
    setIsSavingMenu(true);

    try {
      if (editingMenu) {
        const updated = await updateMenu(editingMenu.id, {
          name: trimmedName,
          category: menuForm.category,
          price: parsedPrice,
          description: menuForm.description.trim() || null,
          isActive: menuForm.isActive,
        });
        setFeedback({
          tone: 'success',
          title: 'Menu berhasil diperbarui',
          detail: `Perubahan pada "${updated.name}" (${formatRupiah(updated.price)} / porsi) telah disimpan.`,
        });
      } else {
        const created = await createMenu({
          name: trimmedName,
          category: menuForm.category,
          price: parsedPrice,
          description: menuForm.description.trim() || null,
          isActive: menuForm.isActive,
        });
        setFeedback({
          tone: 'success',
          title: 'Menu baru berhasil ditambahkan',
          detail: `Menu "${created.name}" (${formatRupiah(created.price)} / porsi) sudah masuk katalog. Lengkapi resepnya agar siap dihitung di kalkulator.`,
        });
      }
      setIsMenuModalOpen(false);
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(
        error,
        editingMenu ? `/api/v1/menus/${editingMenu.id}` : '/api/v1/menus',
      );
      setMenuSubmitError(formatProblemMessageId(problem));
    } finally {
      setIsSavingMenu(false);
    }
  };

  const recipeLoadSeqRef = React.useRef(0);

  const closeRecipeModal = () => {
    recipeLoadSeqRef.current += 1;
    setRecipeModalMenu(null);
    setIsLoadingRecipe(false);
  };

  const openRecipeModal = async (menu: MenuDto) => {
    const requestSeq = recipeLoadSeqRef.current + 1;
    recipeLoadSeqRef.current = requestSeq;
    setRecipeModalMenu(menu);
    setIsLoadingRecipe(true);
    setRecipeLoadError(null);
    setRecipeSubmitError(null);
    setConfirmationError(null);

    try {
      const detail = await getMenuById(menu.id);
      if (recipeLoadSeqRef.current !== requestSeq) {
        return;
      }
      setRecipeModalMenu(detail);
      if (detail.recipeItems.length > 0) {
        setRecipeRows(
          detail.recipeItems.map((item, idx) => ({
            rowKey: `recipe-item-${item.id}-${idx}`,
            ingredientId: item.ingredientId,
            name: item.name,
            quantityInput: String(item.quantityPerPortion),
            baseUnit: item.baseUnit,
            shoppingUnit: item.shoppingUnit ?? '',
            conversionFactorInput:
              item.conversionFactor !== null ? String(item.conversionFactor) : '',
            notes: item.notes ?? '',
          })),
        );
      } else {
        setRecipeRows(isAdmin ? [createEmptyRecipeRow(0)] : []);
      }
    } catch (error) {
      if (recipeLoadSeqRef.current !== requestSeq) {
        return;
      }
      const problem = normalizeApiError(error, `/api/v1/menus/${menu.id}`);
      setRecipeLoadError(formatProblemMessageId(problem));
      setRecipeRows([]);
    } finally {
      if (recipeLoadSeqRef.current === requestSeq) {
        setIsLoadingRecipe(false);
      }
    }
  };

  const handleToggleConfirmation = async () => {
    if (!recipeModalMenu || !isAdmin) return;
    const nextConfirmed = !recipeModalMenu.isConfirmedByPic;

    setConfirmationError(null);
    setIsUpdatingConfirmation(true);
    try {
      const updated = await updateMenu(recipeModalMenu.id, { isConfirmedByPic: nextConfirmed });
      setRecipeModalMenu(updated);
      setFeedback({
        tone: 'success',
        title: nextConfirmed ? 'Resep ditandai sudah dicek PIC' : 'Konfirmasi PIC dibatalkan',
        detail: nextConfirmed
          ? `Takaran resep "${updated.name}" sudah dicocokkan dengan PIC dan siap dipakai untuk hitung belanja.`
          : `Resep "${updated.name}" kembali berstatus menunggu konfirmasi PIC.`,
      });
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/menus/${recipeModalMenu.id}`);
      setConfirmationError(formatProblemMessageId(problem));
    } finally {
      setIsUpdatingConfirmation(false);
    }
  };

  const handleSaveRecipe = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recipeModalMenu) return;

    const payloadItems: UpsertRecipeItemPayload[] = [];
    for (let i = 0; i < recipeRows.length; i += 1) {
      const row = recipeRows[i];
      if (!row) continue;
      const trimmedName = row.name.trim();
      const parsedQty = Number.parseFloat(row.quantityInput);

      if (!trimmedName) {
        setRecipeSubmitError(`Nama bahan pada baris ke-${i + 1} wajib diisi.`);
        return;
      }
      if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
        setRecipeSubmitError(`Takaran per porsi untuk "${trimmedName}" harus lebih dari 0.`);
        return;
      }

      const trimmedShoppingUnit = row.shoppingUnit.trim();
      const parsedFactor = row.conversionFactorInput.trim()
        ? Number.parseInt(row.conversionFactorInput.trim(), 10)
        : null;

      if (
        trimmedShoppingUnit &&
        (parsedFactor === null || !Number.isInteger(parsedFactor) || parsedFactor <= 0)
      ) {
        setRecipeSubmitError(
          `Faktor konversi untuk "${trimmedName}" harus bilangan bulat lebih dari 0 jika satuan belanja diisi.`,
        );
        return;
      }

      payloadItems.push({
        ...(row.ingredientId ? { ingredientId: row.ingredientId } : {}),
        name: trimmedName,
        quantityPerPortion: parsedQty,
        baseUnit: row.baseUnit.trim() || 'gram',
        shoppingUnit: trimmedShoppingUnit || null,
        conversionFactor: trimmedShoppingUnit ? parsedFactor : null,
        notes: row.notes.trim() || null,
      });
    }

    setRecipeSubmitError(null);
    setIsSavingRecipe(true);

    try {
      const wasConfirmed = Boolean(recipeModalMenu.isConfirmedByPic);
      const updated = await updateMenuRecipe(recipeModalMenu.id, payloadItems);
      setRecipeModalMenu(null);
      setFeedback({
        tone: 'success',
        title: 'Resep standar berhasil disimpan',
        detail:
          `Formula resep untuk "${updated.name}" (${payloadItems.length} bahan baku per porsi) telah diperbarui.` +
          (wasConfirmed
            ? ' Karena resep berubah, status konfirmasi PIC dikembalikan ke "Menunggu Konfirmasi PIC".'
            : ''),
      });
      triggerReload();
      if (calcRows.some((r) => r.menuId === updated.id)) {
        void runCalculation(calcRows);
      }
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/menus/${recipeModalMenu.id}/recipe`);
      setRecipeSubmitError(formatProblemMessageId(problem));
    } finally {
      setIsSavingRecipe(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            Katalog Menu, Resep & Kalkulator Bahan
          </h1>
          <p className="mt-0.5 text-xs text-[#63635e] sm:text-sm">
            Pilih menu dan jumlah porsi untuk menghitung kebutuhan belanja dapur otomatis dengan
            konversi satuan gram ke kg dan ml ke liter.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          {isAdmin ? (
            <Button type="button" className="min-h-[44px] gap-1.5" onClick={openCreateMenuModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Menu Baru</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-[44px] w-[44px] shrink-0"
            aria-label="Muat ulang katalog menu"
            onClick={triggerReload}
            disabled={isLoadingMenus}
          >
            <RefreshCw
              className={cn('h-4 w-4', isLoadingMenus && 'animate-spin')}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {feedback ? (
        <StatusBanner
          tone={feedback.tone}
          title={feedback.title}
          detail={feedback.detail}
          actionLabel="Tutup"
          onAction={() => setFeedback(null)}
        />
      ) : null}

      {menusError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat katalog menu"
          detail={menusError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {/* Interactive Ingredient Calculator */}
      <Card id="kalkulator-bahan" className="border-[#dad9d6] bg-white shadow-xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
            <Calculator className="h-5 w-5 text-[#9e1b32]" aria-hidden="true" />
            Kalkulator Kebutuhan Bahan Dapur
          </CardTitle>
          <CardDescription className="text-sm text-[#63635e]">
            Hitung kebutuhan bahan baku untuk 10, 50, 100 porsi, atau gabungan beberapa paket menu
            sekaligus.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {isLoadingMenus ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-14 animate-pulse rounded-lg bg-[#f1f0ef]" />
              <div className="grid gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="h-24 animate-pulse rounded-xl bg-[#f1f0ef]" />
                ))}
              </div>
            </div>
          ) : menus.length === 0 ? (
            <StatusBanner
              tone="info"
              title="Belum ada data menu di katalog"
              detail={
                isAdmin
                  ? 'Tambahkan menu pertama beserta resep standarnya agar kalkulator bahan dapat digunakan.'
                  : 'Hubungi Pengelola untuk menambahkan daftar menu dan resep standar.'
              }
            />
          ) : (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void runCalculation(calcRows);
                }}
                className="space-y-4"
                noValidate
              >
                <div className="space-y-3">
                  {calcRows.map((row, index) => (
                    <div
                      key={row.rowKey}
                      className="rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-3.5 sm:p-4"
                    >
                      <div className="grid gap-3 md:grid-cols-12 md:items-end">
                        <div className="space-y-1 md:col-span-5">
                          <label
                            htmlFor={`calc-menu-${row.rowKey}`}
                            className="block text-xs font-bold text-[#21201c]"
                          >
                            {calcRows.length > 1 ? `Menu #${index + 1}` : 'Pilih Menu Katering'}
                          </label>
                          <select
                            id={`calc-menu-${row.rowKey}`}
                            value={row.menuId}
                            onChange={(event) => {
                              const nextMenuId = event.target.value;
                              const updated = calcRows.map((item) =>
                                item.rowKey === row.rowKey ? { ...item, menuId: nextMenuId } : item,
                              );
                              setCalcRows(updated);
                              void runCalculation(updated);
                            }}
                            className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                          >
                            {menus.map((menu) => (
                              <option key={menu.id} value={menu.id}>
                                {menu.name}
                                {!menu.hasRecipe ? ' (Belum Ada Resep)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1 md:col-span-6">
                          <label
                            htmlFor={`calc-portions-${row.rowKey}`}
                            className="block text-xs font-bold text-[#21201c]"
                          >
                            Jumlah Porsi (Box)
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              id={`calc-portions-${row.rowKey}`}
                              type="number"
                              min={1}
                              step={1}
                              value={row.portionsInput}
                              onChange={(event) => {
                                const val = event.target.value;
                                setCalcRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, portionsInput: val }
                                      : item,
                                  ),
                                );
                              }}
                              className="min-h-[44px] w-24 rounded-lg border border-[#dad9d6] bg-white px-3 font-mono text-sm font-bold tabular-nums text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                            />
                            {PORTION_PRESETS.map((preset) => {
                              const isSelected = Number(row.portionsInput) === preset;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    const updated = calcRows.map((item) =>
                                      item.rowKey === row.rowKey
                                        ? { ...item, portionsInput: String(preset) }
                                        : item,
                                    );
                                    setCalcRows(updated);
                                    void runCalculation(updated);
                                  }}
                                  className={cn(
                                    'min-h-[44px] rounded-lg border px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]',
                                    isSelected
                                      ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c]'
                                      : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                                  )}
                                >
                                  {preset} Box
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {calcRows.length > 1 ? (
                          <div className="flex justify-end md:col-span-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-[44px] w-[44px] text-[#b91c1c] hover:bg-[#fef2f2]"
                              aria-label={`Hapus baris menu ke-${index + 1}`}
                              onClick={() => {
                                const updated = calcRows.filter(
                                  (item) => item.rowKey !== row.rowKey,
                                );
                                setCalcRows(updated);
                                void runCalculation(updated);
                              }}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px] gap-1.5"
                    onClick={() => {
                      const selectedIds = new Set(calcRows.map((row) => row.menuId));
                      const nextMenu =
                        menus.find(
                          (menu) => menu.isActive && menu.hasRecipe && !selectedIds.has(menu.id),
                        ) ??
                        menus.find((menu) => !selectedIds.has(menu.id)) ??
                        menus[0];
                      if (!nextMenu) return;
                      setCalcRows((prev) => [
                        ...prev,
                        {
                          rowKey: `calc-row-${Date.now()}`,
                          menuId: nextMenu.id,
                          portionsInput: '50',
                        },
                      ]);
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tambah Menu ke Kalkulasi</span>
                  </Button>

                  <Button type="submit" className="min-h-[44px] gap-1.5" disabled={isCalculating}>
                    <Calculator className="h-4 w-4" aria-hidden="true" />
                    <span>{isCalculating ? 'Menghitung...' : 'Hitung Kebutuhan Bahan'}</span>
                  </Button>
                </div>
              </form>

              {calcError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal menghitung kebutuhan bahan baku"
                  detail={calcError}
                  actionLabel="Hitung Ulang"
                  onAction={() => void runCalculation(calcRows)}
                />
              ) : null}

              {/* Explicit warning when backend returns recipe warnings or selected menu has no recipe */}
              {calcResult && calcResult.warnings.length > 0 ? (
                <StatusBanner
                  tone="warning"
                  title="Ada menu yang belum memiliki resep standar"
                  detail={calcResult.warnings
                    .map((w) => (w.menuName ? `${w.menuName}: ${w.message}` : w.message))
                    .join(' · ')}
                />
              ) : !isCalculating && !calcError && selectedMenusWithoutRecipe.length > 0 ? (
                <StatusBanner
                  tone="warning"
                  title="Resep baku belum tersedia untuk menu pilihan"
                  detail={`Menu berikut belum memiliki takaran resep standar: ${selectedMenusWithoutRecipe.map((m) => m.name).join(', ')}. Lengkapi resep terlebih dahulu sebelum menghitung kebutuhan belanja.`}
                />
              ) : null}

              {!isCalculating && !calcError && selectedMenusAwaitingPicConfirmation.length > 0 ? (
                <StatusBanner
                  tone="info"
                  title="Takaran resep belum dicek PIC"
                  detail={`Hasil untuk ${selectedMenusAwaitingPicConfirmation.map((m) => m.name).join(', ')} memakai resep yang belum dicocokkan dengan PIC. Cek ulang takarannya sebelum dipakai untuk belanja.`}
                />
              ) : null}

              {isCalculating ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                  {[1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-24 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef]"
                    />
                  ))}
                </div>
              ) : calcResult ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-[#78350f]">
                    <span className="text-xs font-bold sm:text-sm">
                      Total {calcResult.summary.totalPortions.toLocaleString('id-ID')} Porsi ·{' '}
                      {calcResult.summary.uniqueIngredientsCount} Jenis Bahan Baku
                    </span>
                    {isAdmin ? (
                      <span className="font-mono text-xs font-bold tabular-nums sm:text-sm">
                        Estimasi Nilai Paket: {formatRupiah(estimatedTotalValue)}
                      </span>
                    ) : null}
                  </div>

                  {calcResult.ingredients.length === 0 ? (
                    <div className="rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-5 text-center text-sm text-[#63635e]">
                      Belum ada daftar bahan yang dapat dihitung untuk menu yang dipilih.
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {calcResult.ingredients.map((row) => (
                        <div
                          key={row.ingredientId || row.name}
                          className="rounded-xl border border-[#dad9d6] bg-white p-4 shadow-2xs"
                        >
                          <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                            {row.name}
                          </p>
                          <p className="mt-1 font-mono text-2xl font-bold tabular-nums tracking-tight text-[#21201c]">
                            {formatQuantity(row.displayAmount)} {row.displayUnit}
                          </p>
                          <p className="mt-1 text-xs tabular-nums text-[#63635e]">
                            Takaran dasar: {formatQuantity(row.baseAmount)} {row.baseUnit}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Menu Catalog Section */}
      <section aria-labelledby="judul-katalog-menu" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="judul-katalog-menu" className="text-lg font-bold text-[#21201c] sm:text-xl">
              Daftar Katalog Menu Katering
            </h2>
            <p className="text-xs text-[#63635e]">
              Menampilkan {Math.min(visibleMenuCount, filteredMenus.length)} dari{' '}
              {filteredMenus.length} menu
              {filteredMenus.length !== menus.length
                ? ` (total ${menus.length} terdaftar)`
                : ' terdaftar'}
              .
            </p>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <Card className="border-[#dad9d6] bg-white shadow-2xs">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAppliedSearch(searchInput.trim());
                  setVisibleMenuCount(9);
                }}
                className="flex flex-1 gap-2"
              >
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#63635e]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(event) => {
                      const val = event.target.value;
                      setSearchInput(val);
                      setAppliedSearch(val.trim());
                      setVisibleMenuCount(9);
                    }}
                    placeholder="Cari nama paket menu atau deskripsi..."
                    aria-label="Cari katalog menu"
                    className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white py-2 pl-9 pr-3 text-sm text-[#21201c] placeholder:text-[#63635e] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                  />
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter kategori menu"
                  value={categoryFilter}
                  onChange={(event) => {
                    setCategoryFilter(event.target.value);
                    setVisibleMenuCount(9);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-3 text-xs font-semibold text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                >
                  <option value="ALL">Semua Kategori</option>
                  {MENU_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter status resep"
                  value={recipeFilter}
                  onChange={(event) => {
                    setRecipeFilter(event.target.value as 'ALL' | 'WITH_RECIPE' | 'NO_RECIPE');
                    setVisibleMenuCount(9);
                  }}
                  className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-3 text-xs font-semibold text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                >
                  <option value="ALL">Semua Status Resep</option>
                  <option value="WITH_RECIPE">Sudah Ada Resep</option>
                  <option value="NO_RECIPE">Belum Ada Resep</option>
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        {isLoadingMenus ? (
          <div className="grid gap-4 md:grid-cols-3" aria-busy="true">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-56 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef]"
              />
            ))}
          </div>
        ) : filteredMenus.length === 0 ? (
          <Card className="border-[#dad9d6] bg-white py-10 text-center shadow-2xs">
            <CardContent className="space-y-3">
              <p className="text-sm font-bold text-[#21201c]">
                Tidak ada menu yang sesuai dengan pencarian atau filter.
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setCategoryFilter('ALL');
                  setRecipeFilter('ALL');
                  setVisibleMenuCount(9);
                }}
              >
                Reset Filter
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredMenus.slice(0, visibleMenuCount).map((menu) => (
                <Card
                  key={menu.id}
                  className={cn(
                    'flex flex-col justify-between border-[#dad9d6] bg-white shadow-xs',
                    !menu.isActive && 'opacity-75',
                  )}
                >
                  <CardHeader className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="secondary"
                          className="border-[#dad9d6] bg-[#f1f0ef] text-xs font-semibold text-[#21201c]"
                        >
                          {menu.category}
                        </Badge>
                        {!menu.isActive ? (
                          <Badge
                            variant="outline"
                            className="border-[#dad9d6] bg-[#f9f9f8] text-xs font-semibold text-[#63635e]"
                          >
                            Nonaktif
                          </Badge>
                        ) : null}
                      </div>

                      {!menu.hasRecipe ? (
                        <Badge
                          variant="outline"
                          className="border-[#f59e0b] bg-[#fffbeb] text-xs font-bold text-[#92400e]"
                        >
                          <AlertTriangle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Belum Ada Resep
                        </Badge>
                      ) : menu.isConfirmedByPic ? (
                        <Badge
                          variant="outline"
                          className="border-[#86efac] bg-[#f0fdf4] text-xs font-bold text-[#166534]"
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Dicek PIC
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-[#dad9d6] bg-[#f9f9f8] text-xs font-bold text-[#63635e]"
                        >
                          <Clock className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Menunggu Cek PIC
                        </Badge>
                      )}
                    </div>
                    <CardTitle className="text-lg font-bold text-[#21201c]">{menu.name}</CardTitle>
                    {menu.description?.trim() ? (
                      <CardDescription className="text-sm text-[#63635e]">
                        {menu.description}
                      </CardDescription>
                    ) : null}
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-mono text-lg font-extrabold tabular-nums text-[#9e1b32]">
                        {formatRupiah(menu.price)}{' '}
                        <span className="font-sans text-xs font-normal text-[#63635e]">
                          / porsi
                        </span>
                      </p>
                      {menu.hasRecipe ? (
                        <span className="text-xs font-semibold text-[#166534]">
                          {menu.recipeCount} bahan resep
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        variant={
                          calcRows.some((r) => r.menuId === menu.id) ? 'default' : 'secondary'
                        }
                        className="min-h-[44px] w-full gap-1.5 text-xs font-bold"
                        onClick={() => handleSelectMenuForCalculator(menu)}
                      >
                        <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                        <span>Hitung Bahan Menu Ini</span>
                      </Button>

                      <div className={cn('grid gap-2', isAdmin ? 'grid-cols-2' : 'grid-cols-1')}>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-[44px] gap-1.5 text-xs font-bold"
                          onClick={() => void openRecipeModal(menu)}
                        >
                          <BookOpen className="h-4 w-4" aria-hidden="true" />
                          <span>{isAdmin ? 'Kelola Resep' : 'Lihat Resep'}</span>
                        </Button>

                        {isAdmin ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-[44px] gap-1.5 text-xs font-bold"
                            onClick={() => openEditMenuModal(menu)}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                            <span>Edit Menu</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            {visibleMenuCount < filteredMenus.length ? (
              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px] px-6"
                  onClick={() => setVisibleMenuCount((prev) => prev + 9)}
                >
                  Tampilkan lebih banyak ({filteredMenus.length - visibleMenuCount} menu tersisa)
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Modal: Create / Edit Menu (ADMIN) */}
      {isMenuModalOpen && isAdmin ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="menu-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="menu-modal-title" className="text-base font-bold text-[#21201c]">
                  {editingMenu ? 'Edit Menu Katering' : 'Tambah Menu Baru'}
                </h2>
                <p className="text-xs text-[#63635e]">
                  Harga resmi di sini menjadi acuan otomatis saat pembuatan pesanan baru.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingMenu}
                onClick={() => setIsMenuModalOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup form menu"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveMenu(e)} className="space-y-4 p-5" noValidate>
              {menuSubmitError ? (
                <StatusBanner tone="error" title="Gagal menyimpan menu" detail={menuSubmitError} />
              ) : null}

              <div className="space-y-1.5">
                <label htmlFor="menu-name" className="block text-xs font-bold text-[#21201c]">
                  Nama Menu <span className="text-[#b91c1c]">*</span>
                </label>
                <input
                  id="menu-name"
                  type="text"
                  value={menuForm.name}
                  onChange={(e) => setMenuForm((prev) => ({ ...prev, name: e.target.value }))}
                  disabled={isSavingMenu}
                  placeholder="Contoh: Nasi Box Ayam Goreng Lengkuas"
                  className={cn(
                    'min-h-[44px] w-full rounded-lg border px-3 text-sm text-[#21201c] focus:outline-none focus:ring-2',
                    menuFormErrors.name
                      ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                      : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                  )}
                />
                {menuFormErrors.name ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{menuFormErrors.name}</p>
                ) : null}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="menu-category" className="block text-xs font-bold text-[#21201c]">
                    Kategori <span className="text-[#b91c1c]">*</span>
                  </label>
                  <select
                    id="menu-category"
                    value={menuForm.category}
                    onChange={(e) => setMenuForm((prev) => ({ ...prev, category: e.target.value }))}
                    disabled={isSavingMenu}
                    className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                  >
                    {MENU_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="menu-price" className="block text-xs font-bold text-[#21201c]">
                    Harga Resmi / Porsi (Rp) <span className="text-[#b91c1c]">*</span>
                  </label>
                  <input
                    id="menu-price"
                    type="number"
                    min={1}
                    step={500}
                    value={menuForm.priceInput}
                    onChange={(e) =>
                      setMenuForm((prev) => ({ ...prev, priceInput: e.target.value }))
                    }
                    disabled={isSavingMenu}
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 font-mono text-sm text-[#21201c] focus:outline-none focus:ring-2',
                      menuFormErrors.price
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-[#dad9d6] focus:border-[#fbcc04] focus:ring-[#fbcc04]',
                    )}
                  />
                  {menuFormErrors.price ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{menuFormErrors.price}</p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="menu-desc" className="block text-xs font-bold text-[#21201c]">
                  Deskripsi Isian Paket (Opsional)
                </label>
                <textarea
                  id="menu-desc"
                  rows={3}
                  value={menuForm.description}
                  onChange={(e) =>
                    setMenuForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  disabled={isSavingMenu}
                  placeholder="Contoh: Nasi putih, ayam goreng lengkuas, tahu bacem, lalapan, sambal terasi."
                  className="w-full rounded-lg border border-[#dad9d6] p-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>

              <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium text-[#21201c]">
                <input
                  type="checkbox"
                  checked={menuForm.isActive}
                  onChange={(e) => setMenuForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  disabled={isSavingMenu}
                  className="h-4 w-4 rounded border-[#dad9d6]"
                />
                <span>Menu aktif dan tersedia untuk dipesan</span>
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-[#dad9d6] pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isSavingMenu}
                  onClick={() => setIsMenuModalOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" className="min-h-[44px]" disabled={isSavingMenu}>
                  {isSavingMenu
                    ? 'Menyimpan...'
                    : editingMenu
                      ? 'Simpan Perubahan'
                      : 'Simpan Menu Baru'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Recipe View (STAFF) / Edit (ADMIN) */}
      {recipeModalMenu ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recipe-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="recipe-modal-title" className="text-base font-bold text-[#21201c]">
                  {isAdmin ? 'Kelola Resep Standar' : 'Rincian Resep Standar'} —{' '}
                  {recipeModalMenu.name}
                </h2>
                <p className="text-xs text-[#63635e]">
                  Takaran bahan baku untuk setiap 1 porsi menu.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingRecipe}
                onClick={closeRecipeModal}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup modal resep"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {!recipeLoadError && !isLoadingRecipe && recipeModalMenu.recipeItems.length > 0 ? (
                <div
                  className={cn(
                    'flex flex-col gap-3 rounded-lg border px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
                    recipeModalMenu.isConfirmedByPic
                      ? 'border-[#86efac] bg-[#f0fdf4]'
                      : 'border-[#dad9d6] bg-[#f9f9f8]',
                  )}
                >
                  <div className="flex items-start gap-2">
                    {recipeModalMenu.isConfirmedByPic ? (
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#166534]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Clock
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#63635e]"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <p className="text-sm font-bold text-[#21201c]">
                        {recipeModalMenu.isConfirmedByPic
                          ? 'Takaran sudah dicek PIC'
                          : 'Menunggu konfirmasi PIC'}
                      </p>
                      <p className="text-xs text-[#63635e]">
                        {isAdmin
                          ? 'Tandai setelah takaran dicocokkan dengan PIC. Mengubah resep akan membatalkan tanda ini.'
                          : 'Status ini diatur oleh Pengelola setelah takaran dicocokkan dengan PIC.'}
                      </p>
                    </div>
                  </div>
                  {isAdmin ? (
                    <Button
                      type="button"
                      variant={recipeModalMenu.isConfirmedByPic ? 'outline' : 'default'}
                      className="min-h-[44px] shrink-0 gap-1.5 text-xs font-bold"
                      disabled={isUpdatingConfirmation || isSavingRecipe}
                      onClick={() => void handleToggleConfirmation()}
                    >
                      {isUpdatingConfirmation
                        ? 'Menyimpan...'
                        : recipeModalMenu.isConfirmedByPic
                          ? 'Batalkan Tanda'
                          : 'Tandai Sudah Dicek PIC'}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {confirmationError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal memperbarui status konfirmasi PIC"
                  detail={confirmationError}
                />
              ) : null}

              {recipeLoadError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal memuat detail resep"
                  detail={recipeLoadError}
                  actionLabel="Coba Lagi"
                  onAction={() => void openRecipeModal(recipeModalMenu)}
                />
              ) : isLoadingRecipe ? (
                <div className="space-y-3" aria-busy="true">
                  {[1, 2, 3].map((idx) => (
                    <div key={idx} className="h-14 animate-pulse rounded-lg bg-[#f1f0ef]" />
                  ))}
                </div>
              ) : !isAdmin ? (
                /* Read-only view for STAFF */
                recipeModalMenu.recipeItems.length === 0 ? (
                  <StatusBanner
                    tone="warning"
                    title="Resep standar belum tersedia"
                    detail={`Menu "${recipeModalMenu.name}" belum memiliki daftar takaran bahan baku. Minta Pengelola untuk melengkapinya.`}
                  />
                ) : (
                  <div className="space-y-2.5">
                    {recipeModalMenu.recipeItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-4 py-3 text-sm"
                      >
                        <div>
                          <p className="font-bold text-[#21201c]">{item.name}</p>
                          {item.notes ? (
                            <p className="text-xs text-[#63635e]">{item.notes}</p>
                          ) : null}
                        </div>
                        <div className="text-right font-mono text-sm font-bold tabular-nums text-[#9e1b32]">
                          {formatQuantity(item.quantityPerPortion)} {item.baseUnit} / porsi
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                /* Editable recipe form for ADMIN */
                <form onSubmit={(e) => void handleSaveRecipe(e)} className="space-y-4" noValidate>
                  {recipeSubmitError ? (
                    <StatusBanner
                      tone="error"
                      title="Gagal menyimpan resep"
                      detail={recipeSubmitError}
                    />
                  ) : null}

                  <div className="space-y-3">
                    {recipeRows.map((row, idx) => (
                      <div
                        key={row.rowKey}
                        className="space-y-3 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#63635e]">Bahan #{idx + 1}</span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-[44px] gap-1 text-xs font-bold text-[#b91c1c] hover:bg-[#fef2f2]"
                            disabled={isSavingRecipe}
                            onClick={() =>
                              setRecipeRows((prev) =>
                                prev.filter((item) => item.rowKey !== row.rowKey),
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </Button>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label
                              htmlFor={`ing-name-${row.rowKey}`}
                              className="block text-xs font-bold text-[#21201c]"
                            >
                              Nama Bahan Baku <span className="text-[#b91c1c]">*</span>
                            </label>
                            <input
                              id={`ing-name-${row.rowKey}`}
                              type="text"
                              value={row.name}
                              disabled={isSavingRecipe}
                              placeholder="Contoh: Beras Putih"
                              onChange={(e) =>
                                setRecipeRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, name: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label
                                htmlFor={`ing-qty-${row.rowKey}`}
                                className="block text-xs font-bold text-[#21201c]"
                              >
                                Takaran / Porsi <span className="text-[#b91c1c]">*</span>
                              </label>
                              <input
                                id={`ing-qty-${row.rowKey}`}
                                type="number"
                                step="any"
                                min={0.01}
                                value={row.quantityInput}
                                disabled={isSavingRecipe}
                                placeholder="150"
                                onChange={(e) =>
                                  setRecipeRows((prev) =>
                                    prev.map((item) =>
                                      item.rowKey === row.rowKey
                                        ? { ...item, quantityInput: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 font-mono text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label
                                htmlFor={`ing-unit-${row.rowKey}`}
                                className="block text-xs font-bold text-[#21201c]"
                              >
                                Satuan Dasar
                              </label>
                              <select
                                id={`ing-unit-${row.rowKey}`}
                                value={row.baseUnit}
                                disabled={isSavingRecipe}
                                onChange={(e) => {
                                  const nextUnit = e.target.value;
                                  setRecipeRows((prev) =>
                                    prev.map((item) => {
                                      if (item.rowKey !== row.rowKey) return item;
                                      const suggestedShopping =
                                        nextUnit === 'gram'
                                          ? 'kg'
                                          : nextUnit === 'ml'
                                            ? 'liter'
                                            : '';
                                      const suggestedFactor =
                                        nextUnit === 'gram' || nextUnit === 'ml' ? '1000' : '';
                                      return {
                                        ...item,
                                        baseUnit: nextUnit,
                                        shoppingUnit: suggestedShopping,
                                        conversionFactorInput: suggestedFactor,
                                      };
                                    }),
                                  );
                                }}
                                className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-2.5 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                              >
                                {BASE_UNIT_OPTIONS.map((unit) => (
                                  <option key={unit} value={unit}>
                                    {unit}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="space-y-1">
                            <label
                              htmlFor={`ing-shop-${row.rowKey}`}
                              className="block text-xs font-semibold text-[#4b4943]"
                            >
                              Satuan Belanja (Opsional)
                            </label>
                            <select
                              id={`ing-shop-${row.rowKey}`}
                              value={row.shoppingUnit}
                              disabled={isSavingRecipe}
                              onChange={(e) =>
                                setRecipeRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, shoppingUnit: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-2.5 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                            >
                              <option value="">Sama dgn dasar</option>
                              {SHOPPING_UNIT_OPTIONS.map((unit) => (
                                <option key={unit} value={unit}>
                                  {unit}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`ing-conv-${row.rowKey}`}
                              className="block text-xs font-semibold text-[#4b4943]"
                            >
                              Faktor Konversi
                            </label>
                            <input
                              id={`ing-conv-${row.rowKey}`}
                              type="number"
                              min={1}
                              step={1}
                              value={row.conversionFactorInput}
                              disabled={isSavingRecipe || !row.shoppingUnit}
                              placeholder="1000"
                              onChange={(e) =>
                                setRecipeRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, conversionFactorInput: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 font-mono text-sm text-[#21201c] disabled:bg-[#f1f0ef] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`ing-notes-${row.rowKey}`}
                              className="block text-xs font-semibold text-[#4b4943]"
                            >
                              Catatan (Opsional)
                            </label>
                            <input
                              id={`ing-notes-${row.rowKey}`}
                              type="text"
                              value={row.notes}
                              disabled={isSavingRecipe}
                              placeholder="Mis. potong 8"
                              onChange={(e) =>
                                setRecipeRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, notes: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px] w-full gap-1.5"
                    disabled={isSavingRecipe}
                    onClick={() =>
                      setRecipeRows((prev) => [...prev, createEmptyRecipeRow(prev.length)])
                    }
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tambah Bahan Baku</span>
                  </Button>

                  <div className="flex flex-col-reverse gap-2 border-t border-[#dad9d6] pt-3 sm:flex-row sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={isSavingRecipe}
                      onClick={() => setRecipeModalMenu(null)}
                    >
                      Batal
                    </Button>
                    <Button type="submit" className="min-h-[44px]" disabled={isSavingRecipe}>
                      {isSavingRecipe ? 'Menyimpan Resep...' : 'Simpan Resep Standar'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function MenuPage() {
  return (
    <React.Suspense
      fallback={
        <StatusBanner
          tone="loading"
          title="Memuat katalog menu..."
          detail="Menyiapkan daftar paket katering dan kalkulator bahan."
        />
      }
    >
      <MenuCatalogAndCalculatorContent />
    </React.Suspense>
  );
}
