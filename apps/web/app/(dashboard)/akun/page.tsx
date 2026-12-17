'use client';

import * as React from 'react';
import type { ApiSuccess, PublicUser, UserRole } from '@smart-catering/types';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiClient, formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { useSession } from '@/components/shell/session-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9]{8,20}$/;

interface CreateUserFormState {
  username: string;
  name: string;
  password: string;
  role: UserRole;
  whatsappNumber: string;
  isActive: boolean;
}

const INITIAL_FORM_STATE: CreateUserFormState = {
  username: '',
  name: '',
  password: '',
  role: 'STAFF',
  whatsappNumber: '',
  isActive: true,
};

function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '-';
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export default function AccountsPage() {
  const { role: currentRole, user: currentUser } = useSession();

  const [users, setUsers] = React.useState<readonly PublicUser[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalUsers, setTotalUsers] = React.useState(0);
  const [allowlistCount, setAllowlistCount] = React.useState<number | null>(null);
  const [roleFilter, setRoleFilter] = React.useState<'ALL' | UserRole>('ALL');
  const [activeFilter, setActiveFilter] = React.useState<'ALL' | 'true' | 'false'>('ALL');
  const [whatsappFilter, setWhatsappFilter] = React.useState<'ALL' | 'true' | 'false'>('ALL');
  const [searchInput, setSearchInput] = React.useState('');
  const [appliedSearch, setAppliedSearch] = React.useState('');

  const [isLoading, setIsLoading] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: 'success' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [formState, setFormState] = React.useState<CreateUserFormState>(INITIAL_FORM_STATE);
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const [editingUser, setEditingUser] = React.useState<PublicUser | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editRole, setEditRole] = React.useState<UserRole>('STAFF');
  const [editWhatsapp, setEditWhatsapp] = React.useState('');
  const [editIsActive, setEditIsActive] = React.useState(true);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = React.useState(false);

  const [confirmAction, setConfirmAction] = React.useState<{
    type: 'unlink' | 'toggleActive';
    target: PublicUser;
  } | null>(null);
  const [isRunningAction, setIsRunningAction] = React.useState(false);

  const triggerReload = React.useCallback(() => {
    setIsLoading(true);
    setListError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  React.useEffect(() => {
    if (currentRole !== 'ADMIN') {
      return;
    }

    let cancelled = false;

    async function loadUsers() {
      try {
        const params: Record<string, string | number> = {
          page,
          limit: 10,
        };
        if (roleFilter !== 'ALL') {
          params.role = roleFilter;
        }
        if (activeFilter !== 'ALL') {
          params.isActive = activeFilter;
        }
        if (whatsappFilter !== 'ALL') {
          params.hasWhatsapp = whatsappFilter;
        }
        if (appliedSearch) {
          params.search = appliedSearch;
        }

        const [response, allowlistResponse] = await Promise.all([
          apiClient.get<ApiSuccess<PublicUser[]>>('/v1/auth/users', {
            params,
          }),
          apiClient
            .get<ApiSuccess<PublicUser[]>>('/v1/auth/users', {
              params: { page: 1, limit: 1, isActive: 'true', hasWhatsapp: 'true' },
            })
            .catch(() => null),
        ]);
        if (cancelled) {
          return;
        }
        setUsers(response.data.data);
        const pagination = response.data.meta.pagination;
        setTotalPages(pagination?.totalPages ?? 1);
        setTotalUsers(pagination?.total ?? response.data.data.length);
        if (allowlistResponse) {
          setAllowlistCount(
            allowlistResponse.data.meta.pagination?.total ?? allowlistResponse.data.data.length,
          );
        }
        setListError(null);
      } catch (error) {
        if (cancelled) {
          return;
        }
        const problem = normalizeApiError(error, '/api/v1/auth/users');
        setListError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadUsers();

    return () => {
      cancelled = true;
    };
  }, [activeFilter, appliedSearch, currentRole, page, reloadTick, roleFilter, whatsappFilter]);

  const openEditModal = (target: PublicUser) => {
    setEditingUser(target);
    setEditName(target.name);
    setEditRole(target.role);
    setEditWhatsapp(target.whatsappNumber ?? '');
    setEditIsActive(target.isActive);
    setEditError(null);
  };

  const handleSaveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingUser || isSavingEdit) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('Nama lengkap wajib diisi.');
      return;
    }
    const trimmedWa = editWhatsapp.trim();
    if (trimmedWa && !/^\+?[0-9]{8,20}$/.test(trimmedWa)) {
      setEditError('Format nomor WhatsApp tidak valid (8–20 digit, mis. 081234567890).');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    try {
      const response = await apiClient.patch<ApiSuccess<PublicUser>>(
        `/v1/auth/users/${editingUser.id}`,
        {
          name: trimmedName,
          role: editRole,
          whatsappNumber: trimmedWa || null,
          isActive: editIsActive,
        },
      );
      const updated = response.data.data;
      setFeedback({
        tone: 'success',
        title: 'Akun berhasil diperbarui',
        detail: `Perubahan untuk ${updated.name} telah disimpan dan langsung berlaku.`,
      });
      setEditingUser(null);
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/auth/users/${editingUser.id}`);
      setEditError(formatProblemMessageId(problem));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction || isRunningAction) return;
    setIsRunningAction(true);
    try {
      const payload =
        confirmAction.type === 'unlink'
          ? { whatsappNumber: null }
          : { isActive: !confirmAction.target.isActive };
      const response = await apiClient.patch<ApiSuccess<PublicUser>>(
        `/v1/auth/users/${confirmAction.target.id}`,
        payload,
      );
      const updated = response.data.data;
      setFeedback({
        tone: 'success',
        title:
          confirmAction.type === 'unlink'
            ? 'Nomor WhatsApp dicabut'
            : updated.isActive
              ? 'Akun diaktifkan kembali'
              : 'Akun dinonaktifkan',
        detail:
          confirmAction.type === 'unlink'
            ? `${updated.name} tidak lagi terhubung ke chatbot WhatsApp Internal.`
            : `Status akun ${updated.name} berhasil diperbarui.`,
      });
      setConfirmAction(null);
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/auth/users/${confirmAction.target.id}`);
      setFeedback({
        tone: 'error',
        title: 'Gagal memproses aksi akun',
        detail: formatProblemMessageId(problem),
      });
      setConfirmAction(null);
    } finally {
      setIsRunningAction(false);
    }
  };

  React.useEffect(() => {
    if (!isCreateOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        setIsCreateOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCreateOpen, isSubmitting]);

  React.useEffect(() => {
    if (!editingUser) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingEdit) {
        setEditingUser(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingUser, isSavingEdit]);

  React.useEffect(() => {
    if (!confirmAction) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isRunningAction) {
        setConfirmAction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmAction, isRunningAction]);

  if (currentRole !== 'ADMIN') {
    return <RestrictedNotice featureName="Manajemen Akun Staf" />;
  }

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setListError(null);
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleCreateUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: Record<string, string> = {};
    const trimmedUsername = formState.username.trim();
    const trimmedName = formState.name.trim();
    const trimmedWhatsapp = formState.whatsappNumber.trim();

    if (trimmedUsername.length < 3 || trimmedUsername.length > 64) {
      errors.username = 'Nama pengguna harus 3 sampai 64 karakter.';
    } else if (!USERNAME_PATTERN.test(trimmedUsername)) {
      errors.username =
        'Hanya boleh huruf, angka, titik (.), garis bawah (_), atau tanda hubung (-).';
    }

    if (!trimmedName) {
      errors.name = 'Nama lengkap wajib diisi.';
    } else if (trimmedName.length > 120) {
      errors.name = 'Nama lengkap maksimal 120 karakter.';
    }

    if (formState.password.length < 8) {
      errors.password = 'Kata sandi minimal 8 karakter.';
    }

    if (trimmedWhatsapp && !WHATSAPP_PATTERN.test(trimmedWhatsapp)) {
      errors.whatsappNumber = 'Nomor WhatsApp harus 8–20 digit angka (boleh diawali +).';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const response = await apiClient.post<ApiSuccess<PublicUser>>('/v1/auth/users', {
        username: trimmedUsername,
        name: trimmedName,
        password: formState.password,
        role: formState.role,
        whatsappNumber: trimmedWhatsapp ? trimmedWhatsapp : null,
        isActive: formState.isActive,
      });

      const created = response.data.data;
      setIsCreateOpen(false);
      setFormState(INITIAL_FORM_STATE);
      setShowPassword(false);
      setFeedback({
        tone: 'success',
        title: 'Akun staf berhasil dibuat',
        detail: `Akun @${created.username} (${created.role}) atas nama ${created.name} siap digunakan untuk masuk.`,
      });
      setPage(1);
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/auth/users');
      setSubmitError(formatProblemMessageId(problem));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Manajemen Akun Staf
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
            Khusus Pengelola (ADMIN). Kelola daftar akun operasional dan buat akun staf baru.
          </p>
        </div>

        <Button
          type="button"
          className="min-h-[44px] gap-2 self-start sm:self-auto"
          onClick={() => {
            setFormState(INITIAL_FORM_STATE);
            setFormErrors({});
            setSubmitError(null);
            setShowPassword(false);
            setIsCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Tambah Akun Staf</span>
        </Button>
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

      {/* Ringkasan Allowlist WhatsApp Internal */}
      <Card className="border-border bg-white shadow-2xs">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Allowlist WhatsApp Internal
            </p>
            <p className="text-sm font-semibold text-foreground">
              {allowlistCount === null
                ? 'Memuat jumlah akun terhubung...'
                : `${allowlistCount} akun aktif terhubung ke chatbot WhatsApp Internal`}
            </p>
            <p className="text-xs text-muted-foreground">
              Hanya akun berstatus Aktif yang nomor WhatsApp-nya terhubung yang mendapatkan akses
              chatbot WA Internal (berlaku seketika).
            </p>
          </div>
          <Badge
            variant="outline"
            className="w-fit shrink-0 border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
          >
            {allowlistCount === null ? '...' : `${allowlistCount} Aktif di WA`}
          </Badge>
        </CardContent>
      </Card>

      {/* Filter & Search Bar */}
      <Card className="border-border bg-white shadow-2xs">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Cari nama atau username staf..."
                  aria-label="Cari akun staf"
                  className="min-h-[44px] w-full rounded-lg border border-border bg-white py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
              </div>
              <Button type="submit" variant="outline" className="min-h-[44px] shrink-0">
                Cari
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter peran akun"
                value={roleFilter}
                onChange={(event) => {
                  setIsLoading(true);
                  setListError(null);
                  setPage(1);
                  setRoleFilter(event.target.value as 'ALL' | UserRole);
                }}
                className="min-h-[44px] rounded-lg border border-border bg-white px-3 text-xs font-semibold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
              >
                <option value="ALL">Semua Peran</option>
                <option value="ADMIN">Pengelola (ADMIN)</option>
                <option value="STAFF">Staf Dapur (STAFF)</option>
              </select>

              <select
                aria-label="Filter status aktif"
                value={activeFilter}
                onChange={(event) => {
                  setIsLoading(true);
                  setListError(null);
                  setPage(1);
                  setActiveFilter(event.target.value as 'ALL' | 'true' | 'false');
                }}
                className="min-h-[44px] rounded-lg border border-border bg-white px-3 text-xs font-semibold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
              >
                <option value="ALL">Semua Status</option>
                <option value="true">Aktif</option>
                <option value="false">Nonaktif</option>
              </select>

              <select
                aria-label="Filter allowlist WhatsApp"
                value={whatsappFilter}
                onChange={(event) => {
                  setIsLoading(true);
                  setListError(null);
                  setPage(1);
                  setWhatsappFilter(event.target.value as 'ALL' | 'true' | 'false');
                }}
                className="min-h-[44px] rounded-lg border border-border bg-white px-3 text-xs font-semibold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
              >
                <option value="ALL">Semua WA</option>
                <option value="true">Terhubung WA</option>
                <option value="false">Belum Terhubung WA</option>
              </select>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-[44px] w-[44px]"
                aria-label="Muat ulang daftar akun"
                onClick={triggerReload}
                disabled={isLoading}
              >
                <RefreshCw
                  className={cn('h-4 w-4', isLoading && 'animate-spin')}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {listError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat daftar akun"
          detail={listError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-xl border border-border bg-[#f1f0ef] p-4"
            />
          ))}
        </div>
      ) : users.length === 0 ? (
        <Card className="border-border bg-white py-10 text-center">
          <CardContent className="space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f1f0ef] text-muted-foreground">
              <Users className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-bold text-foreground">
              Tidak ada akun yang sesuai dengan filter pencarian.
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => {
                setIsLoading(true);
                setListError(null);
                setRoleFilter('ALL');
                setActiveFilter('ALL');
                setWhatsappFilter('ALL');
                setSearchInput('');
                setAppliedSearch('');
                setPage(1);
              }}
            >
              Reset Filter
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {/* Desktop Table */}
          <Card className="hidden overflow-hidden border-border bg-white shadow-2xs md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-border bg-[#f9f9f8] text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Nama & Username</th>
                    <th className="px-4 py-3">Peran</th>
                    <th className="px-4 py-3">WhatsApp</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Terdaftar</th>
                    <th className="px-4 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dad9d6]">
                  {users.map((item) => (
                    <tr key={item.id} className="hover:bg-[#f9f9f8]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-foreground">{item.name}</span>
                          {item.id === currentUser.id ? (
                            <Badge variant="secondary" className="text-xs">
                              Anda
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-xs text-muted-foreground">@{item.username}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold',
                            item.role === 'ADMIN'
                              ? 'bg-primary text-white'
                              : 'border border-border bg-muted text-foreground',
                          )}
                        >
                          {item.role === 'ADMIN' ? (
                            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {item.role === 'ADMIN' ? 'Pengelola (ADMIN)' : 'Staf Dapur (STAFF)'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-foreground">
                        <div>{item.whatsappNumber ?? '-'}</div>
                        <Badge
                          variant="outline"
                          className={cn(
                            'mt-1 text-[10px] font-semibold',
                            !item.isActive
                              ? 'border-red-200 bg-red-50 text-red-800'
                              : item.whatsappNumber
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-amber-200 bg-amber-50 text-amber-800',
                          )}
                        >
                          {!item.isActive
                            ? 'Akses Dicabut'
                            : item.whatsappNumber
                              ? 'WA Internal Aktif'
                              : 'Belum Terhubung WA'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold',
                            item.isActive
                              ? 'bg-[#ecfdf5] text-[#166534]'
                              : 'bg-[#f1f0ef] text-muted-foreground',
                          )}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {item.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-muted-foreground">
                        {formatShortDate(item.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-[44px] px-2.5 text-xs"
                            onClick={() => openEditModal(item)}
                          >
                            Edit / Atur WA
                          </Button>
                          {item.whatsappNumber ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] border-red-200 px-2.5 text-xs text-red-700 hover:bg-red-50"
                              onClick={() => setConfirmAction({ type: 'unlink', target: item })}
                            >
                              Cabut WA
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={item.id === currentUser.id}
                            title={
                              item.id === currentUser.id
                                ? 'Anda tidak dapat menonaktifkan akun sendiri'
                                : undefined
                            }
                            className={cn(
                              'min-h-[44px] px-2.5 text-xs',
                              item.isActive
                                ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50',
                            )}
                            onClick={() => setConfirmAction({ type: 'toggleActive', target: item })}
                          >
                            {item.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Card List (390px friendly) */}
          <div className="space-y-3 md:hidden">
            {users.map((item) => (
              <Card key={item.id} className="border-border bg-white shadow-2xs">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-base font-bold text-foreground">{item.name}</p>
                        {item.id === currentUser.id ? (
                          <Badge variant="secondary" className="shrink-0 text-xs">
                            Anda
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">@{item.username}</p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold',
                        item.isActive
                          ? 'bg-[#ecfdf5] text-[#166534]'
                          : 'bg-[#f1f0ef] text-muted-foreground',
                      )}
                    >
                      {item.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 font-bold',
                        item.role === 'ADMIN'
                          ? 'bg-primary text-white'
                          : 'border border-border bg-muted text-foreground',
                      )}
                    >
                      {item.role === 'ADMIN' ? 'Pengelola (ADMIN)' : 'Staf Dapur (STAFF)'}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-muted-foreground">
                        {item.whatsappNumber ?? 'Tanpa WA'}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[10px] font-semibold',
                          !item.isActive
                            ? 'border-red-200 bg-red-50 text-red-800'
                            : item.whatsappNumber
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800',
                        )}
                      >
                        {!item.isActive
                          ? 'Akses Dicabut'
                          : item.whatsappNumber
                            ? 'WA Internal Aktif'
                            : 'Belum Terhubung WA'}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-[44px] flex-1 text-xs"
                      onClick={() => openEditModal(item)}
                    >
                      Edit / Atur WA
                    </Button>
                    {item.whatsappNumber ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-[44px] border-red-200 px-3 text-xs text-red-700 hover:bg-red-50"
                        onClick={() => setConfirmAction({ type: 'unlink', target: item })}
                      >
                        Cabut WA
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={item.id === currentUser.id}
                      className={cn(
                        'min-h-[44px] px-3 text-xs',
                        item.isActive
                          ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                          : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50',
                      )}
                      onClick={() => setConfirmAction({ type: 'toggleActive', target: item })}
                    >
                      {item.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 ? (
            <div className="flex flex-col items-center justify-between gap-3 pt-1 sm:flex-row">
              <p className="text-xs font-medium tabular-nums text-muted-foreground">
                Halaman {page} dari {Math.max(1, totalPages)} · Total {totalUsers} akun
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={page <= 1 || isLoading}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={page >= totalPages || isLoading}
                  onClick={() => setPage((prev) => prev + 1)}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Modal: Tambah Akun Staf */}
      {isCreateOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h2 id="create-user-modal-title" className="text-base font-bold text-foreground">
                  Tambah Akun Staf Baru
                </h2>
                <p className="text-xs text-muted-foreground">
                  Akun baru langsung aktif dan dapat digunakan masuk oleh staf terkait.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsCreateOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-muted-foreground hover:bg-[#f1f0ef]"
                aria-label="Tutup form tambah akun"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateUser(e)} className="space-y-4 p-5" noValidate>
              {submitError ? (
                <StatusBanner tone="error" title="Gagal menyimpan akun" detail={submitError} />
              ) : null}

              <div className="space-y-1.5">
                <label htmlFor="new-name" className="block text-xs font-bold text-foreground">
                  Nama Lengkap <span className="text-[#b91c1c]">*</span>
                </label>
                <input
                  id="new-name"
                  type="text"
                  value={formState.name}
                  onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                  disabled={isSubmitting}
                  placeholder="Contoh: Ibu Siti Aminah"
                  className={cn(
                    'min-h-[44px] w-full rounded-lg border px-3 text-sm text-foreground focus:outline-none focus:ring-2',
                    formErrors.name
                      ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                      : 'border-border focus:border-primary focus:ring-primary/25',
                  )}
                />
                {formErrors.name ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{formErrors.name}</p>
                ) : null}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="new-username" className="block text-xs font-bold text-foreground">
                    Username <span className="text-[#b91c1c]">*</span>
                  </label>
                  <input
                    id="new-username"
                    type="text"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={formState.username}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, username: e.target.value }))
                    }
                    disabled={isSubmitting}
                    placeholder="Contoh: staf_dapur_02"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 text-sm text-foreground focus:outline-none focus:ring-2',
                      formErrors.username
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-border focus:border-primary focus:ring-primary/25',
                    )}
                  />
                  {formErrors.username ? (
                    <p className="text-xs font-medium text-[#b91c1c]">{formErrors.username}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="new-role" className="block text-xs font-bold text-foreground">
                    Peran Akun <span className="text-[#b91c1c]">*</span>
                  </label>
                  <select
                    id="new-role"
                    value={formState.role}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, role: e.target.value as UserRole }))
                    }
                    disabled={isSubmitting}
                    className="min-h-[44px] w-full rounded-lg border border-border bg-white px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                  >
                    <option value="STAFF">Staf Dapur (STAFF)</option>
                    <option value="ADMIN">Pengelola (ADMIN)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="new-password" className="block text-xs font-bold text-foreground">
                  Kata Sandi Awal (min. 8 karakter) <span className="text-[#b91c1c]">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={formState.password}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, password: e.target.value }))
                    }
                    disabled={isSubmitting}
                    placeholder="Minimal 8 karakter"
                    className={cn(
                      'min-h-[44px] w-full rounded-lg border px-3 text-sm text-foreground focus:outline-none focus:ring-2',
                      formErrors.password
                        ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                        : 'border-border focus:border-primary focus:ring-primary/25',
                    )}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-[44px] w-[44px] shrink-0"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
                {formErrors.password ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{formErrors.password}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="new-whatsapp" className="block text-xs font-bold text-foreground">
                  Nomor WhatsApp (Opsional)
                </label>
                <input
                  id="new-whatsapp"
                  type="tel"
                  value={formState.whatsappNumber}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                  }
                  disabled={isSubmitting}
                  placeholder="Contoh: 6281234567890"
                  className={cn(
                    'min-h-[44px] w-full rounded-lg border px-3 text-sm text-foreground focus:outline-none focus:ring-2',
                    formErrors.whatsappNumber
                      ? 'border-[#b91c1c] focus:ring-[#b91c1c]'
                      : 'border-border focus:border-primary focus:ring-primary/25',
                  )}
                />
                {formErrors.whatsappNumber ? (
                  <p className="text-xs font-medium text-[#b91c1c]">{formErrors.whatsappNumber}</p>
                ) : null}
              </div>

              <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  disabled={isSubmitting}
                  className="h-4 w-4 rounded border-border"
                />
                <span>Aktifkan akun segera setelah dibuat</span>
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isSubmitting}
                  onClick={() => setIsCreateOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" className="min-h-[44px]" disabled={isSubmitting}>
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Akun Baru'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit User & WhatsApp Allowlist Modal */}
      {editingUser ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl">
            <h2 id="edit-user-title" className="text-lg font-bold text-foreground">
              Edit Akun &amp; Nomor WhatsApp
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">@{editingUser.username}</p>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="mt-4 space-y-4">
              {editError ? (
                <StatusBanner tone="error" title="Gagal menyimpan" detail={editError} />
              ) : null}
              <label className="block space-y-1 text-xs font-semibold text-foreground">
                <span>Nama Lengkap</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-border px-3 text-sm"
                  required
                />
              </label>
              <label className="block space-y-1 text-xs font-semibold text-foreground">
                <span>Role</span>
                <select
                  value={editRole}
                  disabled={editingUser.id === currentUser.id}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="min-h-[44px] w-full rounded-lg border border-border bg-white px-3 text-sm disabled:opacity-60"
                >
                  <option value="STAFF">Staf Dapur (STAFF)</option>
                  <option value="ADMIN">Pengelola (ADMIN)</option>
                </select>
              </label>
              <label className="block space-y-1 text-xs font-semibold text-foreground">
                <span>Nomor WhatsApp (kosongkan untuk cabut)</span>
                <input
                  type="text"
                  value={editWhatsapp}
                  onChange={(e) => setEditWhatsapp(e.target.value)}
                  placeholder="081234567890 atau 6281234567890"
                  className="min-h-[44px] w-full rounded-lg border border-border px-3 text-sm"
                />
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  disabled={editingUser.id === currentUser.id}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[#9e1b32]"
                />
                <span>Akun Aktif</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isSavingEdit}
                  onClick={() => setEditingUser(null)}
                >
                  Batal
                </Button>
                <Button type="submit" className="min-h-[44px]" disabled={isSavingEdit}>
                  {isSavingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Confirm Unlink / Toggle Active Dialog */}
      {confirmAction ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-action-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-xl">
            <h2 id="confirm-action-title" className="text-lg font-bold text-foreground">
              {confirmAction.type === 'unlink'
                ? 'Cabut Nomor WhatsApp?'
                : confirmAction.target.isActive
                  ? 'Nonaktifkan Akun?'
                  : 'Aktifkan Kembali Akun?'}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {confirmAction.type === 'unlink'
                ? `Nomor WhatsApp ${confirmAction.target.name} akan langsung kehilangan akses chatbot WhatsApp Internal.`
                : `Status akun ${confirmAction.target.name} akan diubah dan langsung berlaku.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                disabled={isRunningAction}
                onClick={() => setConfirmAction(null)}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="min-h-[44px]"
                disabled={isRunningAction}
                onClick={() => void handleConfirmAction()}
              >
                {isRunningAction ? 'Memproses...' : 'Ya, Lanjutkan'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
