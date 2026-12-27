// Firsty eSIMs for /admin: order an eSIM for a customer, put a data
// package on it, and show what the customer needs to install it.
//
// Server only. The credentials are FIRSTY_CLIENT_ID / FIRSTY_CLIENT_SECRET /
// FIRSTY_MODE in the settings store (Settings, Integrations, Firsty).
//
// Kept apart from the rest of the site (client.ts imports nothing, this file
// only the settings reader and the QR library) so it can move to its own
// service later.
import QRCode from 'qrcode';
import { getSecret } from '@/lib/settings';
import { createFirstyClient, FirstyError, type FirstyClient, type FirstyMode, isFirstyError } from './client';
import { accessKeys, accessReady, accessStatus, type AccessStatus } from './access';
import { ACCESS_NAME, ACCESS_VARIANT, accessCancel, accessEsim, accessOrder, accessPlan, accessPlanReference, accessPlans, accessTopUp, accessTopUps, type AccessEsim, type AccessPlan } from './esimaccess';
import { createOrder, getOrder, listOrders, newKey, updateOrder, type FirstyOrder } from './store';

export { FirstyError } from './client';
export { ACCESS_VARIANT } from './esimaccess';
export type { FirstyOrder } from './store';

/** Free mock eSIM: never installs on a phone. */
export const SANDBOX_VARIANT = 'sandbox';
/** Real eSIM, paid from the Firsty balance (on the test account too). */
export const REAL_VARIANT = 'travel_ota';
/** The only test plan that sandbox eSIMs can take a package from, for now. */
export const SANDBOX_PLAN = 'SG050GB030DGLN';
/** A Firsty test account holds this many eSIMs in all, terminated ones included. */
export const TEST_ESIM_LIMIT = 25;
export const TOP_UP_URL = 'https://partner-area.test.firsty.app/telco-billing/top-up';

/** Who an eSIM of this type is bought from. */
export const supplierOf = (esimVariant: string) => (esimVariant === ACCESS_VARIANT ? ACCESS_NAME : 'Firsty');

const OFFERED_VARIANTS = [SANDBOX_VARIANT, REAL_VARIANT];

function mode(): FirstyMode {
  return getSecret('FIRSTY_MODE').trim().toLowerCase() === 'live' ? 'live' : 'test';
}

// One client per process, so every route shares one token (Next bundles routes
// separately; a module-level variable would give each its own).
const G = globalThis as unknown as { __rhcFirsty?: FirstyClient };
/** The API client for the stored credentials and environment. For this folder's own modules. */
export function client(): FirstyClient {
  if (!G.__rhcFirsty) {
    G.__rhcFirsty = createFirstyClient({
      credentials: () => ({
        clientId: getSecret('FIRSTY_CLIENT_ID').trim(),
        clientSecret: getSecret('FIRSTY_CLIENT_SECRET').trim(),
        mode: mode(),
      }),
    });
  }
  return G.__rhcFirsty;
}

// ------------------------------- Catalogue -------------------------------

export interface Variant {
  esimVariant: string;
  name: string;
  description: string;
  /** Paid from the balance. Everything is on live; on test, everything but the sandbox. */
  paid: boolean;
  /** Its plans are read per destination (plansFor), not listed in the overview. */
  byDestination: boolean;
}

export interface Plan {
  planReference: string;
  name: string;
  type: string;
  region: string;
  allowance: string;
  validity: string;
  recurring: boolean;
  /** How often a recurring plan's allowance comes back, e.g. "1 day". Empty for a one-off plan. */
  renewal: string;
  megabytes: number;
  days: number;
  /** Two-letter codes of the countries it works in. */
  coverage: string[];
  /** What it costs us in US cents, where the supplier says so. Never leaves the admin. */
  cost?: number;
}

function amount(a: any): string {
  if (!a || typeof a.count !== 'number') return '';
  const unit = String(a.unit || '').toLowerCase();
  // Firsty's plans count 1000 MB to the GB.
  if (unit === 'mb') return a.count >= 1000 ? `${+(a.count / 1000).toFixed(1)} GB` : `${a.count} MB`;
  return `${a.count} ${unit}`.trim();
}

function period(v: any): string {
  if (!v || typeof v.count !== 'number') return '';
  const unit = String(v.unit || 'day');
  return `${v.count} ${unit}${v.count === 1 ? '' : 's'}`;
}

function days(v: any): number {
  const each = { day: 1, week: 7, month: 30, year: 365 }[String(v?.unit || 'day').toLowerCase().replace(/s$/, '')];
  return each && typeof v?.count === 'number' ? v.count * each : 0;
}

function toPlan(p: any): Plan {
  return {
    planReference: String(p?.planReference || ''),
    name: String(p?.name || p?.planReference || ''),
    type: String(p?.type || ''),
    region: String(p?.coverage?.regionName || ''),
    allowance: amount(p?.allowance),
    validity: period(p?.validity),
    recurring: !!p?.recurring,
    renewal: p?.recurring ? period(p?.renewal) : '',
    megabytes: megabytes(p),
    days: days(p?.validity),
    coverage: (Array.isArray(p?.coverage?.countryCodes) ? p.coverage.countryCodes : []).map((c: unknown) => String(c).toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c)),
  };
}

/** Rows of a paged list, up to maxPages pages of 100. `more` says the list goes on past what was read. */
async function listPaged(path: string, query: Record<string, string | number | undefined>, maxPages = 5): Promise<{ rows: any[]; more: boolean }> {
  const rows: any[] = [];
  let cursor: string | undefined;
  let more = false;
  for (let page = 0; page < maxPages; page++) {
    const res: any = await client().request('GET', path, { query: { ...query, limit: 100, cursor } });
    if (Array.isArray(res?.data)) rows.push(...res.data);
    more = !!(res?.pagination?.hasMore && res.pagination.nextCursor);
    if (!more) break;
    cursor = String(res.pagination.nextCursor);
  }
  return { rows, more };
}

async function listAll(path: string, query: Record<string, string | number | undefined>, maxPages = 5): Promise<any[]> {
  return (await listPaged(path, query, maxPages)).rows;
}

// ---- The second supplier, as one more eSIM type

const ACCESS: Variant = { esimVariant: ACCESS_VARIANT, name: ACCESS_NAME, description: '', paid: true, byDestination: true };

const fromAccess = (p: AccessPlan): Plan => ({
  planReference: p.planReference, name: p.name, type: 'data', region: p.region,
  allowance: amount({ unit: 'mb', count: p.megabytes }), validity: period({ unit: 'day', count: p.days }),
  recurring: false, renewal: '', megabytes: p.megabytes, days: p.days, coverage: p.coverage, cost: p.cost,
});

/** The eSIM type, when it can be ordered now. A fault at one supplier does not stop the other. */
async function variantOf(esimVariant: string): Promise<Variant | null> {
  if (esimVariant === ACCESS_VARIANT) return accessReady() ? ACCESS : null;
  return (await catalogue()).variants.find((v) => v.esimVariant === esimVariant) || null;
}

const planReferenceOf = (esimVariant: string, raw: unknown) => (esimVariant === ACCESS_VARIANT ? accessPlanReference(clean(raw, 41)) : clean(raw, 14));

interface Catalogue {
  variants: Variant[];
  plans: Record<string, Plan[]>;
}

// The catalogue changes rarely: read it at most every 5 minutes per environment and client.
const CATALOGUE_TTL_MS = 5 * 60_000;
const catalogues = new Map<string, { at: number; value: Catalogue }>();

async function catalogue(fresh = false): Promise<Catalogue> {
  const d = client().describe();
  const key = `${d.baseUrl}|${d.clientId}`;
  const hit = catalogues.get(key);
  if (!fresh && hit && Date.now() - hit.at < CATALOGUE_TTL_MS) return hit.value;

  const listed: any = await client().request('GET', '/catalog/esim-variants');
  const variants: Variant[] = (Array.isArray(listed?.data) ? listed.data : [])
    .filter((v: any) => OFFERED_VARIANTS.includes(String(v?.esimVariant)))
    .map((v: any) => ({
      esimVariant: String(v.esimVariant),
      name: String(v.name || v.esimVariant),
      description: String(v.description || ''),
      paid: d.mode === 'live' || v.esimVariant !== SANDBOX_VARIANT,
      byDestination: !(d.mode === 'test' && v.esimVariant === SANDBOX_VARIANT),
    }))
    .sort((a: Variant, b: Variant) => OFFERED_VARIANTS.indexOf(a.esimVariant) - OFFERED_VARIANTS.indexOf(b.esimVariant));

  // Real eSIM types have thousands of plans: those are read per destination (plansFor),
  // never as one list. Only the sandbox type on the test account has its plan here.
  const plans: Record<string, Plan[]> = {};
  for (const v of variants) {
    if (v.byDestination) {
      plans[v.esimVariant] = [];
      continue;
    }
    // Sandbox eSIMs on the test account can only take this one plan for now.
    const rows = await listAll('/catalog/packages', { esimVariant: v.esimVariant, types: 'data', planReferences: SANDBOX_PLAN });
    plans[v.esimVariant] = rows.map(toPlan).filter((p) => p.planReference === SANDBOX_PLAN);
  }

  const value = { variants, plans };
  catalogues.set(key, { at: Date.now(), value });
  return value;
}

// --------------------------- Plans per destination ------------------------

export interface DestinationPlans {
  plans: Plan[];
  /** Firsty has more plans for this destination than were read. */
  more: boolean;
}

const destinationPlans = new Map<string, { at: number; value: DestinationPlans }>();

/** Megabytes of a plan's allowance, for sorting. */
const megabytes = (p: any) => (String(p?.allowance?.unit || '').toLowerCase() === 'mb' && typeof p?.allowance?.count === 'number' ? p.allowance.count : 0);

/**
 * The data plans of one eSIM type that work in a country (its two-letter code),
 * or the plans covering every country (`global`). The country's own plans come
 * first, then plans covering several countries; smaller allowances first.
 */
export async function plansFor(rawVariant: unknown, rawDestination: unknown, fresh = false): Promise<DestinationPlans> {
  const esimVariant = clean(rawVariant, 50);
  const destination = clean(rawDestination, 6).toLowerCase();
  if (!esimVariant) throw new InputError('Choose the eSIM type.');
  if (!/^([a-z]{2}|global)$/.test(destination)) throw new InputError('Choose the destination.');

  const variant = await variantOf(esimVariant);
  if (!variant) throw new InputError('This eSIM type cannot be ordered right now.');
  if (!variant.byDestination) return { plans: (await catalogue()).plans[esimVariant] || [], more: false };

  const d = client().describe();
  const key = `${d.baseUrl}|${d.clientId}|${esimVariant}|${destination}`;
  const hit = destinationPlans.get(key);
  if (!fresh && hit && Date.now() - hit.at < CATALOGUE_TTL_MS) return hit.value;

  if (esimVariant === ACCESS_VARIANT) {
    const value = { plans: (await accessPlans(accessKeys(), destination)).map(fromAccess), more: false };
    destinationPlans.set(key, { at: Date.now(), value });
    return value;
  }

  const { rows, more } = await listPaged('/catalog/packages', { esimVariant, types: 'data', countryCode: destination }, 10);
  const single = (p: any) => (Array.isArray(p?.coverage?.countryCodes) && p.coverage.countryCodes.length === 1 ? 0 : 1);
  rows.sort(
    (a, b) =>
      single(a) - single(b) ||
      String(a?.coverage?.regionName || '').localeCompare(String(b?.coverage?.regionName || '')) ||
      megabytes(a) - megabytes(b) ||
      (a?.validity?.count || 0) - (b?.validity?.count || 0) ||
      Number(!!a?.recurring) - Number(!!b?.recurring),
  );
  const value = { plans: rows.map(toPlan).filter((p) => p.planReference), more };
  destinationPlans.set(key, { at: Date.now(), value });
  return value;
}

/** One plan of an eSIM type, read from Firsty by its reference. Null when it cannot be ordered. */
async function findPlan(esimVariant: string, planReference: string): Promise<Plan | null> {
  if (esimVariant === ACCESS_VARIANT) {
    const p = await accessPlan(accessKeys(), planReference);
    return p && fromAccess(p);
  }
  if (!/^[A-Za-z0-9]{1,14}$/.test(planReference)) return null;
  const res: any = await client().request('GET', '/catalog/packages', { query: { esimVariant, types: 'data', planReferences: planReference, limit: 100 } });
  const row = (Array.isArray(res?.data) ? res.data : []).find((p: any) => String(p?.planReference) === planReference);
  return row ? toPlan(row) : null;
}

/** A plan of an eSIM type by its reference, with whether that type is paid. Null when it cannot be ordered. */
export async function lookupPlan(rawVariant: unknown, rawPlan: unknown): Promise<{ plan: Plan; variant: Variant } | null> {
  const esimVariant = clean(rawVariant, 50);
  const planReference = planReferenceOf(esimVariant, rawPlan);
  const variant = await variantOf(esimVariant);
  if (!variant) return null;
  const plan = variant.byDestination ? await findPlan(esimVariant, planReference) : ((await catalogue()).plans[esimVariant] || []).find((p) => p.planReference === planReference) || null;
  return plan ? { plan, variant } : null;
}

// ------------------------------- Overview --------------------------------

export interface Overview {
  configured: boolean;
  connected: boolean;
  mode: FirstyMode;
  clientId: string;
  error: string;
  variants: Variant[];
  plans: Record<string, Plan[]>;
  /** eSIMs on the Firsty account, and the test account's ceiling (null on live). */
  /** `more`: the account has more eSIM customers than were counted. */
  esims: { count: number | null; limit: number | null; more: boolean };
  topUpUrl: string;
  /** The second supplier; null when it is not set up. */
  access: AccessStatus | null;
  orders: PublicOrder[];
}

/** What the admin page gets of an order: no idempotency keys. */
export type PublicOrder = Omit<FirstyOrder, 'esimKey' | 'packageKey'> & { sandbox: boolean };

export function publicOrder(o: FirstyOrder): PublicOrder {
  const { esimKey: _e, packageKey: _p, ...rest } = o;
  return { ...rest, sandbox: o.esimVariant === SANDBOX_VARIANT };
}

export function describeError(e: unknown): { error: string; code: string; requestId: string; fieldErrors: { field: string; detail: string }[] } {
  if (isFirstyError(e)) {
    const error =
      e.status === 402 && !e.code.startsWith('esimaccess')
        ? 'The Firsty balance needs a top-up. Only the account owner can add credit, in the Firsty partner area.'
        : e.fieldErrors.length
          ? `${e.title}: ${e.fieldErrors.map((f) => f.detail || f.field).join('; ')}`
          : e.message;
    return { error, code: e.code, requestId: e.requestId, fieldErrors: e.fieldErrors };
  }
  return { error: e instanceof Error ? e.message : 'Unexpected error', code: 'internal', requestId: '', fieldErrors: [] };
}

export async function getOverview(fresh = false): Promise<Overview> {
  const d = client().describe();
  const base: Overview = {
    configured: d.configured,
    connected: false,
    mode: d.mode,
    clientId: d.clientId,
    error: '',
    variants: [],
    plans: {},
    esims: { count: null, limit: d.mode === 'test' ? TEST_ESIM_LIMIT : null, more: false },
    topUpUrl: TOP_UP_URL,
    access: null,
    orders: listOrders().map(publicOrder),
  };
  if (!d.configured) return base;
  const second = accessStatus(fresh); // both suppliers at the same time
  try {
    const cat = await catalogue(fresh);
    base.variants = accessReady() ? [...cat.variants, ACCESS] : cat.variants;
    base.plans = cat.plans;
    base.connected = true;
    const profiles = await listPaged('/profiles', {});
    base.esims.count = profiles.rows.length;
    base.esims.more = profiles.more;
  } catch (e) {
    base.error = describeError(e).error;
  }
  base.access = await second;
  return base;
}

// -------------------------------- Ordering --------------------------------

export interface OrderInput {
  customerName: string;
  customerEmail?: string;
  customerRef?: string;
  note?: string;
  languageCode?: string;
  esimVariant: string;
  planReference: string;
  /** Must be true for a real (paid) eSIM. */
  confirmPaid?: boolean;
  /** Where the order comes from: admin (default), gift, request or paid. */
  source?: string;
}

export class InputError extends Error {}

/** Trimmed, length-capped text with control characters turned into spaces. */
const clean = (v: unknown, max: number) =>
  Array.from(String(v ?? ''), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .trim()
    .slice(0, max);

export async function orderEsim(raw: OrderInput, by: string): Promise<FirstyOrder> {
  const customerName = clean(raw.customerName, 120);
  const customerEmail = clean(raw.customerEmail, 200).toLowerCase();
  const note = clean(raw.note, 500);
  const languageCode = clean(raw.languageCode, 2).toLowerCase();
  const esimVariant = clean(raw.esimVariant, 50);
  const planReference = planReferenceOf(esimVariant, raw.planReference);
  let customerRef = clean(raw.customerRef, 255);

  if (!customerName) throw new InputError('Enter the customer’s name.');
  if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) throw new InputError('That email address does not look right.');
  if (languageCode && !/^[a-z]{2}$/.test(languageCode)) throw new InputError('The language is a two-letter code, such as en.');
  if (customerRef && !/^[A-Za-z0-9._:@+-]+$/.test(customerRef)) throw new InputError('The customer ID may hold letters, digits and . _ : @ + - only.');
  // Every order names its eSIM type: there is no default.
  if (!esimVariant) throw new InputError('Choose the eSIM type.');

  const variant = await variantOf(esimVariant);
  if (!variant) throw new InputError('This eSIM type cannot be ordered right now.');
  const plan = variant.byDestination
    ? await findPlan(esimVariant, planReference)
    : ((await catalogue()).plans[esimVariant] || []).find((p) => p.planReference === planReference);
  if (!plan) throw new InputError('Choose one of the listed plans for this eSIM type.');
  if (variant.paid && raw.confirmPaid !== true) throw new InputError('Confirm that this is a real eSIM, paid from our balance at the supplier.');

  // Firsty wants our own id for the customer, unique on the account.
  if (!customerRef) customerRef = `rhc-${newKey().replace(/-/g, '').slice(0, 12)}`;

  const order = createOrder({
    createdBy: by,
    mode: client().describe().mode,
    customerRef,
    customerName,
    customerEmail,
    note,
    esimVariant,
    planReference,
    planName: plan.name,
    source: clean(raw.source, 20) || 'admin',
  });
  return placeEsim(order, languageCode);
}

/** Send (or repeat, with the same key) the eSIM order, then the package order. */
async function placeEsim(order: FirstyOrder, languageCode = ''): Promise<FirstyOrder> {
  if (order.esimVariant === ACCESS_VARIANT) return placeAccess(order);
  try {
    const res: any = await client().request('POST', '/esims', {
      idempotencyKey: order.esimKey,
      body: {
        externalProfileId: order.customerRef,
        esimVariant: order.esimVariant,
        ...(languageCode ? { communicationLanguageCode: languageCode } : {}),
      },
    });
    const d = res?.data || {};
    if (!d.profileReference || !d.esimReference) throw new FirstyError({ status: 0, code: 'bad_response', title: 'Firsty answered without the eSIM’s references' });
    order = updateOrder(order.id, {
      status: 'esim_ordered',
      profileReference: String(d.profileReference),
      esimReference: String(d.esimReference),
      iccid: String(d.iccid || ''),
      error: '',
    })!;
  } catch (e) {
    const info = describeError(e);
    if (isFirstyError(e) && e.unknownOutcome) {
      // No answer: the order may exist. Keep the key, so "Try again" cannot order twice.
      return updateOrder(order.id, { status: 'ordering', error: `No answer from Firsty (${info.error}). Try again: it will not order twice.` })!;
    }
    return updateOrder(order.id, { status: 'failed', error: info.requestId ? `${info.error} (request ${info.requestId})` : info.error })!;
  }
  return placePackage(order);
}

/**
 * The same at eSIM Access: one order for eSIM and plan together. It takes the
 * order first and prepares the eSIM within about half a minute; what is not
 * ready by then is finished by the clock (accessTick in payments.ts).
 */
async function placeAccess(order: FirstyOrder): Promise<FirstyOrder> {
  const keys = accessKeys();
  try {
    if (!order.profileReference) {
      const orderNo = await accessOrder(keys, order.esimKey, order.planReference);
      order = updateOrder(order.id, { status: 'esim_ordered', profileReference: orderNo, error: '' })!;
    }
    for (let i = 0; i < 8; i++) {
      if (i) await new Promise((r) => setTimeout(r, 3000));
      const e = await accessEsim(keys, { orderNo: order.profileReference });
      if (e) return updateOrder(order.id, { status: 'complete', esimReference: e.esimTranNo, iccid: e.iccid, packageReference: order.profileReference, error: '' })!;
    }
    return updateOrder(order.id, { error: 'eSIM Access is still preparing this eSIM. It is finished by itself as soon as it is ready.' })!;
  } catch (e) {
    const { error } = describeError(e);
    // Once there is an order number the eSIM is paid for: a fault while reading it is never a refusal.
    if (order.profileReference) return updateOrder(order.id, { error: `The eSIM is ordered, but it could not be read yet (${error}). It is tried again by itself.` })!;
    if (isFirstyError(e) && e.unknownOutcome) return updateOrder(order.id, { status: 'ordering', error: `No answer from eSIM Access (${error}). It is asked again by itself and does not order twice.` })!;
    return updateOrder(order.id, { status: 'failed', error })!;
  }
}

/** Which plans can be added to this eSIM: at Firsty any of its type, at eSIM Access only those it lists for it. */
export async function addableTo(order: FirstyOrder): Promise<(o: { esimVariant: string; planReference: string }) => boolean> {
  if (order.esimVariant !== ACCESS_VARIANT) return (o) => o.esimVariant === order.esimVariant;
  const list = await accessTopUps(accessKeys(), order.iccid);
  return (o) => o.esimVariant === ACCESS_VARIANT && list.has(o.planReference);
}

async function placePackage(order: FirstyOrder): Promise<FirstyOrder> {
  try {
    const res: any = await client().request('POST', `/profiles/${order.profileReference}/esims/${order.esimReference}/packages`, {
      idempotencyKey: order.packageKey,
      body: { planReference: order.planReference, externalTransactionId: order.id },
    });
    return updateOrder(order.id, { status: 'complete', packageReference: String(res?.data?.packageReference || ''), error: '' })!;
  } catch (e) {
    const info = describeError(e);
    const text = info.requestId ? `${info.error} (request ${info.requestId})` : info.error;
    if (isFirstyError(e) && e.unknownOutcome) {
      return updateOrder(order.id, { error: `The eSIM is ordered. No answer on the package (${info.error}). Try again: it will not order twice.` })!;
    }
    // A definite error: the same key would only replay it, so the next try gets a new one.
    return updateOrder(order.id, { error: `The eSIM is ordered, but the package was refused: ${text}`, packageKey: newKey() })!;
  }
}

/**
 * Put another plan on an eSIM that is already there. `key` and `reference` belong
 * to this one purchase: repeating it with the same two never adds the plan twice.
 */
export async function addPlan(order: FirstyOrder, planReference: string, key: string, reference: string): Promise<void> {
  if (order.esimVariant === ACCESS_VARIANT) {
    // It knows a repeat by the key, so there is nothing to look up first.
    await accessTopUp(accessKeys(), order.esimReference, planReference, key);
    usage.delete(order.id);
    return;
  }
  // An earlier try may have gone through although no answer came. When that cannot be looked up, nothing is sent.
  if ((await packagesOf(order)).some((p) => p.externalTransactionId === reference)) return;
  await client().request('POST', `/profiles/${order.profileReference}/esims/${order.esimReference}/packages`, { idempotencyKey: key, body: { planReference, externalTransactionId: reference } });
  usage.delete(order.id);
}

const ON_A_PHONE = 'This eSIM has been installed on a phone, so it is not cancelled. Decline the request, or refund the payment by hand.';

/** End an eSIM at its supplier, for good. Refused when a phone already has it, unless the supplier says it has ended. */
export async function terminateEsim(order: FirstyOrder): Promise<void> {
  if (order.esimVariant === ACCESS_VARIANT) {
    const e = await accessEsim(accessKeys(), { esimTranNo: order.esimReference });
    if (!e) throw new InputError('eSIM Access does not show this eSIM just now. Try again in a minute.');
    if (!e.ended) {
      if (!e.untouched) throw new InputError(ON_A_PHONE);
      await accessCancel(accessKeys(), order.esimReference); // the cost goes back to the balance
    }
    updateOrder(order.id, { terminatedAt: order.terminatedAt || new Date().toISOString() });
    return;
  }
  const path = `/profiles/${order.profileReference}/esims/${order.esimReference}`;
  const d = ((await client().request('GET', path)) as any)?.data || {};
  if (String(d.lifecycleStatus).toLowerCase() !== 'terminated') {
    if (order.installedAt || order.activatedAt || /install|enable|disable|delete/i.test(String(d.status || '')) || String(d.lifecycleStatus).toLowerCase() === 'active') throw new InputError(ON_A_PHONE);
    await client().request('PATCH', `${path}/lifecycle`, { body: { operation: 'terminate' } });
  }
  updateOrder(order.id, { terminatedAt: order.terminatedAt || new Date().toISOString() });
}

/** Finish an order that stopped half way. Never orders anything twice. */
export async function retryOrder(id: string): Promise<FirstyOrder> {
  const order = getOrder(id);
  if (!order) throw new InputError('Order not found.');
  if (order.status === 'ordering') return placeEsim(order);
  if (order.status === 'esim_ordered' && order.esimVariant === ACCESS_VARIANT) return placeAccess(order);
  if (order.status === 'esim_ordered') {
    // The package may have gone through although we saw an error: look first.
    const have = await packagesOf(order).catch(() => []);
    const mine = have.find((p) => p.externalTransactionId === order.id);
    if (mine) return updateOrder(order.id, { status: 'complete', packageReference: mine.packageReference, error: '' })!;
    return placePackage(order);
  }
  return order;
}

// -------------------------------- Hand-over --------------------------------

export interface PackageInfo {
  packageReference: string;
  externalTransactionId: string;
  planReference: string;
  status: string;
  total: string;
  remaining: string;
  /** The part that is left, 0 to 1; null when Firsty does not say. */
  left: number | null;
  expiresAt: string;
}

export async function packagesOf(order: FirstyOrder): Promise<PackageInfo[]> {
  if (order.esimVariant === ACCESS_VARIANT) {
    const e = await accessEsim(accessKeys(), { esimTranNo: order.esimReference });
    return e ? [accessPackage(order, e)] : [];
  }
  const res: any = await client().request('GET', `/profiles/${order.profileReference}/esims/${order.esimReference}/packages`, { query: { limit: 100 } });
  const rows = Array.isArray(res?.data?.packages) ? res.data.packages : [];
  return rows.map((p: any) => ({
    packageReference: String(p?.packageReference || ''),
    externalTransactionId: String(p?.externalTransactionId || ''),
    planReference: String(p?.planReference || ''),
    status: String(p?.status || ''),
    total: amount({ unit: p?.usage?.unit, count: p?.usage?.total }),
    remaining: amount({ unit: p?.usage?.unit, count: p?.usage?.remaining }),
    left: p?.usage?.total > 0 && typeof p?.usage?.remaining === 'number' ? Math.min(1, Math.max(0, p.usage.remaining / p.usage.total)) : null,
    expiresAt: String(p?.expiresAt || ''),
  }));
}

/** eSIM Access counts everything on an eSIM as one, with a delay of two or three hours. */
const accessPackage = (order: FirstyOrder, e: AccessEsim): PackageInfo => {
  const left = Math.max(0, e.total - e.used);
  return { packageReference: order.packageReference, externalTransactionId: '', planReference: order.planReference, status: e.status, total: amount({ unit: 'mb', count: e.total }), remaining: amount({ unit: 'mb', count: left }), left: e.total > 0 ? left / e.total : null, expiresAt: e.expiresAt };
};

// For the customer pages, which anyone can reload as often as they like: Firsty is asked once a minute per eSIM.
const usage = new Map<string, { at: number; packages: Promise<PackageInfo[]> }>();
export function usageOf(order: FirstyOrder): Promise<PackageInfo[]> {
  const now = Date.now();
  const known = usage.get(order.id);
  if (known && now - known.at < 60_000) return known.packages;
  if (usage.size > 500) for (const [k, v] of usage) if (now - v.at >= 60_000) usage.delete(k);
  const packages = packagesOf(order);
  usage.set(order.id, { at: now, packages });
  packages.catch(() => usage.delete(order.id));
  return packages;
}

export interface Handover {
  order: PublicOrder;
  sandbox: boolean;
  status: string;
  lifecycleStatus: string;
  iccid: string;
  /** The whole LPA string: what the QR code holds. */
  activationCode: string;
  /** The two values a manual install asks for. */
  smdpAddress: string;
  matchingId: string;
  qrDataUrl: string;
  iosLink: string;
  androidLink: string;
  packages: PackageInfo[];
}

/** Everything the customer needs to install the eSIM, read from its supplier now. */
export async function getHandover(id: string): Promise<Handover> {
  const order = getOrder(id);
  if (!order) throw new InputError('Order not found.');
  if (!order.profileReference || !order.esimReference) throw new InputError('This order has no eSIM yet.');

  let d: any;
  let packages: PackageInfo[];
  if (order.esimVariant === ACCESS_VARIANT) {
    const e = await accessEsim(accessKeys(), { esimTranNo: order.esimReference });
    d = e ? { activationCode: e.ended ? '' : e.activationCode, status: e.onPhone, lifecycleStatus: e.status, iccid: e.iccid } : {};
    packages = e ? [accessPackage(order, e)] : [];
  } else {
    const res: any = await client().request('GET', `/profiles/${order.profileReference}/esims/${order.esimReference}`);
    d = res?.data || {};
    packages = await packagesOf(order).catch(() => []);
  }
  const activationCode = String(d.activationCode || '');
  // LPA:1$<SM-DP+ address>$<matching ID>
  const parts = activationCode.split('$');
  const carddata = encodeURIComponent(activationCode);

  return {
    order: publicOrder(order),
    sandbox: String(d.esimVariant || order.esimVariant) === SANDBOX_VARIANT,
    status: String(d.status || ''),
    lifecycleStatus: String(d.lifecycleStatus || ''),
    iccid: String(d.iccid || order.iccid),
    activationCode,
    smdpAddress: parts[1] || '',
    matchingId: parts.slice(2).join('$'),
    qrDataUrl: activationCode ? await QRCode.toDataURL(activationCode, { margin: 2, width: 360, errorCorrectionLevel: 'M' }) : '',
    iosLink: activationCode ? `https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=${carddata}` : '',
    androidLink: activationCode ? `https://esimsetup.android.com/esim_qrcode_provisioning?carddata=${carddata}` : '',
    packages,
  };
}
