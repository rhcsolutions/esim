// Selling eSIMs: through Stripe's or Revolut's hosted payment page, or on a
// company's account.
//
//   price list (offers)  ->  payment page  ->  the provider confirms "paid"  ->  the eSIM is ordered and emailed
//
// Nothing is ordered before the payment is confirmed, and each purchase orders
// exactly one eSIM, once. A company buying for its workers makes one payment
// (a batch) with one purchase per worker. Stripe sends every event of the account to every endpoint,
// so events for other products on the same account are ignored here.
import { getSecret, setSecrets, deleteSecret } from '@/lib/settings';
import type { Company } from '../auth';
import { canBuy, termsDue, type Customer } from '../customers';
import { database, inTransaction } from '../db';
import { businessPrice, CURRENCIES } from '../fx';
import { businessOffer, priceIn, storeCurrencies } from '../store-settings';
import { ACCESS_VARIANT, addableTo, addPlan, client, describeError, InputError, lookupPlan, orderEsim, plansFor, REAL_VARIANT, retryOrder, supplierOf, terminateEsim, type FirstyOrder } from './index';
import { accessReady } from './access';
import { isFirstyError } from './client';
import { COUNTRY_CODES, REGIONS } from './countries';
import { placePath } from '@/lib/destinations';
import { methodsOn, payLogos, type PayMethod } from '@/lib/pay-methods';
import { createRevolut, RevolutError, verifyRevolutDelivery } from './revolut';
import { marketTargets } from './market';
import { listCosts, priceMultiplier } from './rate-card';
import { createStripe, StripeError, stripeKeyMode, verifyStripeDelivery } from './stripe';
import {
  claimBatch,
  claimPurchase,
  createBatch,
  createOffer,
  batchesOf,
  cancelRequests,
  claimCancel,
  newKey,
  purchasesOfOrder,
  findBatchByIntent,
  findBatchBySession,
  findPurchaseBySession,
  getBatch,
  openAccount,
  purchasesOfBatch,
  setBatchPayment,
  setOfferPrice,
  stalledBatches,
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
  type Batch,
  type Offer,
  type Provider,
  type Purchase,
  unfinishedOrders,
} from './store';
import { announceOrder } from './report';
import { sendCancelAnswer, sendInstallEmail, sendPlanAddedEmail } from './email';
import crypto from 'crypto';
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

export { CURRENCIES };
const MIN_AMOUNT = 100; // 1.00
const MAX_AMOUNT = 1_000_000; // 10,000.00
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOUR = 3600_000;

const stripe = createStripe({ secretKey: () => getSecret(KEY) });

export const REVOLUT_WEBHOOK_PATH = '/api/esim/revolut-webhook';
const R_KEY = 'REVOLUT_SECRET_KEY';
const R_SECRET = 'REVOLUT_WEBHOOK_SECRET';
const R_EVENTS = ['ORDER_COMPLETED', 'ORDER_CANCELLED', 'ORDER_FAILED', 'DISPUTE_ACTION_REQUIRED'];
const revolutMode = (): 'test' | 'live' => (getSecret('REVOLUT_MODE') === 'live' ? 'live' : 'test');
const revolut = createRevolut({ secretKey: () => getSecret(R_KEY), mode: revolutMode });

const PROVIDER: Record<Provider, string> = { stripe: 'Stripe', revolut: 'Revolut', account: 'the company account' };
const reason = (e: unknown, provider: Provider) => (e instanceof StripeError || e instanceof RevolutError ? e.message : `${PROVIDER[provider]} could not be reached.`);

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

/** The same for Revolut: its key is in the chosen account's mode, and its deliveries can be verified. */
export function revolutStatus(): Omit<PaymentsStatus, 'stripeMode'> & { revolutMode: 'test' | 'live' } {
  const firstyMode = client().describe().mode;
  const configured = !!getSecret(R_KEY);
  const receiving = !!getSecret(R_SECRET);
  const modesMatch = configured && revolutMode() === firstyMode;
  return { configured, revolutMode: revolutMode(), firstyMode, modesMatch, receiving, ready: modesMatch && receiving, endpointUrl: `${siteUrl()}${REVOLUT_WEBHOOK_PATH}` };
}

const METHODS = 'PAY_METHODS';
const gm = globalThis as unknown as { __esimMethodsAt?: number };

/** Called every minute by the app's clock: reads once an hour which ways to pay are switched on in Stripe, for the logos. */
export async function payMethodsTick(now = Date.now()): Promise<void> {
  if (now < (gm.__esimMethodsAt || 0) || !stripeKeyMode(getSecret(KEY))) return;
  gm.__esimMethodsAt = now + 10 * 60_000; // after a failure
  const on = methodsOn(await stripe.paymentMethods());
  if (on.length) setSecrets({ [METHODS]: on.join(' ') });
  gm.__esimMethodsAt = now + 3600_000;
}

/** The logos of what can be paid with in these currencies. */
export function payLogosFor(currencies: string[], ways: string[] = payWays()): PayMethod[] {
  return payLogos(getSecret(METHODS).split(' ').filter(Boolean).length ? getSecret(METHODS).split(' ') : null, ways, currencies);
}

/** Ways to pay the store can offer right now. */
export function payWays(): Provider[] {
  return [...(paymentsStatus().ready ? ['stripe' as const] : []), ...(revolutStatus().ready ? ['revolut' as const] : [])];
}

/** Register this site at Revolut and keep the signing secret. Other webhooks of the account are left alone. */
export async function enableRevolut(): Promise<{ ok: boolean; error: string }> {
  const st = revolutStatus();
  if (!st.configured) return { ok: false, error: 'Add the Revolut secret key in Settings first.' };
  if (!st.modesMatch) return { ok: false, error: `Revolut is in ${st.revolutMode === 'live' ? 'Live' : 'Sandbox'} mode and Firsty in ${st.firstyMode === 'live' ? 'Live' : 'Test'} mode. Both have to be the same before the store can sell.` };
  try {
    const old = (await revolut.listWebhooks()).filter((w) => w.url === st.endpointUrl);
    for (const w of old) await revolut.deleteWebhook(w.id);
    const made = await revolut.createWebhook(st.endpointUrl, R_EVENTS);
    setSecrets({ [R_SECRET]: made.secret });
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: reason(e, 'revolut') };
  }
}

export async function disableRevolut(): Promise<{ ok: boolean; error: string }> {
  try {
    const url = revolutStatus().endpointUrl;
    if (getSecret(R_KEY)) for (const w of await revolut.listWebhooks()) if (w.url === url) await revolut.deleteWebhook(w.id);
  } catch (e) {
    return { ok: false, error: reason(e, 'revolut') };
  }
  deleteSecret(R_SECRET);
  return { ok: true, error: '' };
}

/** Reads that change nothing, for the "Test" buttons in Settings. */
export const testStripe = () => stripe.ping();
export const testRevolut = () => revolut.listWebhooks().then(() => undefined);

/** Register this site's endpoint at Stripe and keep the signing secret it returns. Other endpoints on the account are left alone. */
export async function enablePayments(): Promise<{ ok: boolean; error: string }> {
  const st = paymentsStatus();
  if (!st.configured) return { ok: false, error: 'Add the Stripe secret key in Settings first.' };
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
  const place = COUNTRY_CODES.includes(destination.toUpperCase()) ? destination.toUpperCase() : destination === 'global' || REGIONS[destination] ? destination : '';
  if (!place) throw new InputError('Choose the destination the public page lists this plan under.');
  const currency = String(raw.currency || '').trim().toLowerCase();
  if (!CURRENCIES.includes(currency)) throw new InputError('Choose the currency.');
  const priceText = String(raw.price ?? '').trim().replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(priceText)) throw new InputError('Enter the price as a number, for example 9.90.');
  const amount = Math.round(Number(priceText) * 100);
  if (amount < MIN_AMOUNT || amount > MAX_AMOUNT) throw new InputError('The price has to be between 1.00 and 10,000.00.');
  const found = await lookupPlan(raw.esimVariant, raw.planReference);
  if (!found) throw new InputError('Choose one of the listed plans.');
  if (found.variant.paid && raw.confirmPaid !== true) throw new InputError('Confirm that each sale orders a real eSIM, paid from our balance at the supplier.');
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
    megabytes: found.plan.megabytes,
    days: found.plan.days,
    coverage: found.plan.coverage,
  });
}

// ---- The whole catalogue, priced from the rate card (see rate-card.ts)

export interface PricingJob { running: boolean; done: number; total: number; added: number; changed: number; missing: string[]; error: string; finishedAt: string }
const J = globalThis as unknown as { __esimPricing?: PricingJob };
export const pricingJob = (): PricingJob | null => J.__esimPricing || null;

/**
 * Put every bundled plan that has a cost on the rate card on sale, at cost
 * times the multiplier, or at the price set from the market (market.ts). Plans already on the list get the new price and stay on
 * or off sale as they were. Reads Firsty's catalogue country by country, so it
 * runs in the background; a second start while it runs does nothing.
 */
export async function priceCatalogue(by: string): Promise<void> {
  if (J.__esimPricing?.running) return;
  const card = listCosts();
  const times = priceMultiplier();
  const market = marketTargets();
  const countries = [...new Set(card.map((c) => c.country))];
  const job: PricingJob = { running: true, done: 0, total: countries.length, added: 0, changed: 0, missing: [], error: '', finishedAt: '' };
  J.__esimPricing = job;
  try {
    if (!times) throw new InputError('Set the price multiplier first.');
    const mode = client().describe().mode;
    const have = new Map(listOffers().filter((o) => o.mode === mode).map((o) => [`${o.destination}|${o.planReference}`, o]));
    for (const country of countries) {
      const costs = new Map(card.filter((c) => c.country === country).map((c) => [c.megabytes, c.cents]));
      const { plans } = await plansFor(REAL_VARIANT, country);
      let found = 0;
      for (const p of plans) {
        const cost = costs.get(p.megabytes);
        if (p.recurring || !cost || p.coverage.length !== 1 || p.coverage[0] !== country) continue;
        found++;
        const amount = market.get(`${country}|${p.megabytes}`) ?? Math.round(cost * times);
        const old = have.get(`${country}|${p.planReference}`);
        if (!old) {
          createOffer({ createdBy: by, mode, destination: country, esimVariant: REAL_VARIANT, planReference: p.planReference, planName: p.name, planSummary: [p.allowance, p.validity && `valid ${p.validity}`].filter(Boolean).join(', '), amount, currency: 'eur', megabytes: p.megabytes, days: p.days, coverage: p.coverage });
          job.added++;
        } else if (old.amount !== amount || old.currency !== 'eur') {
          setOfferPrice(old.id, amount, 'eur');
          job.changed++;
        }
      }
      if (!found) job.missing.push(country);
      job.done++;
    }
  } catch (e) {
    job.error = describeError(e).error;
  }
  job.running = false;
  job.finishedAt = new Date().toISOString();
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
  megabytes: number;
  days: number;
  coverage: string[];
  /** In the smallest unit of the currency asked for: what the customer pays. */
  amount: number;
  currency: string;
}

/** The price list in one currency. An offer that cannot be converted right now is left out. */
export function offersIn(currency: string): PublicOffer[] {
  const mode = client().describe().mode;
  return listOffers()
    .filter((o) => o.active && o.mode === mode && (o.esimVariant !== ACCESS_VARIANT || accessReady()))
    .flatMap((o) => {
      const amount = priceIn(o.amount, o.currency, currency);
      return amount === null ? [] : [{ id: o.id, destination: o.destination, name: o.planName, summary: o.planSummary, megabytes: o.megabytes, days: o.days, coverage: o.coverage, amount, currency }];
    })
    .sort((x, y) => x.amount - y.amount);
}

/** What the store may sell right now. Empty unless a way to pay is fully set up. */
export function publicOffers(currency: string): PublicOffer[] {
  try {
    return payWays().length ? offersIn(currency) : [];
  } catch (e) {
    console.error('[store]', e instanceof Error ? e.message : e);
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
/** The owner hears that a payment page is broken, at most once an hour. */
async function checkoutBroken(provider: Provider, why: string): Promise<void> {
  if (Date.now() - lastCheckoutAlert < HOUR) return;
  lastCheckoutAlert = Date.now();
  await alertOwner('Payment is not working in the store', ['A customer could not open the payment page.', `${PROVIDER[provider]} said: ${why}`, `Payments: ${siteUrl()}/admin`]);
}

const STRIPE_LOCALES = 'bg cs da de el en es et fi fr hr hu it lt lv mt nl pl pt ro ru sk sl sv tr'.split(' ');

/** Open the provider's payment page. Answers its address and the provider's id for the payment. */
async function openCheckout(provider: Provider, x: { offer: Offer; reference: string; tag: string; title: string; summary: string; unit: number; quantity: number; currency: string; email: string; name: string; successUrl: string; cancelUrl: string; locale: string; invoice: boolean }): Promise<{ id: string; url: string }> {
  if (provider === 'revolut') {
    const o = await revolut.createOrder({ reference: x.reference, amount: x.unit * x.quantity, currency: x.currency, description: x.quantity > 1 ? `${x.quantity} × ${x.title}` : x.title, email: x.email, name: x.name, redirectUrl: x.successUrl, item: { id: x.offer.id, name: x.title, description: x.summary, unit: x.unit, quantity: x.quantity, url: `${siteUrl()}${placePath(x.offer.destination)}` } });
    return { id: o.id, url: o.checkoutUrl };
  }
  const session = (product: string) => stripe.checkout({
    product, reference: x.reference, name: x.title, description: x.summary, amount: x.unit, quantity: x.quantity, currency: x.currency, email: x.email,
    successUrl: x.successUrl, cancelUrl: x.cancelUrl, metadata: { [x.tag]: x.reference }, invoice: x.invoice,
    locale: x.locale === 'no' ? 'nb' : STRIPE_LOCALES.includes(x.locale) ? x.locale : 'auto',
  });
  const product = syncedProduct(x.offer.id);
  try {
    return await session(product);
  } catch (e) {
    // Someone removed or archived the product in Stripe: the sale goes on without it.
    if (product && e instanceof StripeError && (e.status === 400 || e.status === 404)) return session('');
    throw e;
  }
}

const PRICE_MOVED = 'The price has just been updated. Check it and try again.';

/** A visitor chose a plan: open the payment page for it. Nothing is ordered here. */
export async function startPurchase(raw: { offerId?: unknown; provider?: unknown; currency?: unknown; amount?: unknown; locale?: unknown; agreed?: unknown; extend?: unknown }, ip: string, me: Customer | null): Promise<BuyResult> {
  // Name and address come from the account: the address is proven, so the eSIM cannot go astray.
  if (me && termsDue(me)) return { ok: false, status: 401, message: 'Please read and accept the new terms before your next purchase. The eSIMs you already have keep working.' };
  if (!me || !canBuy(me)) return { ok: false, status: 401, message: 'Create your account or sign in to buy an eSIM.' };
  if (raw.agreed !== true) return { ok: false, status: 400, message: 'Tick the box to go on.' };
  const { name, email } = me;
  const mode = client().describe().mode;
  const provider = payWays().find((w) => w === raw.provider);
  if (!provider) return { ok: false, status: 400, message: 'Card payment is not available right now. Please try again later, or contact us.' };
  const offer = getOffer(String(raw.offerId || ''));
  if (!offer || !offer.active || offer.mode !== mode) return { ok: false, status: 400, message: 'This plan is not on sale right now. Choose another one.' };
  // Adding a plan: only to an eSIM of this customer that can still take one.
  const esim = raw.extend ? extendable(String(raw.extend), me) : null;
  if (raw.extend && (!esim || esim.esimVariant !== offer.esimVariant)) return { ok: false, status: 400, message: 'No plan can be added to this eSIM.' };
  if (purchasesBy(ip, new Date(Date.now() - HOUR).toISOString()) >= 10) return { ok: false, status: 429, message: 'Too many attempts. Try again in an hour.' };

  // The customer pays exactly what the page showed them, or is asked to look again.
  const currency = storeCurrencies().find((c) => c === raw.currency) || offer.currency;
  const amount = priceIn(offer.amount, offer.currency, currency);
  if (amount === null || amount !== Number(raw.amount)) return { ok: false, status: 409, message: PRICE_MOVED };

  // eSIM Access adds only some plans to an eSIM. Asked before any money is taken.
  if (esim?.esimVariant === ACCESS_VARIANT && !(await addableTo(esim).then((fits) => fits(offer), () => false))) return { ok: false, status: 424, message: 'No plan can be added to this eSIM.' };

  // Never take money for a plan the supplier no longer lists.
  const found = await lookupPlan(offer.esimVariant, offer.planReference).catch(() => null);
  if (!found) return { ok: false, status: 424, message: 'This plan is not on sale right now. Choose another one.' };

  const purchase = createPurchase({
    name,
    email,
    ip,
    offerId: offer.id,
    provider,
    mode,
    destination: offer.destination,
    esimVariant: offer.esimVariant,
    planReference: offer.planReference,
    planName: offer.planName,
    amount,
    currency,
    extendsOrder: esim?.id,
    agreedAt: new Date().toISOString(),
  });
  try {
    const session = await openCheckout(provider, {
      offer,
      reference: purchase.id,
      tag: 'esim_purchase',
      title: `Travel eSIM: ${offer.planName}`,
      summary: offer.planSummary,
      unit: amount,
      quantity: 1,
      currency,
      email,
      name,
      successUrl: `${siteUrl()}/paid/${purchase.token}`,
      cancelUrl: `${siteUrl()}${esim ? `/account/plan/${esim.id}` : placePath(offer.destination)}`,
      locale: String(raw.locale || ''),
      invoice: false,
    });
    updatePurchase(purchase.id, { sessionId: session.id });
    return { ok: true, status: 200, message: 'Taking you to the payment page…', checkoutUrl: session.url };
  } catch (e) {
    const why = reason(e, provider);
    updatePurchase(purchase.id, { status: 'expired', error: why });
    await checkoutBroken(provider, why);
    return { ok: false, status: 424, message: 'Card payment is not available right now. Please try again later, or contact us.' };
  }
}

/** An eSIM of this customer that is ready and not ended or being cancelled, or null. */
export function extendable(orderId: string, me: Customer): FirstyOrder | null {
  const o = getOrder(orderId);
  return o && o.customerEmail.toLowerCase() === me.email && o.status === 'complete' && !o.terminatedAt && o.cancelState !== 'asked' && o.cancelState !== 'done' && o.mode === client().describe().mode ? o : null;
}

// ----------------------- The catalogue in Stripe -----------------------------
// Every plan on sale is a product in Stripe, with its price as the default
// price, so reports and receipts there name the plan. The store's own list
// decides: a change made in Stripe is not read back. Revolut has no catalogue
// for one-time products; there each order carries the plan as a line.

const productId = (offerId: string) => `esim_${offerId.replace(/-/g, '')}`;
/** Which Stripe account the products were sent to: another key may be another account. */
const stripeAccount = () => crypto.createHash('sha256').update(getSecret(KEY)).digest('hex').slice(0, 16);

let productsReady = false;
function products() {
  const d = database();
  if (!productsReady) d.exec("CREATE TABLE IF NOT EXISTS stripe_products (offer_id TEXT NOT NULL, account TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (offer_id, account))");
  productsReady = true;
  return d;
}
function syncedProduct(offerId: string): string {
  return products().prepare('SELECT 1 FROM stripe_products WHERE offer_id = ? AND account = ?').get(offerId, stripeAccount()) ? productId(offerId) : '';
}

function productsToSend() {
  const account = stripeAccount();
  const mode = client().describe().mode;
  const have = new Map((products().prepare('SELECT offer_id, hash FROM stripe_products WHERE account = ?').all(account) as any[]).map((r) => [r.offer_id, r.hash]));
  const all = listOffers().filter((o) => o.mode === mode && (o.active || have.has(o.id))).map((o) => {
    const product = { id: productId(o.id), name: `Travel eSIM: ${o.planName}`, description: o.planSummary || o.planName, active: o.active, amount: o.amount, currency: o.currency, url: `${siteUrl()}${placePath(o.destination)}`, metadata: { esim_offer: o.id, destination: o.destination, megabytes: String(o.megabytes), days: String(o.days) } };
    return { offerId: o.id, product, hash: crypto.createHash('sha256').update(JSON.stringify(product)).digest('hex').slice(0, 32) };
  });
  return { account, total: all.length, open: all.filter((x) => have.get(x.offerId) !== x.hash) };
}

const P = globalThis as unknown as { __esimProducts?: { running: boolean; error: string; waitUntil: number } };
const productState = () => (P.__esimProducts ??= { running: false, error: '', waitUntil: 0 });

export function productsStatus() {
  if (!paymentsStatus().modesMatch) return { total: 0, done: 0, running: false, error: '' };
  const { total, open } = productsToSend();
  return { total, done: total - open.length, running: productState().running, error: productState().error };
}

/** Called every minute by the app's clock, and by "Sync now": sends what changed on the price list to Stripe. */
export async function productsTick(now = Date.now()): Promise<void> {
  const s = productState();
  // While the catalogue is being priced, wait for the final prices.
  if (s.running || now < s.waitUntil || !paymentsStatus().modesMatch || pricingJob()?.running) return;
  s.running = true;
  try {
    const { account, open } = productsToSend();
    for (const x of open) {
      if (account !== stripeAccount()) break; // the key was changed meanwhile
      await stripe.saveProduct(x.product);
      products().prepare('INSERT INTO stripe_products (offer_id, account, hash) VALUES (?, ?, ?) ON CONFLICT(offer_id, account) DO UPDATE SET hash = excluded.hash').run(x.offerId, account, x.hash);
    }
    s.error = '';
  } catch (e) {
    s.error = reason(e, 'stripe');
    // A key without the right stays so until the owner changes it: no use asking every minute.
    s.waitUntil = now + (e instanceof StripeError && e.status === 403 ? HOUR : 10 * 60_000);
  } finally {
    s.running = false;
  }
}
export async function syncProductsNow(): Promise<void> {
  productState().waitUntil = 0;
  await productsTick();
}

// ----------------------------- Company orders ------------------------------

export const MAX_WORKERS = 100;

/** What a company's manager may buy, with the business price already worked out for the page. */
export function companyShop(company: Company) {
  return {
    offers: offersIn(company.currency),
    ways: [...payWays(), ...(company.credit > 0 ? ['account' as const] : [])],
    business: businessOffer(),
    credit: company.credit,
    owed: openAccount(company.id, company.currency),
  };
}

/**
 * A manager buys one plan for several workers. By card or Revolut: opens one
 * payment page, and nothing is ordered before it is paid. On account: ordered
 * at once, up to the limit the owner gave the company.
 */
export async function startBatch(
  raw: { offerId?: unknown; workers?: unknown; provider?: unknown; amount?: unknown },
  by: { email: string; name: string },
  company: Company,
): Promise<{ status: number; error?: string; checkoutUrl?: string; work?: () => Promise<void> }> {
  const no = (status: number, error: string) => ({ status, error });
  const list = Array.isArray(raw.workers) ? raw.workers : [];
  if (!list.length) return no(400, 'Add at least one worker.');
  if (list.length > MAX_WORKERS) return no(400, `At most ${MAX_WORKERS} workers in one order.`);
  const workers: { name: string; email: string }[] = [];
  const seen = new Set<string>();
  for (const w of list as any[]) {
    const one = { name: text(w?.name, 120), email: text(w?.email, 200).toLowerCase() };
    if (!one.name) return no(400, `Enter a name for ${one.email || 'every worker'}.`);
    if (!EMAIL.test(one.email)) return no(400, `The email address of ${one.name} does not look right.`);
    if (seen.has(one.email)) return no(400, `${one.email} is in the list twice.`);
    seen.add(one.email);
    workers.push(one);
  }
  const shop = companyShop(company);
  const provider = shop.ways.find((w) => w === raw.provider);
  if (!provider) return no(400, 'Choose how to pay.');
  const offer = getOffer(String(raw.offerId || ''));
  const mode = client().describe().mode;
  const listed = priceIn(offer?.amount || 0, offer?.currency || '', company.currency);
  if (!offer || !offer.active || offer.mode !== mode || listed === null) return no(400, 'This plan is not on sale right now. Choose another one.');
  const unit = businessPrice(listed, workers.length, shop.business.from, shop.business.discount);
  const amount = unit * workers.length;
  if (amount !== Number(raw.amount)) return no(409, PRICE_MOVED);
  if (!(await lookupPlan(offer.esimVariant, offer.planReference).catch(() => null))) return no(424, `${supplierOf(offer.esimVariant)} does not offer this plan right now. Choose another one, or try again later.`);

  // The limit is checked and used in one step, so two orders at once cannot both take the last of it.
  const batch = inTransaction(() => {
    if (provider === 'account' && openAccount(company.id, company.currency) + amount > company.credit) return null;
    const b = createBatch({ companyId: company.id, createdBy: by.email, provider, mode, planName: offer.planName, quantity: workers.length, amount, currency: company.currency });
    for (const w of workers) {
      const p = createPurchase({ ...w, ip: '', offerId: offer.id, provider, batchId: b.id, mode, destination: offer.destination, esimVariant: offer.esimVariant, planReference: offer.planReference, planName: offer.planName, amount: unit, currency: company.currency });
      if (provider === 'account') claimPurchase(p.id, 'pending', 'paid');
    }
    return b;
  });
  if (!batch) return no(400, `This order goes over your company’s limit of ${money(company.credit, company.currency)} on account. Pay by card, or contact us.`);
  if (provider === 'account') {
    claimBatch(batch.id, 'pending', 'paid');
    return { status: 200, work: () => fulfilBatch(batch.id) };
  }
  try {
    const session = await openCheckout(provider, {
      offer, reference: batch.id, tag: 'esim_batch', title: `Travel eSIM: ${offer.planName}`, summary: offer.planSummary, unit, quantity: workers.length, currency: company.currency,
      email: by.email, name: company.name, successUrl: `${siteUrl()}/admin/company?paid=1`, cancelUrl: `${siteUrl()}/admin/company`, locale: 'en', invoice: true,
    });
    setBatchPayment(batch.id, { sessionId: session.id });
    return { status: 200, checkoutUrl: session.url };
  } catch (e) {
    const why = reason(e, provider);
    claimBatch(batch.id, 'pending', 'expired');
    await checkoutBroken(provider, why);
    return no(424, 'The payment page could not be opened. Nothing was charged or ordered. Try again later.');
  }
}

const running = new Set<string>();
/** Order the eSIMs of a paid company order, one after the other, and tell the owner once. */
export async function fulfilBatch(id: string): Promise<void> {
  const batch = getBatch(id);
  if (!batch || batch.status !== 'paid' || running.has(id)) return;
  running.add(id);
  try {
    const failed: string[] = [];
    let done = 0;
    for (const p of purchasesOfBatch(id)) {
      if (p.status !== 'paid' || p.error || p.orderId) continue;
      const r = await fulfilPurchase(p.id, batch.createdBy, true).catch((e) => ({ order: null, emailed: false, purchase: { error: describeError(e).error } }));
      if (r.order?.status === 'complete') {
        done++;
        if (!r.emailed) failed.push(`${who(p)}: ordered, but the email was not sent`);
      } else failed.push(`${who(p)}: ${r.purchase.error || 'not ordered'}`);
    }
    if (!done && !failed.length) return;
    await alertOwner(failed.length ? `Company order: ${failed.length} of ${batch.quantity} eSIMs need a look` : `Company order: ${done} eSIMs ordered`, [
      `Ordered by: ${batch.createdBy}`,
      `Plan: ${batch.quantity} × ${batch.planName}`,
      `Amount: ${money(batch.amount, batch.currency)}, ${batch.provider === 'account' ? 'on account: send an invoice' : `paid through ${PROVIDER[batch.provider]}`}`,
      ...failed,
      `Payments: ${siteUrl()}/admin#firsty-payments`,
    ]);
  } finally {
    running.delete(id);
  }
}

/** Called by the app's clock: go on with company orders a restart cut short. */
export async function resumeBatches(now = Date.now()): Promise<void> {
  for (const id of stalledBatches(new Date(now - 10 * 60_000).toISOString())) await fulfilBatch(id);
}

// --------------------------- Deliveries from Stripe ------------------------

export interface DeliveryResult {
  status: number;
  /** Work to do once Stripe has its answer: ordering an eSIM takes longer than Stripe waits. */
  work?: () => Promise<void>;
}

const who = (p: Purchase) => `${p.name} (${p.email})`;
const stripeUrl = (p: { provider: Provider; paymentIntent: string; mode: string }) => (p.provider === 'stripe' && p.paymentIntent ? `https://dashboard.stripe.com/${p.mode === 'live' ? '' : 'test/'}payments/${p.paymentIntent}` : '');
const payLink = (p: Purchase) => (p.provider === 'revolut' ? `Revolut order: ${p.paymentIntent || p.sessionId}` : stripeUrl(p) ? `Payment in Stripe: ${stripeUrl(p)}` : '');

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

  const amount = Number(obj.amount_total);
  const currency = String(obj.currency || '').toLowerCase();
  if (type.startsWith('checkout.session.')) {
    const target = findTarget('stripe', String(obj.id || ''), String(obj.client_reference_id || ''));
    // Another product's checkout on the same Stripe account, or one we never opened.
    if (!target) return { status: 200 };
    if (!recordPaymentEvent(eventId, type, target.row.id)) return { status: 200 };
    if (type === 'checkout.session.expired') return { status: 200, work: notPaid(target, '') };
    if (type === 'checkout.session.async_payment_failed') return { status: 200, work: notPaid(target, 'The payment failed.') };
    // completed, or a delayed payment that has now succeeded
    if (String(obj.payment_status || '') !== 'paid') return { status: 200 };
    return { status: 200, work: confirmPaid(target, { amount, currency, live: !!obj.livemode, paymentId: String(obj.payment_intent || '') }) };
  }
  if (type === 'charge.refunded' || type === 'charge.dispute.created') {
    const intent = String(obj.payment_intent || '');
    const target = findPaid(intent);
    if (!target || !recordPaymentEvent(eventId, type, target.row.id)) return { status: 200 };
    if (type === 'charge.dispute.created') {
      return { status: 200, work: async () => void (await alertOwner(`Payment disputed: ${label(target)}`, [`Plan: ${target.row.planName}`, `Amount: ${money(target.row.amount, target.row.currency)}`, 'The card holder disputed this payment. Answer the dispute in Stripe.', `Payment: ${intent}`])) };
    }
    return { status: 200, work: refunded(target, Number(obj.amount_refunded) || 0) };
  }
  return { status: 200 };
}

// ------------- What both providers' deliveries come down to ---------------

type Target = { kind: 'one'; row: Purchase } | { kind: 'batch'; row: Batch };
type Work = (() => Promise<void>) | undefined;
const label = (t: Target) => (t.kind === 'one' ? who(t.row) : `${t.row.quantity} eSIMs for ${t.row.createdBy}`);

/** The purchase or company order a payment page was opened for. */
function findTarget(provider: Provider, sessionId: string, reference: string): Target | null {
  const one = findPurchaseBySession(sessionId) || getPurchase(reference);
  const batch = one ? null : findBatchBySession(sessionId) || getBatch(reference);
  const row = one || batch;
  // The provider's own id has to be the one we were given (or not be stored yet).
  if (!row || row.provider !== provider || (row.sessionId && row.sessionId !== sessionId)) return null;
  // A worker's line in a company order is never paid by itself.
  if (one?.batchId) return null;
  return one ? { kind: 'one', row: one } : { kind: 'batch', row: batch! };
}

function findPaid(paymentId: string): Target | null {
  const one = findPurchaseByIntent(paymentId);
  if (one) return { kind: 'one', row: one };
  const batch = findBatchByIntent(paymentId);
  return batch ? { kind: 'batch', row: batch } : null;
}

const claim = (t: Target, from: 'pending' | 'expired', to: 'paid' | 'expired') => (t.kind === 'one' ? claimPurchase(t.row.id, from, to) : claimBatch(t.row.id, from, to));

function notPaid(t: Target, error: string): Work {
  if (!claim(t, 'pending', 'expired') || !error) return undefined;
  if (t.kind === 'one') updatePurchase(t.row.id, { error });
  return async () => void (await alertOwner(`Payment failed: ${label(t)}`, [`Plan: ${t.row.planName}`, `Amount: ${money(t.row.amount, t.row.currency)}`, 'Nothing was ordered.']));
}

/** A verified payment: order what it was for, once. A payment that does not match orders nothing. */
function confirmPaid(t: Target, paid: { amount: number; currency: string; live: boolean; paymentId: string }): Work {
  const { row } = t;
  if (paid.amount !== row.amount || paid.currency !== row.currency || paid.live !== (row.mode === 'live')) {
    if (t.kind === 'one') updatePurchase(row.id, { error: `${PROVIDER[row.provider]} reported a payment that does not match this purchase. Nothing was ordered.` });
    return async () => void (await alertOwner(`Payment does not match: ${label(t)}`, [`Expected: ${money(row.amount, row.currency)} (${row.mode})`, `${PROVIDER[row.provider]} reported: ${money(paid.amount || 0, paid.currency || row.currency)} (${paid.live ? 'live' : 'test'})`, `Nothing was ordered. Look at the payment in ${PROVIDER[row.provider]}.`]));
  }
  // A verified payment counts even when the checkout was already written off as not paid.
  if (!claim(t, 'pending', 'paid') && !claim(t, 'expired', 'paid')) return undefined;
  if (t.kind === 'batch') {
    setBatchPayment(row.id, { paymentIntent: paid.paymentId });
    return () => fulfilBatch(row.id);
  }
  updatePurchase(row.id, { paymentIntent: paid.paymentId, paidAt: new Date().toISOString(), error: '' });
  return () => fulfilPurchase(row.id, 'card payment').then(() => undefined);
}

/** The provider says this much of a payment was given back, in all. Refunds made here are already recorded. */
function refunded(t: Target, total: number): Work {
  const known = t.kind === 'one' ? (t.row.status === 'refunded' ? t.row.amount : 0) : purchasesOfBatch(t.row.id).filter((p) => p.status === 'refunded').reduce((n, p) => n + p.amount, 0);
  if (total <= known) return undefined;
  const all = total >= t.row.amount;
  if (t.kind === 'one') updatePurchase(t.row.id, { refundedAt: new Date().toISOString(), ...(all ? { status: 'refunded' as const } : {}) });
  else if (all) claimBatch(t.row.id, 'paid', 'refunded');
  return async () =>
    void (await alertOwner(`Refunded ${money(total, t.row.currency)}: ${label(t)}`, [
      `Plan: ${t.row.planName}`,
      `Paid: ${money(t.row.amount, t.row.currency)}`,
      'A refund does not cancel an eSIM. If it should stop working, cancel it at its supplier.',
    ]));
}

// --------------------------- Deliveries from Revolut -----------------------

/**
 * Revolut's delivery only names an order. The order itself is read from
 * Revolut before anything is believed. An answer in the 400s makes Revolut
 * deliver again later.
 */
export async function receiveRevolutDelivery(rawBody: string, signature: string | null, timestamp: string | null): Promise<DeliveryResult> {
  const secret = getSecret(R_SECRET);
  if (!secret) return { status: 410 };
  if (!verifyRevolutDelivery(signature, timestamp, rawBody, secret)) return { status: 401 };
  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400 };
  }
  if (String(event?.event || '').startsWith('DISPUTE_')) {
    return { status: 200, work: async () => void (await alertOwner('A payment is disputed in Revolut', ['Answer it in Revolut Business, under Merchant, Disputes.'])) };
  }
  const id = String(event?.order_id || '');
  if (!id) return { status: 200 };
  try {
    return { status: 200, work: await syncRevolut(id) };
  } catch (e) {
    console.error('[revolut]', reason(e, 'revolut'));
    return { status: 424 };
  }
}

/** Read an order from Revolut and act on it. Safe to repeat: each step happens once. */
async function syncRevolut(id: string): Promise<Work> {
  const o = await revolut.getOrder(id);
  if (o.type === 'refund') {
    const t = o.state === 'completed' ? findPaid(o.relatedId) : null;
    return t ? refunded(t, (await revolut.getOrder(o.relatedId)).refunded) : undefined;
  }
  const t = findTarget('revolut', id, '');
  if (!t || o.type !== 'payment') return undefined;
  if (o.state === 'completed') return confirmPaid(t, { amount: o.amount, currency: o.currency, live: revolutMode() === 'live', paymentId: id });
  if (o.state === 'cancelled' || o.state === 'failed') return notPaid(t, '');
  return undefined;
}

/** The buyer is back and Revolut's delivery is not here yet: ask Revolut. */
export async function checkRevolut(sessionId: string): Promise<void> {
  const work = await syncRevolut(sessionId);
  if (work) await work();
}

// --------------------------------- Refunds ---------------------------------

const refundTries = new Map<string, number>();

/** Give a customer their money back, through the provider they paid with. The eSIM itself is not cancelled. */
export async function refundPurchase(id: string, by: string): Promise<Purchase> {
  const p = getPurchase(id);
  if (!p) throw new InputError('Payment not found.');
  if (p.status !== 'paid' && !(p.status === 'fulfilled' && p.orderId)) throw new InputError(p.status === 'refunded' ? 'This payment is already refunded.' : 'There is nothing to refund right now.');
  const payment = p.batchId ? getBatch(p.batchId)?.paymentIntent || '' : p.paymentIntent;
  if (p.provider !== 'account' && !payment) throw new InputError('The payment has no reference to refund.');
  if (p.batchId && getBatch(p.batchId)?.settledAt) throw new InputError('This order is already settled by invoice: send a credit note instead.');
  // Claimed first, so the eSIM cannot be ordered while the money goes back.
  if (!claimPurchase(id, p.status, 'refunded')) throw new InputError('This payment is being worked on. Try again in a minute.');
  // The same key repeats a refund that got no answer; a refused one gets a new key.
  const key = `esim-refund-${id}-${refundTries.get(id) || 0}`;
  try {
    if (p.provider === 'stripe') await stripe.refund(payment, p.amount, key);
    if (p.provider === 'revolut') await revolut.refund(payment, p.amount, p.currency, key);
  } catch (e) {
    updatePurchase(id, { status: p.status });
    if ((e as { status?: number })?.status) refundTries.set(id, (refundTries.get(id) || 0) + 1);
    throw new InputError(`Not refunded. ${reason(e, p.provider)}`);
  }
  const done = updatePurchase(id, { refundedAt: new Date().toISOString() })!;
  await alertOwner(`Refunded ${money(p.amount, p.currency)} to ${p.name}`, [`Customer: ${who(p)}`, `Plan: ${p.planName}`, `By: ${by}`, p.orderId ? 'A refund does not cancel the eSIM. If it should stop working, cancel it at its supplier.' : 'No eSIM was ordered for this payment.', payLink(p)]);
  return done;
}

// ------------------------------- Fulfilment --------------------------------

/**
 * Order the eSIM a payment was made for, and email it. Runs once per payment:
 * a second call while the first is still ordering does nothing, and an order
 * that stopped half way is finished rather than placed again.
 */
export async function fulfilPurchase(id: string, by: string, quiet = false): Promise<{ purchase: Purchase; order: FirstyOrder | null; emailed: boolean }> {
  const before = getPurchase(id);
  if (!before) throw new InputError('Payment not found.');
  if (before.status !== 'paid') throw new InputError(before.status === 'fulfilled' ? 'The eSIM for this payment is already ordered.' : 'This payment is not waiting for an eSIM.');
  if (!claimPurchase(id, 'paid', 'fulfilled')) throw new InputError('The eSIM for this payment is being ordered.');

  if (before.extendsOrder) return fulfilExtension(before);

  // In a company order the owner gets one message for all of it (fulfilBatch).
  const tell: typeof alertOwner = quiet ? async () => ({ delivered: false }) : alertOwner;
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
              note: `${before.batchId ? `Company order, ${batchCompany(before.batchId)}` : 'Payment'} ${money(before.amount, before.currency)}`,
              // The buyer has paid for it.
              confirmPaid: true,
              source: before.batchId ? 'company' : 'paid',
            },
            by,
          );
  } catch (e) {
    const why = describeError(e).error;
    const purchase = updatePurchase(id, { status: 'paid', error: why })!;
    await tell(`PAID, BUT NO eSIM for ${before.name}`, [`Customer: ${who(before)}`, `Plan: ${before.planName}`, `Paid: ${money(before.amount, before.currency)}`, `Reason: ${why}`, `Press “Order the eSIM” on the payment, or refund it there.`, payLink(before), `Payments: ${siteUrl()}/admin`]);
    return { purchase, order: null, emailed: false };
  }

  if (order.status !== 'complete') {
    const purchase = updatePurchase(id, { status: 'paid', orderId: order.id, error: order.error || 'The eSIM order is not finished.' })!;
    if (stillComing(order)) return { purchase, order, emailed: false };
    const topUp = /top-up|balance|payment/i.test(order.error);
    const from = supplierOf(order.esimVariant);
    await tell(`PAID, BUT NO eSIM for ${before.name}${topUp ? `: the ${from} balance needs a top-up` : ''}`, [
      `Customer: ${who(before)}`,
      `Plan: ${before.planName}`,
      `Paid: ${money(before.amount, before.currency)}`,
      `${from} said: ${order.error || 'no answer yet'}`,
      topUp ? `Add credit at ${from}, then press “Order the eSIM” on the payment.` : 'Press “Order the eSIM” on the payment, or refund it there.',
      payLink(before),
      `Payments: ${siteUrl()}/admin`,
    ]);
    return { purchase, order, emailed: false };
  }

  const purchase = updatePurchase(id, { orderId: order.id, error: '' })!;
  const sent = await sendInstallEmail(order.id).catch(() => ({ ok: false }));
  await tell(`Paid ${money(before.amount, before.currency)}: ordered for ${before.name}`, [
    `Customer: ${who(before)}`,
    `Plan: ${before.planName}`,
    `Type: ${order.esimVariant === 'sandbox' ? 'sandbox eSIM, cannot be installed on a phone' : `real eSIM, paid from the ${supplierOf(order.esimVariant)} balance`} (${order.mode === 'live' ? 'Live' : 'Test'})`,
    order.iccid ? `ICCID: ${order.iccid}` : '',
    sent.ok ? 'The install email was sent.' : 'The install email could NOT be sent: send it from Install details on the order.',
    payLink(purchase),
    `Orders: ${siteUrl()}/admin`,
  ]);
  return { purchase, order, emailed: !!sent.ok };
}

// eSIM Access takes an order and prepares the eSIM afterwards. That is no fault,
// so the owner hears of it only when it takes long, and once.
const LATE_MS = 15 * 60_000;
const A = globalThis as unknown as { __esimAccessLate?: Set<string>; __esimAccessBusy?: boolean };
function stillComing(order: FirstyOrder): boolean {
  if (order.esimVariant !== ACCESS_VARIANT || (order.status !== 'ordering' && order.status !== 'esim_ordered')) return false;
  if (Date.now() - Date.parse(order.createdAt) < LATE_MS) return true;
  const told = (A.__esimAccessLate ??= new Set());
  if (told.has(order.id)) return true;
  told.add(order.id);
  return false;
}

/** Finishes orders at eSIM Access that were still being prepared, or got no answer. The same order is asked for, never a new one. */
export async function accessTick(now = Date.now()): Promise<void> {
  if (A.__esimAccessBusy || !accessReady()) return;
  // An order being placed right now is touched within its first minute.
  const waiting = unfinishedOrders(ACCESS_VARIANT, new Date(now - 90_000).toISOString()).filter((o) => now - Date.parse(o.createdAt) < 2 * 86_400_000);
  if (!waiting.length) return;
  A.__esimAccessBusy = true;
  try {
    for (const o of waiting) {
      const paid = purchasesOfOrder(o.id).find((p) => p.status === 'paid' && p.orderId === o.id && !p.extendsOrder);
      if (paid) {
        await fulfilPurchase(paid.id, 'eSIM Access clock').catch((e) => console.error('[esim access]', e instanceof Error ? e.message : e));
        continue;
      }
      const done = await retryOrder(o.id);
      if (stillComing(done)) continue;
      await announceOrder(done);
      if (done.status === 'complete' && done.source !== 'admin' && !done.emailedAt && done.customerEmail) await sendInstallEmail(done.id).catch(() => null);
    }
  } finally {
    A.__esimAccessBusy = false;
  }
}

/** A paid plan for an eSIM the customer already has. The purchase is already claimed. */
async function fulfilExtension(p: Purchase): Promise<{ purchase: Purchase; order: FirstyOrder | null; emailed: boolean }> {
  const order = getOrder(p.extendsOrder);
  try {
    if (!order || order.terminatedAt) throw new InputError('This eSIM has ended, so no plan can be added. Refund the payment.');
    await addPlan(order, p.planReference, p.packageKey, p.id);
  } catch (e) {
    const why = describeError(e).error;
    // After a clear refusal the same key would only repeat it. Without an answer the key stays, so nothing is added twice.
    const refused = isFirstyError(e) && !e.unknownOutcome && e.status > 0;
    const purchase = updatePurchase(p.id, { status: 'paid', error: why, ...(refused ? { packageKey: newKey() } : {}) })!;
    await alertOwner(`PAID, BUT THE PLAN WAS NOT ADDED for ${p.name}`, [`Customer: ${who(p)}`, `Plan: ${p.planName}, for the eSIM ${order?.iccid || p.extendsOrder}`, `Paid: ${money(p.amount, p.currency)}`, `Reason: ${why}`, 'Press “Add the plan” on the payment to try again, or refund it there.', payLink(p), `Payments: ${siteUrl()}/admin`]);
    return { purchase, order: null, emailed: false };
  }
  const purchase = updatePurchase(p.id, { orderId: order.id, error: '' })!;
  const sent = await sendPlanAddedEmail(order, p).catch(() => ({ ok: false }));
  await alertOwner(`Paid ${money(p.amount, p.currency)}: plan added for ${p.name}`, [`Customer: ${who(p)}`, `Plan: ${p.planName}`, order.iccid ? `ICCID: ${order.iccid}` : '', sent.ok ? '' : 'The confirmation email could NOT be sent.', payLink(purchase), `Orders: ${siteUrl()}/admin`]);
  return { purchase, order, emailed: !!sent.ok };
}

// ------------------------------ Cancelling ---------------------------------
// A customer can ask to cancel an eSIM they paid for and have not installed.
// The owner decides: Firsty does not give the cost of an ended eSIM back; eSIM Access does.

/** What would be given back when this eSIM is cancelled. Empty: it cannot be cancelled here. */
export function cancellable(order: FirstyOrder): Purchase[] {
  if (order.status !== 'complete' || order.terminatedAt || order.installedAt || order.activatedAt) return [];
  const paid = purchasesOfOrder(order.id).filter((p) => p.status === 'fulfilled' && p.orderId);
  return paid.length && paid.every((p) => !p.batchId && p.provider !== 'account') ? paid : [];
}

export async function askCancel(orderId: string, me: Customer): Promise<string> {
  const order = extendable(orderId, me);
  const paid = order ? cancellable(order) : [];
  if (!order || !paid.length || !claimCancel(order.id, [''], 'asked')) return 'This eSIM cannot be cancelled here. Contact us and we will help.';
  await alertOwner(`Cancellation asked by ${me.name}`, [`Customer: ${me.name} (${me.email})`, `Plan: ${paid.map((p) => p.planName).join(' + ')}`, `Paid: ${paid.map((p) => money(p.amount, p.currency)).join(' + ')}`, 'No phone has installed it, as far as we were told.', 'Cancel and refund, or decline:', `${siteUrl()}/admin#firsty-payments`]);
  return '';
}

/** The owner agrees: the eSIM is ended first, so a refund never leaves one that still works. Safe to press again. */
export async function acceptCancel(orderId: string, by: string): Promise<void> {
  const order = getOrder(orderId);
  if (order?.cancelState !== 'asked') throw new InputError('This request has already been decided.');
  await terminateEsim(order);
  for (const p of purchasesOfOrder(order.id)) if (p.status === 'fulfilled' && p.orderId) await refundPurchase(p.id, by);
  if (claimCancel(order.id, ['asked'], 'done')) await sendCancelAnswer(order, true).catch(() => null);
}

export async function declineCancel(orderId: string): Promise<void> {
  const order = getOrder(orderId);
  if (!order || !claimCancel(orderId, ['asked'], 'declined')) throw new InputError('This request has already been decided.');
  await sendCancelAnswer(order, false).catch(() => null);
}

export const cancelsForAdmin = () =>
  cancelRequests().map((o) => {
    const paid = purchasesOfOrder(o.id).filter((p) => p.status === 'fulfilled' || p.status === 'refunded');
    return { id: o.id, name: o.customerName, email: o.customerEmail, askedAt: o.cancelAt, plan: paid.map((p) => p.planName).join(' + ') || o.planName, price: paid.map((p) => money(p.amount, p.currency)).join(' + '), installed: !!(o.installedAt || o.activatedAt) };
  });

const batchCompany = (batchId: string) => getBatch(batchId)?.createdBy || '';

/** A payment whose order was finished later (with "Try again" on the order) counts as fulfilled. */
function settled(p: Purchase): Purchase {
  if (p.status === 'paid' && p.orderId && getOrder(p.orderId)?.status === 'complete') return updatePurchase(p.id, { status: 'fulfilled', error: '' }) || p;
  // Ordering takes seconds. A payment still "being ordered" after five minutes was interrupted (the site restarted).
  if (p.status === 'fulfilled' && !p.orderId && Date.now() - new Date(p.updatedAt).getTime() > 5 * 60_000) {
    return updatePurchase(p.id, { status: 'paid', error: p.extendsOrder ? 'Adding the plan was interrupted. Try again: it will not be added twice.' : 'The order was interrupted. Look in the orders list for this customer before ordering again.' }) || p;
  }
  return p;
}

export function purchasesForAdmin(limit = 100) {
  return listPurchases(limit).map((raw) => {
    const { ip: _ip, token: _token, packageKey: _key, ...p } = settled(raw);
    return { ...p, price: money(p.amount, p.currency), stripeUrl: stripeUrl(p) };
  });
}

/** What the buyer's status page shows. */
export function purchaseForBuyer(token: string): { state: 'confirming' | 'preparing' | 'ready' | 'unpaid' | 'refunded'; installToken: string; planName: string; email: string; ask: string; extended: string } | null {
  const raw = getPurchaseByToken(token);
  if (!raw) return null;
  const p = settled(raw);
  // `ask`: the Revolut order to look up while no delivery has come.
  const base = { extended: p.extendsOrder, installToken: '', planName: p.planName, email: p.email, ask: p.status === 'pending' && p.provider === 'revolut' ? p.sessionId : '' };
  if (p.status === 'fulfilled' && p.orderId && getOrder(p.orderId)?.status === 'complete') return { ...base, state: 'ready', installToken: ensureInstallToken(p.orderId) };
  if (p.status === 'fulfilled' || p.status === 'paid') return { ...base, state: 'preparing' };
  if (p.status === 'refunded') return { ...base, state: 'refunded' };
  if (p.status === 'expired') return { ...base, state: 'unpaid' };
  return { ...base, state: 'confirming' };
}

/** A company's orders with their workers, for its manager and for the owner. */
export function companyOrders(companyId: string) {
  return batchesOf(companyId).map((b) => ({
    id: b.id, createdAt: b.createdAt, createdBy: b.createdBy, provider: b.provider, status: b.status, planName: b.planName, quantity: b.quantity, price: money(b.amount, b.currency), settledAt: b.settledAt,
    workers: purchasesOfBatch(b.id).map(settled).map((p) => {
      const order = p.orderId ? getOrder(p.orderId) : null;
      const ready = order?.status === 'complete';
      return { id: p.id, name: p.name, email: p.email, state: p.status === 'refunded' ? 'refunded' : ready ? 'ready' : p.status === 'pending' ? 'unpaid' : p.status === 'expired' ? 'expired' : p.error ? 'problem' : 'preparing', installToken: ready ? ensureInstallToken(order!.id) : '', installedAt: order?.installedAt || '', emailedAt: order?.emailedAt || '' };
    }),
  }));
}

/** The eSIM order of one worker, only when it belongs to this company. */
export function companyWorkerOrder(companyId: string, purchaseId: string): string {
  const p = getPurchase(purchaseId);
  return p?.batchId && getBatch(p.batchId)?.companyId === companyId ? p.orderId : '';
}
