import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';

const KEYLEN = 64;

export function hashPassword(plain) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(plain), salt, KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(plain, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const calc = scryptSync(String(plain), parts[1], KEYLEN);
  const want = Buffer.from(parts[2], 'hex');
  if (want.length !== calc.length) return false;
  return timingSafeEqual(calc, want);
}

export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function newId(prefix) {
  return `${prefix}-${randomUUID()}`;
}

export function newCenterCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = randomBytes(6);
  for (let i = 0; i < 6; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function newPassword(len = 20) {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out + '!7aZ';
}
