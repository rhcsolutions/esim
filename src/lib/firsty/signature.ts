// Checks that a webhook delivery really comes from Firsty.
//
// Deliveries follow Standard Webhooks: an HMAC-SHA256 over
// `{webhook-id}.{webhook-timestamp}.{raw body}`, sent as `v1,{base64}` in the
// `webhook-signature` header. The secret is `whsec_` + base64; the key is the
// decoded bytes. This file imports nothing from the site.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Deliveries older or newer than this many seconds are refused (replay protection). */
export const TOLERANCE_SECONDS = 300;

export function verifyDelivery(
  header: (name: string) => string | null | undefined,
  rawBody: string,
  secret: string,
  nowSeconds: number = Date.now() / 1000,
): boolean {
  const id = header('webhook-id');
  const timestamp = header('webhook-timestamp');
  const signatures = header('webhook-signature');
  if (!id || !timestamp || !signatures || !secret) return false;
  if (!/^\d{1,10}$/.test(timestamp)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) return false;

  const key = Buffer.from(secret.trim().replace(/^whsec_/, ''), 'base64');
  if (key.length === 0) return false;
  const expected = Buffer.from(`v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64')}`);

  // The header can carry several space-separated signatures; any match passes.
  return signatures.split(' ').some((candidate) => {
    const got = Buffer.from(candidate);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
