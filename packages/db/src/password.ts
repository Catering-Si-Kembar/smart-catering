import { scrypt, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const MAX_PASSWORD_BYTES = 1024;
const HEX_REGEX = /^[0-9a-f]+$/i;

function validatePasswordLength(password: string): void {
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new Error(
      `Password length exceeds maximum allowed limit of ${MAX_PASSWORD_BYTES} bytes.`,
    );
  }
}

export function hashPassword(password: string): string {
  validatePasswordLength(password);
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  validatePasswordLength(password);
  const salt = randomBytes(16).toString('hex');
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derivedKey.toString('hex')}`;
}

function parseAndValidateStoredHash(
  password: string,
  storedHash: string,
): { salt: string; expectedHash: Buffer } | null {
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return null;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return null;
  }
  const [, salt, expectedHashHex] = parts;
  if (!salt || !expectedHashHex || !HEX_REGEX.test(salt) || !HEX_REGEX.test(expectedHashHex)) {
    return null;
  }
  const expectedHash = Buffer.from(expectedHashHex, 'hex');
  return { salt, expectedHash };
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parsed = parseAndValidateStoredHash(password, storedHash);
  if (!parsed) return false;
  const actualHash = scryptSync(password, parsed.salt, 64);
  if (actualHash.length !== parsed.expectedHash.length) {
    return false;
  }
  return timingSafeEqual(actualHash, parsed.expectedHash);
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  const parsed = parseAndValidateStoredHash(password, storedHash);
  if (!parsed) return false;
  const actualHash = (await scryptAsync(password, parsed.salt, 64)) as Buffer;
  if (actualHash.length !== parsed.expectedHash.length) {
    return false;
  }
  return timingSafeEqual(actualHash, parsed.expectedHash);
}
