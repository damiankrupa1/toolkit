import { randomBytes } from 'node:crypto';

/** A random secret from the operating system's CSPRNG, hex encoded (`2 * bytes` characters). */
export function generateSecret(bytes: number): string {
  if (!Number.isInteger(bytes) || bytes < 16) {
    throw new RangeError('A secret needs at least 16 random bytes');
  }
  return randomBytes(bytes).toString('hex');
}
