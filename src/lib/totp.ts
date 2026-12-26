// Time-based one-time codes for the admin sign-in (RFC 6238: SHA-1, 6 digits,
// 30 seconds), as authenticator apps expect. Imports nothing but Node's crypto.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = String(text || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret for an authenticator app (160 bits, base32). */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function codeAt(secret: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000;
  return String(n).padStart(6, '0');
}

/**
 * Which 30-second step the code belongs to, or -1 when it is wrong. One step
 * either side of now is accepted, for clocks that are a little off. The caller
 * refuses a step it has already accepted, so a code works once.
 */
export function matchTotp(secret: string, code: string, nowMs = Date.now()): number {
  const given = String(code || '').replace(/\D/g, '');
  if (given.length !== 6 || !secret) return -1;
  const step = Math.floor(nowMs / 30_000);
  for (const c of [step, step - 1, step + 1]) {
    const want = Buffer.from(codeAt(secret, c));
    if (timingSafeEqual(want, Buffer.from(given))) return c;
  }
  return -1;
}

/** The link an authenticator app reads from the QR code. */
export function totpUri(secret: string, account: string, issuer: string): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
