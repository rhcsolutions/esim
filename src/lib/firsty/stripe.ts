// A small Stripe client for the eSIM page: open a hosted checkout, register
// the site's webhook endpoint, and verify what Stripe sends to it. Plain HTTP,
// no SDK, and nothing from the rest of the site, so it moves with the eSIM
// code when that becomes its own service.
import crypto from 'crypto';

const STRIPE_API = 'https://api.stripe.com/v1';
export const STRIPE_TOLERANCE_SECONDS = 300;

export class StripeError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A Stripe key never appears in an error we show or log. */
const masked = (s: string) => String(s || '').replace(/\b(sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, '<key>');

/** Test or live, read from the key itself. Empty when it is not a Stripe secret key. */
export function stripeKeyMode(key: string): 'test' | 'live' | '' {
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(String(key || '').trim());
  return m ? (m[2] as 'test' | 'live') : '';
}

// Stripe takes form bodies with bracketed keys: line_items[0][price_data][currency]=eur
function flatten(value: unknown, prefix: string, out: URLSearchParams): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) value.forEach((item, i) => flatten(item, `${prefix}[${i}]`, out));
  else if (typeof value === 'object') for (const [k, v] of Object.entries(value as Record<string, unknown>)) flatten(v, `${prefix}[${k}]`, out);
  else out.append(prefix, String(value));
}

export interface StripeDeps {
  /** Read fresh on every call, so a change in the settings takes effect at once. */
  secretKey: () => string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createStripe(deps: StripeDeps) {
  const doFetch: typeof fetch = deps.fetch || ((input, init) => fetch(input, init));

  async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: Record<string, unknown>, idempotencyKey?: string): Promise<any> {
    const key = deps.secretKey().trim();
    if (!stripeKeyMode(key)) throw new StripeError(0, 'not_configured', 'Stripe is not connected: add the secret key in Settings, Integrations, Stripe.');
    const form = new URLSearchParams();
    if (body) for (const [k, v] of Object.entries(body)) flatten(v, k, form);
    let res: Response;
    try {
      res = await doFetch(`${STRIPE_API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? form.toString() : undefined,
        signal: AbortSignal.timeout(deps.timeoutMs || 20_000),
      });
    } catch (e: any) {
      throw new StripeError(0, 'network', `Could not reach Stripe (${masked(String(e?.message || e))}).`);
    }
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      const err = data?.error || {};
      const text =
        res.status === 401
          ? 'Stripe did not accept the secret key.'
          : res.status === 403
            ? `The Stripe key is not allowed to do this. ${masked(String(err.message || ''))}`
            : masked(String(err.message || `Stripe answered ${res.status}`));
      throw new StripeError(res.status, String(err.code || err.type || `http_${res.status}`), text.trim());
    }
    return data;
  }

  return {
    mode: () => stripeKeyMode(deps.secretKey()),

    /** Open a hosted checkout for one item. The same idempotency key returns the same checkout. */
    async checkout(input: {
      reference: string;
      name: string;
      description: string;
      amount: number;
      currency: string;
      email: string;
      successUrl: string;
      cancelUrl: string;
      quantity?: number;
      /** The plan's product in Stripe's catalogue, when it is there. */
      product?: string;
      locale?: string;
      /** Stripe also makes an invoice for the payment. */
      invoice?: boolean;
      metadata: Record<string, string>;
    }): Promise<{ id: string; url: string }> {
      const data = await call(
        'POST',
        '/checkout/sessions',
        {
          mode: 'payment',
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          client_reference_id: input.reference,
          customer_email: input.email,
          locale: input.locale || 'auto',
          ...(input.invoice ? { invoice_creation: { enabled: true } } : {}),
          metadata: input.metadata,
          payment_intent_data: { metadata: input.metadata, description: input.name },
          line_items: [
            {
              quantity: input.quantity || 1,
              price_data: { currency: input.currency, unit_amount: input.amount, ...(input.product ? { product: input.product } : { product_data: { name: input.name, ...(input.description ? { description: input.description } : {}) } }) },
            },
          ],
        },
        `esim-checkout-${input.reference}${input.product ? '-p' : ''}`,
      );
      if (!data?.id || !data?.url) throw new StripeError(0, 'bad_response', 'Stripe answered without a checkout page.');
      return { id: String(data.id), url: String(data.url) };
    },

    /** Give a payment back, whole or in part. The same key never refunds twice. */
    async refund(paymentIntent: string, amount: number, key: string): Promise<void> {
      await call('POST', '/refunds', { payment_intent: paymentIntent, amount, reason: 'requested_by_customer' }, key);
    },

    /**
     * Put a plan in the catalogue, or bring it up to date. The id is ours, so a
     * repeat finds the same product. A price cannot be changed in Stripe: a new
     * one is made, becomes the default, and the one before is archived.
     */
    async saveProduct(p: { id: string; name: string; description: string; active: boolean; amount: number; currency: string; url: string; metadata: Record<string, string> }): Promise<void> {
      const about = { name: p.name, description: p.description, active: p.active, url: p.url, metadata: p.metadata };
      const price = { currency: p.currency, unit_amount: p.amount };
      let found: any;
      try {
        found = await call('GET', `/products/${encodeURIComponent(p.id)}?expand[]=default_price`);
      } catch (e) {
        if (!(e instanceof StripeError) || e.status !== 404) throw e;
        await call('POST', '/products', { id: p.id, ...about, default_price_data: price });
        return;
      }
      const old = found?.default_price;
      const same = old?.unit_amount === p.amount && old?.currency === p.currency;
      const fresh = same ? null : await call('POST', '/prices', { product: p.id, ...price });
      await call('POST', `/products/${encodeURIComponent(p.id)}`, { ...about, ...(fresh ? { default_price: fresh.id } : {}) });
      if (fresh && old?.id) await call('POST', `/prices/${encodeURIComponent(old.id)}`, { active: false });
    },

    async listEndpoints(): Promise<{ id: string; url: string; status: string }[]> {
      const data = await call('GET', '/webhook_endpoints?limit=100');
      return (Array.isArray(data?.data) ? data.data : []).map((w: any) => ({ id: String(w.id), url: String(w.url), status: String(w.status) }));
    },

    /** Register an endpoint. Stripe shows its signing secret only in this answer. */
    async createEndpoint(url: string, events: string[], description: string): Promise<{ id: string; secret: string }> {
      const data = await call('POST', '/webhook_endpoints', { url, enabled_events: events, description });
      if (!data?.id || !data?.secret) throw new StripeError(0, 'bad_response', 'Stripe answered without the signing secret.');
      return { id: String(data.id), secret: String(data.secret) };
    },

    async deleteEndpoint(id: string): Promise<void> {
      await call('DELETE', `/webhook_endpoints/${encodeURIComponent(id)}`);
    },

    /** The ways to pay the owner switched on in Stripe. */
    async paymentMethods(): Promise<unknown> {
      return call('GET', '/payment_method_configurations?limit=100');
    },

    /** A read that needs nothing but a working key. */
    async ping(): Promise<void> {
      await call('GET', '/checkout/sessions?limit=1');
    },
  };
}

/**
 * Is this delivery from Stripe? The header is `t=<unix seconds>,v1=<hex>[,v1=<hex>]`
 * and v1 = HMAC-SHA256(secret, `${t}.${raw body}`). Old deliveries are refused.
 */
export function verifyStripeDelivery(header: string | null | undefined, rawBody: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  let t = '';
  const sent: string[] = [];
  for (const part of String(header).split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't') t = v;
    else if (k === 'v1') sent.push(v);
  }
  if (!/^\d{1,12}$/.test(t) || !sent.length) return false;
  if (Math.abs(nowSeconds - Number(t)) > STRIPE_TOLERANCE_SECONDS) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest();
  return sent.some((hex) => {
    if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
    return crypto.timingSafeEqual(expected, Buffer.from(hex, 'hex'));
  });
}
