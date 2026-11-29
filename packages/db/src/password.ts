import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHashHex] = parts;
  if (!salt || !expectedHashHex) return false;
  const actualHash = scryptSync(password, salt, 64);
  const expectedHash = Buffer.from(expectedHashHex, 'hex');
  if (actualHash.length !== expectedHash.length) {
    return false;
  }
  return timingSafeEqual(actualHash, expectedHash);
}
