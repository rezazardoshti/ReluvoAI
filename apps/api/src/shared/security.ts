import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export const token = () => randomBytes(32).toString('hex');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return 'scrypt$131072$8$1$' + salt + '$' + (await derive(password, salt)).toString('hex');
}
export async function verifyPassword(password: string, hash: string) {
  const parts = hash.split('$');
  if (parts.length !== 6 || parts.slice(0, 4).join('$') !== 'scrypt$131072$8$1') return false;
  const expected = Buffer.from(parts[5]!, 'hex');
  const actual = await derive(password, parts[4]!);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export function emailValue(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  )
    throw new BadRequestException('Bitte eine gültige E-Mail-Adresse eingeben.');
  return value.trim().toLowerCase();
}
export function passwordValue(value: unknown, newPassword = false): string {
  if (
    typeof value !== 'string' ||
    value.length > 128 ||
    (typeof value === 'string' && !value.trim()) ||
    value.length < (newPassword ? 12 : 1)
  )
    throw new BadRequestException(
      newPassword
        ? 'Das neue Passwort benötigt 12 bis 128 Zeichen.'
        : 'Bitte das Passwort eingeben.',
    );
  return value;
}
export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Ungültige Eingabe.');
  return value as Record<string, unknown>;
}
export function uuidValue(value: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new BadRequestException('Ungültige Kennung.');
  return value;
}

// Zufälliger Vergleichswert für unbekannte Konten; die Verifikation berechnet weiterhin scrypt.
export function dummyPasswordHash() {
  return (
    'scrypt$131072$8$1$' + randomBytes(16).toString('hex') + '$' + randomBytes(64).toString('hex')
  );
}
