// Card payment for the public eSIM page, through Stripe's hosted checkout.
//
//   price list (offers)  ->  checkout  ->  Stripe tells the site "paid"  ->  the eSIM is ordered and emailed
//
// Nothing is ordered before Stripe confirms the payment, and a payment can
// order only once. Stripe sends every event of the account to every endpoint,
// so events for other products on the same account are ignored here.
import { getSecret, setSecrets, deleteSecret } from '@/lib/settings';
import { client, describeError, InputError, lookupPlan, orderEsim, retryOrder, type FirstyOrder } from './index';
import { createStripe, StripeError, stripeKeyMode, verifyStripeDelivery } from './stripe';
import {
  claimPurchase,
  createOffer,
  createPurchase,
  ensureInstallToken,
  findPurchaseByIntent,
  getOffer,
  getOrder,
  getPurchase,
  getPurchaseByToken,
  listOffers,
  listPurchases,
  purchasesBy,
  recordPaymentEvent,
  setOfferActive,
  updatePurchase,
  type Offer,
  type Purchase,
} from './store';
import { sendInstallEmail } from './email';
import { alertOwner, siteUrl } from './notify';
import { money } from './money';

/** Path of the receiver on this site. Stripe must be given the full public URL. */
export const STRIPE_WEBHOOK_PATH = '/api/esim/stripe-webhook';

const KEY = 'STRIPE_SECRET_KEY';
const SECRET = 'STRIPE_WEBHOOK_SECRET';
const ENDPOINT_ID = 'ESIM_STRIPE_ENDPOINT_ID';

const EVENT_TYPES = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'charge.refunded',
  'charge.dispute.created',
];

export const CURRENCIES = ['eur', 'usd', 'gbp', 'ils'];
const MIN_AMOUNT = 100; // 1.00
const MAX_AMOUNT = 100_000; // 1,000.00
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOUR = 3600_000;

const stripe = createStripe({ secretKey: () => getSecret(KEY) });

export { money };

const text = (v: unknown, max: number) =>
  Array.from(String(v ?? ''), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .trim()
    .slice(0, max);

// --------------------------------- Status ----------------------------------

export interface PaymentsStatus {
  /** A Stripe secret key is stored. */
  configured: boolean;
  stripeMode: 'test' | 'live' | '';
  firstyMode: 'test' | 'live';
  /** Real money must buy real eSIMs, and test money test ones: both sides in the same mode. */
  modesMatch: boolean;
  /** Stripe's deliveries can be verified: the signing secret is stored. */
  receiving: boolean;
  /** Everything is in place and the public page may sell. */
  ready: boolean;
  endpointUrl: string;
}

export function paymentsStatus(): PaymentsStatus {
  const stripeMode = stripeKeyMode(getSecret(KEY));
  const firstyMode = client().describe().mode;
  const receiving = !!getSecret(SECRET);
  const modesMatch = !!stripeMode && stripeMode === firstyMode;
  return { configured: !!stripeMode, stripeMode, firstyMode, modesMatch, receiving, ready: modesMatch && receiving, endpointUrl: `${siteUrl()}${STRIPE_WEBHOOK_PATH}` };
}

/** Register this site's endpoint at Stripe and keep the signing secret it returns. Other endpoints on the account are left alone. */
export async function enablePayments(): Promise<{ ok: boolean; error: string }> {
  const st = paymentsStatus();
  if (!st.configured) return { ok: false, error: 'Add the Stripe secret key in Settings, Integrations, Stripe first.' };
  if (!st.modesMatch) return { ok: false, error: `Stripe is in ${st.stripeMode === 'live' ? 'Live' : 'Test'} mode and Firsty in ${st.firstyMode === 'live' ? 'Live' : 'Test'} mode. Both have to be the same before the page can sell.` };
  if (!/^https:\/\//.test(st.endpointUrl)) return { ok: false, error: 'The site needs a public https address before Stripe can reach it.' };
  try {
    // Stripe shows a signing secret only when the endpoint is made, so an earlier endpoint of ours is replaced.
    for (const e of await stripe.listEndpoints()) if (e.url === st.endpointUrl) await stripe.deleteEndpoint(e.id);
    const made = await stripe.createEndpoint(st.endpointUrl, EVENT_TYPES, 'esim.heimman.com payments');
    setSecrets({ [SECRET]: made.secret, [ENDPOINT_ID]: made.id });
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: e instanceof StripeError ? e.message : 'Stripe could not be reached.' };
  }
}

/** Remove this site's endpoint at Stripe and forget its secret. The public page stops selling. */
export async function disablePayments(): Promise<{ ok: boolean; error: string }> {
  try {
    const url = `${siteUrl()}${STRIPE_WEBHOOK_PATH}`;
    if (stripeKeyMode(getSecret(KEY))) for (const e of await stripe.listEndpoints()) if (e.url === url) await stripe.deleteEndpoint(e.id);
  } catch (e) {
    return { ok: false, error: e instanceof StripeError ? e.message : 'Stripe could not be reached.' };
  }
  deleteSecret(SECRET);
  deleteSecret(ENDPOINT_ID);
  return { ok: true, error: '' };
}

// ------------------------------- Price list --------------------------------

export async function makeOffer(
  raw: { destination?: unknown; esimVariant?: unknown; planReference?: unknown; price?: unknown; currency?: unknown; confirmPaid?: unknown },
  by: string,
): Promise<Offer> {
  const destination = String(raw.destination || '').trim();
  const place = /^[A-Za-z]{2}$/.test(destination) ? destination.toUpperCase() : destination === 'global' ? 'global' : '';
  if (!place) throw new InputError('Choose the destination the public page lists this plan under.');
  const currency = String(raw.currency || '').trim().toLowerCase();
  if (!CURRENCIES.includes(currency)) throw new InputError('Choose the currency.');
  const priceText = String(raw.price ?? '').trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(priceText)) throw new InputError('Enter the price as a number, for example 9.90.');
  const amount = Math.round(Number(priceText) * 100);
  if (amount < MIN_AMOUNT || amount > MAX_AMOUNT) throw new InputError('The price has to be between 1.00 and 1,000.00.');
  const found = await lookupPlan(raw.esimVariant, raw.planReference);
  if (!found) throw new InputError('Choose one of the listed plans.');
  if (found.variant.paid && raw.confirmPaid !== true) throw new InputError('Confirm that each sale orders a real eSIM, paid from the Firsty balance.');
  return createOffer({
    createdBy: by,
    mode: client().describe().mode,
    destination: place,
    esimVariant: found.variant.esimVariant,
    planReference: found.plan.planReference,
    planName: found.plan.name,
    planSummary: [found.plan.allowance, found.plan.validity && `valid ${found.plan.validity}`].filter(Boolean).join(', '),
    amount,
    currency,
  });
}

export function switchOffer(id: string, active: boolean): Offer {
  const offer = setOfferActive(id, active);
  if (!offer) throw new InputError('Price not found.');
  return offer;
}

export interface PublicOffer {
  id: string;
  destination: string;
  name: string;
  summary: string;
  price: string;
}

/** What the public page may sell right now. Empty unless card payment is fully set up. */
export function publicOffers(): PublicOffer[] {
  try {
    const st = paymentsStatus();
    if (!st.ready) return [];
    return listOffers()
      .filter((o) => o.active && o.mode === st.firstyMode)
      .map((o) => ({ id: o.id, destination: o.destination, name: o.planName, summary: o.planSummary, price: money(o.amount, o.currency) }));
  } catch {
    return [];
  }
}

// -------------------------------- Checkout ---------------------------------

export interface BuyResult {
  ok: boolean;
  status: number;
  message: string;
  checkoutUrl?: string;
}

let lastCheckoutAlert = 0;

/** A visitor chose a plan: open Stripe's checkout for it. Nothing is ordered here. */
export async function startPurchase(raw: { name?: unknown; email?: unknown; offerId?: unknown }, ip: string): Promise<BuyResult> {
  const name = text(raw.name, 120);
  const email = text(raw.email, 200).toLowerCase();
  if (!name) return { ok: false, status: 400, message: 'Enter your name.' };
  if (!EMAIL.test(email)) return { ok: false, status: 400, message: 'That email address does not look right.' };
  const st = paymentsStatus();
  const offer = getOffer(String(raw.offerId || ''));
  if (!st.ready || !offer || !offer.active || offer.mode !== st.firstyMode) return { ok: false, status: 400, message: 'This plan is not on sale right now. Choose another one.' };
  if (purchasesBy(ip, new Date(Date.now() - HOUR).toISOString()) >= 10) return { ok: false, status: 429, message: 'Too many attempts. Try again in an hour.' };

  // Never take money for a plan Firsty no longer lists.
  const found = await lookupPlan(offer.esimVariant, offer.planReference).catch(() => null);
  if (!found) return { ok: false, status: 502, message: 'This plan is not on sale right now. Choose another one.' };

  const purchase = createPurchase({
    name,
    email,
    ip,
    offerId: offer.id,
    mode: st.firstyMode,
    destination: offer.destination,
    esimVariant: offer.esimVariant,
    planReference: offer.planReference,
    planName: offer.planName,
    amount: offer.amount,
    currency: offer.currency,
  });
  try {
    const session = await stripe.checkout({
      reference: purchase.id,
      name: `Travel eSIM: ${offer.planName}`,
      description: offer.planSummary,
      amount: offer.amount,
      currency: offer.currency,
      email,
      successUrl: `${siteUrl()}/paid/${purchase.token}`,
      cancelUrl: `${siteUrl()}/`,
      metadata: { esim_purchase: purchase.id },
    });
    updatePurchase(purchase.id, { sessionId: session.id });
    return { ok: true, status: 200, message: 'Taking you to the payment page…', checkoutUrl: session.url };
  } catch (e) {
    const why = e instanceof StripeError ? e.message : 'Stripe could not be reached.';
    updatePurchase(purchase.id, { status: 'expired', error: why });
    // The owner hears that the checkout is broken, at most once an hour.
    if (Date.now() - lastCheckoutAlert > HOUR) {
      lastCheckoutAlert = Date.now();
      await alertOwner('Card payment is not working on the eSIM page', [`A visitor could not open the checkout.`, `Stripe said: ${why}`, `Payments: ${siteUrl()}/admin`]);
    }
    return { ok: false, status: 502, message: 'Card payment is not available right now. Please try again later, or contact us.' };
  }
}

// --------------------------- Deliveries from Stripe ------------------------

export interface DeliveryResult {
  status: number;
  /** Work to do once Stripe has its answer: ordering an eSIM takes longer than Stripe waits. */
  then?: () => Promise<void>;
}

const who = (p: Purchase) => `${p.name} (${p.email})`;
const stripeLink = (p: Purchase) => (p.paymentIntent ? `Payment in Stripe: https://dashboard.stripe.com/${p.mode === 'live' ? '' : 'test/'}payments/${p.paymentIntent}` : '');

export function receiveStripeDelivery(rawBody: string, signature: string | null): DeliveryResult {
  const secret = getSecret(SECRET);
  if (!secret) return { status: 503 };
  if (!verifyStripeDelivery(signature, rawBody, secret)) return { status: 401 };
  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400 };
  }
  const type = String(event?.type || '');
  const obj = event?.data?.object || {};
  const eventId = String(event?.id || '');
  if (!eventId) return { status: 400 };

  if (type.startsWith('checkout.session.')) {
    const purchase = getPurchase(String(obj.client_reference_id || obj.metadata?.esim_purchase || ''));
    // Another product's checkout on the same Stripe account, or one we never opened.
    if (!purchase || (purchase.sessionId && purchase.sessionId !== String(obj.id || ''))) return { status: 200 };
    if (!recordPaymentEvent(eventId, type, purchase.id)) return { status: 200 };

    if (type === 'checkout.session.expired') {
      claimPurchase(purchase.id, 'pending', 'expired');
      return { status: 200 };
    }
    if (type === 'checkout.session.async_payment_failed') {
      claimPurchase(purchase.id, 'pending', 'expired');
      updatePurchase(purchase.id, { error: 'The payment failed.' });
      return { status: 200, then: async () => void (await alertOwner(`Payment failed for ${purchase.name}`, [`Customer: ${who(purchase)}`, `Plan: ${purchase.planName}`, `Amount: ${money(purchase.amount, purchase.currency)}`, 'Nothing was ordered.'])) };
    }
    // completed, or a delayed payment that has now succeeded
    if (String(obj.payment_status || '') !== 'paid') return { status: 200 };
    const right = Number(obj.amount_total) === purchase.amount && String(obj.currency || '').toLowerCase() === purchase.currency && !!obj.livemode === (purchase.mode === 'live');
    if (!right) {
      updatePurchase(purchase.id, { error: 'Stripe reported a payment that does not match this purchase. Nothing was ordered.' });
      return { status: 200, then: async () => void (await alertOwner(`Payment does not match for ${purchase.name}`, [`Customer: ${who(purchase)}`, `Expected: ${money(purchase.amount, purchase.currency)} (${purchase.mode})`, `Stripe reported: ${money(Number(obj.amount_total) || 0, String(obj.currency || purchase.currency))} (${obj.livemode ? 'live' : 'test'})`, 'Nothing was ordered. Look at the payment in Stripe.'])) };
    }
    // A verified payment counts even when the checkout was already written off as not paid.
    if (!claimPurchase(purchase.id, 'pending', 'paid') && !claimPurchase(purchase.id, 'expired', 'paid')) return { status: 200 };
    updatePurchase(purchase.id, { paymentIntent: String(obj.payment_intent || ''), paidAt: new Date().toISOString(), error: '' });
    return { status: 200, then: () => fulfilPurchase(purchase.id, 'card payment').then(() => undefined) };
  }

  if (type === 'charge.refunded' || type === 'charge.dispute.created') {
    const purchase = findPurchaseByIntent(String(obj.payment_intent || ''));
    if (!purchase) return { status: 200 };
    if (!recordPaymentEvent(eventId, type, purchase.id)) return { status: 200 };
    if (type === 'charge.dispute.created') {
      return { status: 200, then: async () => void (await alertOwner(`Payment disputed by ${purchase.name}`, [`Customer: ${who(purchase)}`, `Plan: ${purchase.planName}`, `Amount: ${money(purchase.amount, purchase.currency)}`, 'The card holder disputed this payment. Answer the dispute in Stripe.', stripeLink(purchase)])) };
    }
    const all = obj.refunded === true || Number(obj.amount_refunded) >= purchase.amount;
    updatePurchase(purchase.id, { refundedAt: new Date().toISOString(), ...(all ? { status: 'refunded' as const } : {}) });
    return {
      status: 200,
      then: async () =>
        void (await alertOwner(`Refunded ${money(Number(obj.amount_refunded) || purchase.amount, purchase.currency)} to ${purchase.name}`, [
          `Customer: ${who(purchase)}`,
          `Plan: ${purchase.planName}`,
          `Paid: ${money(purchase.amount, purchase.currency)}`,
          purchase.orderId ? 'A refund does not cancel the eSIM. If it should stop working, cancel it in the Firsty partner area.' : 'No eSIM was ordered for this payment.',
          stripeLink(purchase),
        ])),
    };
  }
  return { status: 200 };
}

// ------------------------------- Fulfilment --------------------------------

/**
 * Order the eSIM a payment was made for, and email it. Runs once per payment:
 * a second call while the first is still ordering does nothing, and an order
 * that stopped half way is finished rather than placed again.
 */
export async function fulfilPurchase(id: string, by: string): Promise<{ purchase: Purchase; order: FirstyOrder | null; emailed: boolean }> {
  const before = getPurchase(id);
  if (!before) throw new InputError('Payment not found.');
  if (before.status !== 'paid') throw new InputError(before.status === 'fulfilled' ? 'The eSIM for this payment is already ordered.' : 'This payment is not waiting for an eSIM.');
  if (!claimPurchase(id, 'paid', 'fulfilled')) throw new InputError('The eSIM for this payment is being ordered.');

  let order: FirstyOrder | null = null;
  try {
    const earlier = before.orderId ? getOrder(before.orderId) : null;
    order =
      earlier && earlier.status !== 'failed'
        ? await retryOrder(earlier.id)
        : await orderEsim(
            {
              customerName: before.name,
              customerEmail: before.email,
              esimVariant: before.esimVariant,
              planReference: before.planReference,
              note: `Card payment ${money(before.amount, before.currency)}`,
              // The buyer has paid for it.
              confirmPaid: true,
              source: 'paid',
            },
            by,
          );
  } catch (e) {
    const why = describeError(e).error;
    const purchase = updatePurchase(id, { status: 'paid', error: why })!;
    await alertOwner(`PAID, BUT NO eSIM for ${before.name}`, [`Customer: ${who(before)}`, `Plan: ${before.planName}`, `Paid: ${money(before.amount, before.currency)}`, `Reason: ${why}`, `Press “Order the eSIM” on the payment, or refund it in Stripe.`, stripeLink(before), `Payments: ${siteUrl()}/admin`]);
    return { purchase, order: null, emailed: false };
  }

  if (order.status !== 'complete') {
    const purchase = updatePurchase(id, { status: 'paid', orderId: order.id, error: order.error || 'The eSIM order is not finished.' })!;
    const topUp = /top-up|balance|payment/i.test(order.error);
    await alertOwner(`PAID, BUT NO eSIM for ${before.name}${topUp ? ': the Firsty balance needs a top-up' : ''}`, [
      `Customer: ${who(before)}`,
      `Plan: ${before.planName}`,
      `Paid: ${money(before.amount, before.currency)}`,
      `Firsty said: ${order.error || 'no answer yet'}`,
      topUp ? 'Add credit in the Firsty partner area, then press “Order the eSIM” on the payment.' : 'Press “Order the eSIM” on the payment, or refund it in Stripe.',
      stripeLink(before),
      `Payments: ${siteUrl()}/admin`,
    ]);
    return { purchase, order, emailed: false };
  }

  const purchase = updatePurchase(id, { orderId: order.id, error: '' })!;
  const sent = await sendInstallEmail(order.id).catch(() => ({ ok: false }));
  await alertOwner(`Paid ${money(before.amount, before.currency)}: ordered for ${before.name}`, [
    `Customer: ${who(before)}`,
    `Plan: ${before.planName}`,
    `Type: ${order.esimVariant === 'sandbox' ? 'sandbox eSIM, cannot be installed on a phone' : 'real eSIM, paid from the Firsty balance'} (${order.mode === 'live' ? 'Live' : 'Test'})`,
    order.iccid ? `ICCID: ${order.iccid}` : '',
    sent.ok ? 'The install email was sent.' : 'The install email could NOT be sent: send it from Install details on the order.',
    stripeLink(purchase),
    `Orders: ${siteUrl()}/admin`,
  ]);
  return { purchase, order, emailed: !!sent.ok };
}

/** A payment whose order was finished later (with "Try again" on the order) counts as fulfilled. */
function settled(p: Purchase): Purchase {
  if (p.status === 'paid' && p.orderId && getOrder(p.orderId)?.status === 'complete') return updatePurchase(p.id, { status: 'fulfilled', error: '' }) || p;
  // Ordering takes seconds. A payment still "being ordered" after five minutes was interrupted (the site restarted).
  if (p.status === 'fulfilled' && !p.orderId && Date.now() - new Date(p.updatedAt).getTime() > 5 * 60_000) {
    return updatePurchase(p.id, { status: 'paid', error: 'The order was interrupted. Look in the orders list for this customer before ordering again.' }) || p;
  }
  return p;
}

export function purchasesForAdmin(limit = 100) {
  return listPurchases(limit).map((raw) => {
    const { ip: _ip, token: _token, ...p } = settled(raw);
    return { ...p, price: money(p.amount, p.currency), stripeUrl: p.paymentIntent ? `https://dashboard.stripe.com/${p.mode === 'live' ? '' : 'test/'}payments/${p.paymentIntent}` : '' };
  });
}

/** What the buyer's status page shows. */
export function purchaseForBuyer(token: string): { state: 'confirming' | 'preparing' | 'ready' | 'unpaid' | 'refunded'; installToken: string; planName: string; email: string } | null {
  const raw = getPurchaseByToken(token);
  if (!raw) return null;
  const p = settled(raw);
  const base = { installToken: '', planName: p.planName, email: p.email };
  if (p.status === 'fulfilled' && p.orderId && getOrder(p.orderId)?.status === 'complete') return { ...base, state: 'ready', installToken: ensureInstallToken(p.orderId) };
  if (p.status === 'fulfilled' || p.status === 'paid') return { ...base, state: 'preparing' };
  if (p.status === 'refunded') return { ...base, state: 'refunded' };
  if (p.status === 'expired') return { ...base, state: 'unpaid' };
  return { ...base, state: 'confirming' };
}
