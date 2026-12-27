// A small Revolut Merchant client: open Revolut's hosted payment page (Revolut
// Pay and cards), read an order back, refund it, and register the webhook.
// Plain HTTP, no SDK, no imports from the rest of the app.
// Written from Revolut's published API description, version 2026-10-06.
import crypto from 'crypto';

const VERSION = '2026-10-06';
export const REVOLUT_TOLERANCE_MS = 5 * 60_000;

export class RevolutError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface RevolutOrder {
  id: string;
  type: string;
  state: string;
  amount: number;
  currency: string;
  refunded: number;
  relatedId: string;
  checkoutUrl: string;
}

const shape = (d: any): RevolutOrder => ({
  id: String(d?.id || ''),
  type: String(d?.type || ''),
  state: String(d?.state || '').toLowerCase(),
  amount: Number(d?.amount),
  currency: String(d?.currency || '').toLowerCase(),
  refunded: Number(d?.refunded_amount) || 0,
  relatedId: String(d?.related_order_id || ''),
  checkoutUrl: String(d?.checkout_url || ''),
});

export interface RevolutDeps {
  secretKey: () => string;
  mode: () => 'test' | 'live';
  fetch?: typeof fetch;
}

export function createRevolut(deps: RevolutDeps) {
  const doFetch: typeof fetch = deps.fetch || ((input, init) => fetch(input, init));

  async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
    const key = deps.secretKey().trim();
    if (!key) throw new RevolutError(0, 'Revolut is not connected: add the secret key in Settings.');
    const base = deps.mode() === 'live' ? 'https://merchant.revolut.com' : 'https://sandbox-merchant.revolut.com';
    let res: Response;
    try {
      res = await doFetch(`${base}/api${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
          'Revolut-Api-Version': VERSION,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new RevolutError(0, 'Could not reach Revolut.');
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      const said = String(data?.message || `Revolut answered ${res.status}`).split(key).join('<key>').slice(0, 300);
      throw new RevolutError(res.status, res.status === 401 ? 'Revolut did not accept the secret key. Check that it belongs to the chosen account (sandbox or live).' : said);
    }
    return data;
  }

  return {
    async createOrder(input: { reference: string; amount: number; currency: string; description: string; email: string; name: string; redirectUrl: string; item: { id: string; name: string; description: string; unit: number; quantity: number; url: string } }): Promise<RevolutOrder> {
      const o = shape(
        await call('POST', '/orders', {
          amount: input.amount,
          currency: input.currency.toUpperCase(),
          description: input.description,
          customer: { email: input.email, full_name: input.name },
          // Revolut has no product list to keep in step: each order says which plan it is for.
          line_items: [{ name: input.item.name.slice(0, 250), type: 'service', quantity: { value: input.item.quantity }, unit_price_amount: input.item.unit, total_amount: input.item.unit * input.item.quantity, external_id: input.item.id, ...(input.item.description ? { description: input.item.description.slice(0, 1024) } : {}), url: input.item.url }],
          capture_mode: 'automatic',
          expire_pending_after: 'P1D',
          merchant_order_data: { reference: input.reference },
          redirect_url: input.redirectUrl,
        }),
      );
      if (!o.id || !isRevolutCheckout(o.checkoutUrl)) throw new RevolutError(0, 'Revolut answered without a payment page.');
      return o;
    },
    async getOrder(id: string): Promise<RevolutOrder> {
      return shape(await call('GET', `/orders/${encodeURIComponent(id)}`));
    },
    async refund(id: string, amount: number, currency: string, key: string): Promise<void> {
      await call('POST', `/orders/${encodeURIComponent(id)}/refund`, { amount, currency: currency.toUpperCase() }, key);
    },
    async listWebhooks(): Promise<{ id: string; url: string }[]> {
      const d = await call('GET', '/webhooks');
      return (Array.isArray(d?.webhooks) ? d.webhooks : []).map((w: any) => ({ id: String(w.id), url: String(w.url) }));
    },
    async createWebhook(url: string, events: string[]): Promise<{ id: string; secret: string }> {
      const d = await call('POST', '/webhooks', { url, events });
      if (!d?.id || !d?.signing_secret) throw new RevolutError(0, 'Revolut answered without the signing secret.');
      return { id: String(d.id), secret: String(d.signing_secret) };
    },
    async deleteWebhook(id: string): Promise<void> {
      await call('DELETE', `/webhooks/${encodeURIComponent(id)}`);
    },
  };
}

export const isRevolutCheckout = (url: string) => /^https:\/\/(sandbox-)?checkout\.revolut\.com\//.test(url);

/**
 * Is this delivery from Revolut? The signature header holds one or more
 * "v1=<hex>", each HMAC-SHA256(secret, "v1.<timestamp>.<raw body>"); the
 * timestamp is in milliseconds. Old deliveries are refused.
 */
export function verifyRevolutDelivery(signature: string | null, timestamp: string | null, rawBody: string, secret: string, now = Date.now()): boolean {
  if (!signature || !timestamp || !secret || !/^\d{10,16}$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > REVOLUT_TOLERANCE_MS) return false;
  const expected = crypto.createHmac('sha256', secret).update(`v1.${timestamp}.${rawBody}`, 'utf8').digest();
  return signature.split(',').some((part) => {
    const m = /^\s*v1=([0-9a-f]{64})\s*$/i.exec(part);
    return !!m && crypto.timingSafeEqual(expected, Buffer.from(m[1], 'hex'));
  });
}
