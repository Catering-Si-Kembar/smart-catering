'use client';

import { CheckCircle2, HelpCircle, ShieldCheck, XCircle } from 'lucide-react';
import type {
  AgentStatus,
  ChatPendingConfirmationSummary,
  IntentLabel,
  SpecializedAgentId,
} from '@smart-catering/types';
import { formatAgentLabel, formatIntentLabel } from '@/lib/api/chat';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface ChatV2StatusBadgesProps {
  readonly agentId?: SpecializedAgentId | null | undefined;
  readonly intent?: IntentLabel | null | undefined;
  readonly status?: AgentStatus | null | undefined;
  readonly needsClarification?: boolean | undefined;
}

export function ChatV2StatusBadges({
  agentId,
  intent,
  status,
  needsClarification,
}: ChatV2StatusBadgesProps) {
  const agentLabel = formatAgentLabel(agentId);
  const intentLabel = formatIntentLabel(intent);
  const showClarification = needsClarification === true || status === 'clarification';
  const showAccessDenied = status === 'access_denied';

  if (!agentLabel && !intentLabel && !showClarification && !showAccessDenied) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {agentLabel ? (
        <Badge
          variant="outline"
          className="border-[#991b1b]/25 bg-[#fef3c7]/70 text-[11px] font-semibold text-[#78350f]"
        >
          {agentLabel}
        </Badge>
      ) : null}

      {intentLabel ? (
        <Badge
          variant="outline"
          className="border-[#dfdcd5] bg-white text-[11px] font-semibold text-[#57534e]"
        >
          {intentLabel}
        </Badge>
      ) : null}

      {showClarification ? (
        <Badge
          variant="outline"
          className="gap-1 border-[#f59e0b]/60 bg-[#fef3c7] text-[11px] font-semibold text-[#78350f]"
        >
          <HelpCircle className="h-3 w-3" aria-hidden="true" />
          Perlu Konfirmasi
        </Badge>
      ) : null}

      {showAccessDenied ? (
        <Badge
          variant="outline"
          className="border-[#b91c1c]/30 bg-red-50 text-[11px] font-semibold text-[#991b1b]"
        >
          Akses Terbatas
        </Badge>
      ) : null}
    </div>
  );
}

const CATEGORY_LABELS_ID: Readonly<Record<string, string>> = {
  FOOD_QUALITY: 'Kualitas & Keamanan Makanan',
  DELIVERY: 'Pengiriman & Kelengkapan Pesanan',
  PAYMENT: 'Pembayaran & Tagihan',
  GENERAL: 'Keluhan Umum Layanan',
};

export interface ChatPendingConfirmationCardProps {
  readonly confirmation: ChatPendingConfirmationSummary;
  readonly disabled: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ChatPendingConfirmationCard({
  confirmation,
  disabled,
  onConfirm,
  onCancel,
}: ChatPendingConfirmationCardProps) {
  const categoryLabel = confirmation.category
    ? (CATEGORY_LABELS_ID[confirmation.category] ?? confirmation.category)
    : null;

  return (
    <div
      role="region"
      aria-label="Konfirmasi tindakan asisten"
      className="mt-3 rounded-xl border border-[#f59e0b]/60 bg-[#fef3c7]/60 p-3.5 text-[#1c1917]"
    >
      <div className="flex items-center gap-2 text-xs font-bold text-[#78350f]">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Menunggu Konfirmasi Anda</span>
      </div>

      <dl className="mt-2 space-y-1 text-xs text-[#1c1917]">
        {categoryLabel ? (
          <div className="flex flex-wrap gap-1.5">
            <dt className="font-semibold text-[#57534e]">Kategori:</dt>
            <dd className="font-medium">{categoryLabel}</dd>
          </div>
        ) : null}
        {confirmation.orderNumber ? (
          <div className="flex flex-wrap gap-1.5">
            <dt className="font-semibold text-[#57534e]">Nomor Pesanan:</dt>
            <dd className="font-semibold">{confirmation.orderNumber}</dd>
          </div>
        ) : null}
        {confirmation.summary ? (
          <div className="flex flex-wrap gap-1.5">
            <dt className="font-semibold text-[#57534e]">Ringkasan:</dt>
            <dd className="break-words">{confirmation.summary}</dd>
          </div>
        ) : null}
        {confirmation.expiresAt ? (
          <div className="flex flex-wrap gap-1.5">
            <dt className="font-semibold text-[#57534e]">Berlaku hingga:</dt>
            <dd className="font-medium">{formatTanggalWaktuIndonesia(confirmation.expiresAt)}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className="min-h-[44px] gap-1.5 bg-[#991b1b] text-sm font-semibold text-white hover:bg-[#7f1d1d]"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Ya, konfirmasi</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={onCancel}
          className="min-h-[44px] gap-1.5 border-[#dfdcd5] bg-white text-sm font-semibold text-[#1c1917] hover:bg-[#f3f1ed]"
        >
          <XCircle className="h-4 w-4" aria-hidden="true" />
          <span>Batal</span>
        </Button>
      </div>
    </div>
  );
}
