const MIN_E164_DIGITS = 10;
const MAX_E164_DIGITS = 15;

export function normalizeWhatsappNumber(rawInput: string | null | undefined): string | null {
  if (typeof rawInput !== 'string') {
    return null;
  }

  const trimmed = rawInput.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }

  if (
    trimmed.endsWith('@g.us') ||
    trimmed === 'status@broadcast' ||
    trimmed.includes('@broadcast')
  ) {
    return null;
  }

  const withoutDomain = trimmed.includes('@') ? (trimmed.split('@')[0] ?? '') : trimmed;
  let digits = withoutDomain.replace(/\D/g, '');

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }

  if (digits.length < MIN_E164_DIGITS || digits.length > MAX_E164_DIGITS) {
    return null;
  }

  return digits;
}

export function toWahaChatId(rawOrNormalizedPhone: string): string | null {
  const normalized = normalizeWhatsappNumber(rawOrNormalizedPhone);
  if (!normalized) {
    return null;
  }
  return `${normalized}@c.us`;
}

export function maskPhoneForLog(rawOrNormalizedPhone: string | null | undefined): string {
  const normalized = normalizeWhatsappNumber(rawOrNormalizedPhone);
  if (!normalized) {
    return 'redacted';
  }
  if (normalized.length <= 6) {
    return `${normalized.slice(0, 2)}****`;
  }
  return `${normalized.slice(0, 4)}****${normalized.slice(-4)}`;
}
