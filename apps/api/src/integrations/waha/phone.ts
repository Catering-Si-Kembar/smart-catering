const MIN_E164_DIGITS = 10;
const MAX_E164_DIGITS = 15;
const ALLOWED_PHONE_JID_DOMAINS = new Set(['c.us', 's.whatsapp.net']);
const WHATSAPP_LID_PATTERN = /^(\d{5,32})@lid$/;
const WAHA_SESSION_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const CONTAINS_LETTER_PATTERN = /[a-z]/i;

export type ParsedWhatsappSenderIdentity =
  | {
      readonly kind: 'phone';
      readonly normalizedPhone: string;
      readonly chatId: string;
    }
  | {
      readonly kind: 'lid';
      readonly lid: string;
      readonly chatId: string;
    }
  | {
      readonly kind: 'invalid';
    };

export function isValidWahaSession(rawSession: string | null | undefined): boolean {
  if (typeof rawSession !== 'string') {
    return false;
  }
  return WAHA_SESSION_PATTERN.test(rawSession.trim());
}

export function normalizeWhatsappLid(rawInput: string | null | undefined): string | null {
  if (typeof rawInput !== 'string') {
    return null;
  }

  const trimmed = rawInput.trim().toLowerCase();
  if (!WHATSAPP_LID_PATTERN.test(trimmed)) {
    return null;
  }

  return trimmed;
}

export function isWhatsappLid(rawInput: string | null | undefined): boolean {
  return normalizeWhatsappLid(rawInput) !== null;
}

export function normalizeWhatsappNumber(rawInput: string | null | undefined): string | null {
  if (typeof rawInput !== 'string') {
    return null;
  }

  const trimmed = rawInput.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }

  let phoneCandidate = trimmed;
  if (trimmed.includes('@')) {
    const parts = trimmed.split('@');
    if (parts.length !== 2) {
      return null;
    }
    const [localPart, domain] = parts;
    if (!localPart || !domain || !ALLOWED_PHONE_JID_DOMAINS.has(domain)) {
      return null;
    }
    phoneCandidate = localPart;
  }

  if (CONTAINS_LETTER_PATTERN.test(phoneCandidate)) {
    return null;
  }

  let digits = phoneCandidate.replace(/\D/g, '');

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

export function parseWhatsappSenderIdentity(
  rawInput: string | null | undefined,
): ParsedWhatsappSenderIdentity {
  const lid = normalizeWhatsappLid(rawInput);
  if (lid) {
    return {
      kind: 'lid',
      lid,
      chatId: lid,
    };
  }

  const normalizedPhone = normalizeWhatsappNumber(rawInput);
  if (normalizedPhone) {
    return {
      kind: 'phone',
      normalizedPhone,
      chatId: `${normalizedPhone}@c.us`,
    };
  }

  return { kind: 'invalid' };
}

export function toWahaChatId(rawOrNormalizedTarget: string): string | null {
  const lid = normalizeWhatsappLid(rawOrNormalizedTarget);
  if (lid) {
    return lid;
  }

  const normalized = normalizeWhatsappNumber(rawOrNormalizedTarget);
  if (!normalized) {
    return null;
  }
  return `${normalized}@c.us`;
}

export function maskPhoneForLog(rawOrNormalizedIdentity: string | null | undefined): string {
  const lid = normalizeWhatsappLid(rawOrNormalizedIdentity);
  if (lid) {
    const localDigits = lid.split('@')[0] ?? '';
    return `lid:****${localDigits.slice(-4)}`;
  }

  const normalized = normalizeWhatsappNumber(rawOrNormalizedIdentity);
  if (!normalized) {
    return 'redacted';
  }
  if (normalized.length <= 6) {
    return `${normalized.slice(0, 2)}****`;
  }
  return `${normalized.slice(0, 4)}****${normalized.slice(-4)}`;
}
