// eSIM orders, gift codes, requests, card purchases and Firsty's events, in
// data/esim.db (see ../db.ts: owner-only, never committed; it holds customer
// names and emails).
//
// The activation code is NOT stored: it installs the eSIM, so it is read from
// Firsty each time someone opens the hand-over view.
//
// Each order keeps the idempotency keys it was sent with. If a request got no
// answer, repeating it with the same key can never order twice.
import crypto from 'crypto';
import { database, inTransaction, type Db } from '../db';

export type OrderStatus =
  | 'ordering' // the eSIM order was sent, no answer recorded yet
  | 'esim_ordered' // the eSIM exists, the package does not yet
  | 'complete' // eSIM and package ordered
  | 'failed'; // Firsty refused the eSIM order: nothing was created

export interface FirstyOrder {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  mode: string;
  customerRef: string;
  customerName: string;
  customerEmail: string;
  note: string;
  esimVariant: string;
  planReference: string;
  planName: string;
  esimKey: string;
  packageKey: string;
  status: OrderStatus;
  profileReference: string;
  esimReference: string;
  iccid: string;
  packageReference: string;
  error: string;
  /** Where the order came from: admin, gift, request or paid. */
  source: string;
  /** Opens the customer's install page (/i/<token>). Empty until first needed. */
  installToken: string;
  /** When the install email last went to the customer. */
  emailedAt: string;
  /** From Firsty's events: first install on a phone, first time live on a network, termination. */
  installedAt: string;
  activatedAt: string;
  terminatedAt: string;
  /** The customer asked to cancel it: '' never, 'asked' waiting for the owner, 'declined', or 'done'. */
  cancelState: '' | 'asked' | 'declined' | 'done';
  cancelAt: string;
}

let db: Db | null = null;
function store(): Db {
  if (db) return db;
  db = database();
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL,
    customer_ref TEXT NOT NULL,
    customer_name TEXT NOT NULL DEFAULT '',
    customer_email TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    esim_variant TEXT NOT NULL,
    plan_reference TEXT NOT NULL,
    plan_name TEXT NOT NULL DEFAULT '',
    esim_key TEXT NOT NULL,
    package_key TEXT NOT NULL,
    status TEXT NOT NULL,
    profile_reference TEXT NOT NULL DEFAULT '',
    esim_reference TEXT NOT NULL DEFAULT '',
    iccid TEXT NOT NULL DEFAULT '',
    package_reference TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at DESC);`);

  // Columns added after the first version: add the ones an older file lacks.
  const have = new Set((db.prepare('PRAGMA table_info(orders)').all() as any[]).map((c) => c.name));
  for (const [name, ddl] of [
    ['source', "TEXT NOT NULL DEFAULT 'admin'"],
    ['install_token', "TEXT NOT NULL DEFAULT ''"],
    ['emailed_at', "TEXT NOT NULL DEFAULT ''"],
    ['installed_at', "TEXT NOT NULL DEFAULT ''"],
    ['activated_at', "TEXT NOT NULL DEFAULT ''"],
    ['terminated_at', "TEXT NOT NULL DEFAULT ''"],
    ['cancel_state', "TEXT NOT NULL DEFAULT ''"],
    ['cancel_at', "TEXT NOT NULL DEFAULT ''"],
  ] as const) {
    if (!have.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${ddl}`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS orders_esim ON orders(esim_reference);
  CREATE INDEX IF NOT EXISTS orders_token ON orders(install_token);

  -- Firsty's webhook deliveries, one row per webhook-id: the same event can arrive twice.
  CREATE TABLE IF NOT EXISTS events (
    webhook_id TEXT PRIMARY KEY,
    received_at TEXT NOT NULL,
    type TEXT NOT NULL,
    event_at TEXT NOT NULL DEFAULT '',
    profile_reference TEXT NOT NULL DEFAULT '',
    esim_reference TEXT NOT NULL DEFAULT '',
    package_reference TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX IF NOT EXISTS events_received ON events(received_at DESC);
  CREATE INDEX IF NOT EXISTS events_esim ON events(esim_reference);

  -- Gift codes: each one stands for one plan and can be used a set number of times.
  CREATE TABLE IF NOT EXISTS gift_codes (
    code TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL,
    esim_variant TEXT NOT NULL,
    plan_reference TEXT NOT NULL,
    plan_name TEXT NOT NULL DEFAULT '',
    max_uses INTEGER NOT NULL DEFAULT 1,
    uses INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL DEFAULT '',
    disabled INTEGER NOT NULL DEFAULT 0
  );

  -- What visitors sent from the public eSIM page: a gift code being used, or a request to approve.
  CREATE TABLE IF NOT EXISTS registrations (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    gift_code TEXT NOT NULL DEFAULT '',
    destination TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    decided_by TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS registrations_created ON registrations(created_at DESC);
  CREATE INDEX IF NOT EXISTS registrations_gift ON registrations(gift_code, email);

  -- The price list of the public page: one plan at one price.
  CREATE TABLE IF NOT EXISTS offers (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'test',
    destination TEXT NOT NULL DEFAULT '',
    esim_variant TEXT NOT NULL,
    plan_reference TEXT NOT NULL,
    plan_name TEXT NOT NULL DEFAULT '',
    plan_summary TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  -- A visitor buying an offer by card: from the checkout being opened to the eSIM being ordered.
  CREATE TABLE IF NOT EXISTS purchases (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    offer_id TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'test',
    destination TEXT NOT NULL DEFAULT '',
    esim_variant TEXT NOT NULL DEFAULT '',
    plan_reference TEXT NOT NULL DEFAULT '',
    plan_name TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    payment_intent TEXT NOT NULL DEFAULT '',
    paid_at TEXT NOT NULL DEFAULT '',
    refunded_at TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS purchases_created ON purchases(created_at DESC);
  CREATE INDEX IF NOT EXISTS purchases_session ON purchases(session_id);
  CREATE INDEX IF NOT EXISTS purchases_intent ON purchases(payment_intent);

  -- Deliveries from the payment provider, each kept once.
  CREATE TABLE IF NOT EXISTS payment_events (
    event_id TEXT PRIMARY KEY,
    received_at TEXT NOT NULL,
    type TEXT NOT NULL,
    purchase_id TEXT NOT NULL DEFAULT ''
  );

  -- A company buying one plan for several workers: one payment, one purchase per worker.
  CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    company_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    mode TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    payment_intent TEXT NOT NULL DEFAULT '',
    settled_at TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS batches_company ON batches(company_id, created_at DESC);`);
  const add = (table: string, columns: Record<string, string>) => {
    const known = new Set((db!.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name));
    for (const [name, ddl] of Object.entries(columns)) if (!known.has(name)) db!.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
  };
  add('offers', { megabytes: 'INTEGER NOT NULL DEFAULT 0', days: 'INTEGER NOT NULL DEFAULT 0', coverage: "TEXT NOT NULL DEFAULT ''" });
  add('purchases', { provider: "TEXT NOT NULL DEFAULT 'stripe'", batch_id: "TEXT NOT NULL DEFAULT ''", extends_order: "TEXT NOT NULL DEFAULT ''", package_key: "TEXT NOT NULL DEFAULT ''", agreed_at: "TEXT NOT NULL DEFAULT ''" });
  db.exec('CREATE INDEX IF NOT EXISTS purchases_batch ON purchases(batch_id)');
  return db;
}

function fromRow(r: any): FirstyOrder {
  return {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    createdBy: r.created_by,
    mode: r.mode,
    customerRef: r.customer_ref,
    customerName: r.customer_name,
    customerEmail: r.customer_email,
    note: r.note,
    esimVariant: r.esim_variant,
    planReference: r.plan_reference,
    planName: r.plan_name,
    esimKey: r.esim_key,
    packageKey: r.package_key,
    status: r.status,
    profileReference: r.profile_reference,
    esimReference: r.esim_reference,
    iccid: r.iccid,
    packageReference: r.package_reference,
    error: r.error,
    source: r.source || 'admin',
    installToken: r.install_token || '',
    emailedAt: r.emailed_at || '',
    installedAt: r.installed_at || '',
    activatedAt: r.activated_at || '',
    terminatedAt: r.terminated_at || '',
    cancelState: r.cancel_state || '',
    cancelAt: r.cancel_at || '',
  };
}

export function createOrder(input: {
  createdBy: string;
  mode: string;
  customerRef: string;
  customerName: string;
  customerEmail: string;
  note: string;
  esimVariant: string;
  planReference: string;
  planName: string;
  source?: string;
}): FirstyOrder {
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  store()
    .prepare(
      `INSERT INTO orders (id, created_at, updated_at, created_by, mode, customer_ref, customer_name, customer_email, note,
        esim_variant, plan_reference, plan_name, esim_key, package_key, status, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ordering', ?)`,
    )
    .run(id, at, at, input.createdBy, input.mode, input.customerRef, input.customerName, input.customerEmail, input.note,
      input.esimVariant, input.planReference, input.planName, crypto.randomUUID(), crypto.randomUUID(), input.source || 'admin');
  return getOrder(id)!;
}

const COLUMNS: Partial<Record<keyof FirstyOrder, string>> = {
  status: 'status',
  profileReference: 'profile_reference',
  esimReference: 'esim_reference',
  iccid: 'iccid',
  packageReference: 'package_reference',
  packageKey: 'package_key',
  esimKey: 'esim_key',
  error: 'error',
  emailedAt: 'emailed_at',
  installedAt: 'installed_at',
  activatedAt: 'activated_at',
  terminatedAt: 'terminated_at',
};

export function updateOrder(id: string, patch: Partial<Pick<FirstyOrder, 'status' | 'profileReference' | 'esimReference' | 'iccid' | 'packageReference' | 'packageKey' | 'esimKey' | 'error' | 'emailedAt' | 'installedAt' | 'activatedAt' | 'terminatedAt'>>): FirstyOrder | null {
  const sets: string[] = ['updated_at = ?'];
  const values: any[] = [new Date().toISOString()];
  for (const [k, v] of Object.entries(patch)) {
    const col = COLUMNS[k as keyof FirstyOrder];
    if (!col || v === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(v);
  }
  store().prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  return getOrder(id);
}

export function getOrder(id: string): FirstyOrder | null {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const r = store().prepare('SELECT * FROM orders WHERE id = ?').get(id);
  return r ? fromRow(r) : null;
}

export function listOrders(limit = 100): FirstyOrder[] {
  const n = Math.min(500, Math.max(1, Math.floor(limit) || 100));
  return (store().prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT ?').all(n) as any[]).map(fromRow);
}

/** What the customer pages show of one eSIM or payment, next to what it was sold as. */
export interface Sold {
  destination: string;
  megabytes: number;
  days: number;
  /** A company paid for it. */
  byCompany: boolean;
}
const soldFrom = (r: any): Sold => ({ destination: r.sold_to || '', megabytes: Number(r.megabytes || 0), days: Number(r.days || 0), byCompany: !!r.batch_id });

/** What an order was sold as in the store. Null for gifts and approved requests. */
export function soldOf(orderId: string): Sold | null {
  const r = store().prepare("SELECT p.destination AS sold_to, p.batch_id, f.megabytes, f.days FROM purchases p LEFT JOIN offers f ON f.id = p.offer_id WHERE p.order_id = ? AND p.extends_order = ''").get(orderId) as any;
  return r ? soldFrom(r) : null;
}

/** Every eSIM ordered for this address (gifts, requests and company orders too), newest first. Only for its proven owner. */
export function esimsOfEmail(email: string, limit = 100): (FirstyOrder & Sold)[] {
  const rows = store()
    .prepare(
      `SELECT o.*, p.destination AS sold_to, p.batch_id, f.megabytes, f.days FROM orders o
       LEFT JOIN purchases p ON p.order_id = o.id AND p.extends_order = '' LEFT JOIN offers f ON f.id = p.offer_id
       WHERE lower(o.customer_email) = ? AND o.status <> 'failed' GROUP BY o.id ORDER BY o.created_at DESC LIMIT ?`,
    )
    .all(email, limit) as any[];
  return rows.map((r) => ({ ...fromRow(r), ...soldFrom(r) }));
}

/** Every payment made for this address, newest first. Checkouts left without paying are not listed. */
export function paymentsOfEmail(email: string, limit = 100): (Purchase & Sold)[] {
  const rows = store()
    .prepare(
      `SELECT p.*, p.destination AS sold_to, f.megabytes, f.days FROM purchases p LEFT JOIN offers f ON f.id = p.offer_id
       WHERE lower(p.email) = ? AND p.status IN ('paid', 'fulfilled', 'refunded') ORDER BY p.created_at DESC LIMIT ?`,
    )
    .all(email, limit) as any[];
  return rows.map((r) => ({ ...purchaseFromRow(r), ...soldFrom(r) }));
}

// ---- The customer's own rights over what is kept about them

/** A paid order still on its way for this address: its eSIM is not there yet. */
export function unfinishedFor(email: string): boolean {
  return !!store()
    .prepare("SELECT 1 FROM purchases WHERE lower(email) = ? AND batch_id = '' AND (status = 'paid' OR (status = 'fulfilled' AND order_id = '')) LIMIT 1")
    .get(email);
}

/**
 * The owner of an account moved to another proven address: their records follow.
 * In a company's own order list the worker keeps the address the company typed.
 */
export function moveRecords(from: string, to: string): void {
  store().prepare('UPDATE orders SET customer_email = ? WHERE lower(customer_email) = ?').run(to, from);
  store().prepare("UPDATE purchases SET email = ? WHERE lower(email) = ? AND batch_id = ''").run(to, from);
  store().prepare('UPDATE registrations SET email = ? WHERE lower(email) = ?').run(to, from);
}

export const ERASED_NAME = 'Deleted customer';

/**
 * Erase a person from everything that does not have to be kept. Payments keep
 * the name and address until the bookkeeping period ends (applyRetention).
 */
export function eraseRecords(email: string): void {
  store().prepare("UPDATE orders SET customer_name = ?, customer_email = '' WHERE lower(customer_email) = ?").run(ERASED_NAME, email);
  store().prepare("UPDATE purchases SET ip = '' WHERE lower(email) = ?").run(email);
  store().prepare("UPDATE registrations SET status = CASE WHEN status = 'waiting' THEN 'declined' ELSE status END, name = ?, email = '', message = '', ip = '' WHERE lower(email) = ?").run(ERASED_NAME, email);
}

/** How long things are kept, in days. The privacy page names the same numbers. */
export const KEEP_IP_DAYS = 30;
export const KEEP_UNPAID_DAYS = 90;
export const KEEP_REQUEST_DAYS = 365;

/** Remove personal details whose time is up. Amounts, plans and dates stay, for the books. */
export function applyRetention(recordYears: number, now = Date.now()): number {
  const ago = (days: number) => new Date(now - days * 86400_000).toISOString();
  const d = store();
  let n = 0;
  const run = (sql: string, ...v: string[]) => { n += Number(d.prepare(sql).run(...v).changes); };
  for (const t of ['purchases', 'registrations']) run(`UPDATE ${t} SET ip = '' WHERE ip <> '' AND created_at < ?`, ago(KEEP_IP_DAYS));
  run("UPDATE purchases SET name = '', email = '' WHERE email <> '' AND status IN ('pending', 'expired') AND created_at < ?", ago(KEEP_UNPAID_DAYS));
  run("UPDATE registrations SET name = '', email = '', message = '' WHERE email <> '' AND status <> 'waiting' AND updated_at < ?", ago(KEEP_REQUEST_DAYS));
  const books = ago(Math.round(recordYears * 365.25));
  run("UPDATE purchases SET name = '', email = '' WHERE email <> '' AND created_at < ?", books);
  run("UPDATE orders SET customer_name = '', customer_email = '' WHERE customer_email <> '' AND created_at < ?", books);
  return n;
}

/** The requests and gift codes sent from this address, for the customer's copy of their data. */
export function registrationsOfEmail(email: string): Registration[] {
  return (store().prepare('SELECT * FROM registrations WHERE lower(email) = ? ORDER BY created_at DESC').all(email) as any[]).map(regFromRow);
}

// ---- Cancelling

/** Move a cancellation on, only from the state it is expected in: a double press counts once. */
export function claimCancel(id: string, from: FirstyOrder['cancelState'][], to: FirstyOrder['cancelState']): boolean {
  return store().prepare(`UPDATE orders SET cancel_state = ?, cancel_at = ? WHERE id = ? AND cancel_state IN (${from.map(() => '?').join(', ')})`).run(to, new Date().toISOString(), id, ...from).changes === 1;
}
/** Orders of one eSIM type still waiting for their eSIM, last touched before a moment. */
export function unfinishedOrders(esimVariant: string, beforeIso: string): FirstyOrder[] {
  return (store().prepare("SELECT * FROM orders WHERE esim_variant = ? AND status IN ('ordering', 'esim_ordered') AND updated_at < ? ORDER BY created_at LIMIT 20").all(esimVariant, beforeIso) as any[]).map(fromRow);
}
export function cancelRequests(): FirstyOrder[] {
  return (store().prepare("SELECT * FROM orders WHERE cancel_state = 'asked' ORDER BY cancel_at").all() as any[]).map(fromRow);
}
/** What was paid for an eSIM: the purchase that ordered it, and the plans added later. */
export function purchasesOfOrder(orderId: string): Purchase[] {
  return orderId ? (store().prepare('SELECT * FROM purchases WHERE order_id = ? OR extends_order = ? ORDER BY created_at').all(orderId, orderId) as any[]).map(purchaseFromRow) : [];
}

/** Payments made by people in the store, not by companies, for the CRM. */
export function purchasesForCrm(mode: string): Purchase[] {
  return (store().prepare("SELECT * FROM purchases WHERE status IN ('paid', 'fulfilled', 'refunded') AND paid_at <> '' AND batch_id = '' AND provider <> 'account' AND email <> '' AND mode = ? ORDER BY created_at").all(mode) as any[]).map(purchaseFromRow);
}

/** A new key for the eSIM or package order: after an error, the old key would only replay that error. */
export function newKey(): string {
  return crypto.randomUUID();
}

/** The order an eSIM belongs to, when it was ordered from here. */
export function findOrderByEsim(esimReference: string): FirstyOrder | null {
  if (!esimReference) return null;
  const r = store().prepare('SELECT * FROM orders WHERE esim_reference = ? ORDER BY created_at DESC LIMIT 1').get(esimReference);
  return r ? fromRow(r) : null;
}

/** The order behind a customer's install link. The token is 128 random bits. */
export function getOrderByToken(token: string): FirstyOrder | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const r = store().prepare('SELECT * FROM orders WHERE install_token = ?').get(token);
  return r ? fromRow(r) : null;
}

/** The order's install token, made on first use. */
export function ensureInstallToken(id: string): string {
  const order = getOrder(id);
  if (!order) return '';
  if (order.installToken) return order.installToken;
  const token = crypto.randomBytes(16).toString('base64url');
  store().prepare("UPDATE orders SET install_token = ? WHERE id = ? AND install_token = ''").run(token, id);
  return getOrder(id)!.installToken;
}

// ------------------------------- Events ----------------------------------

export interface FirstyEvent {
  webhookId: string;
  receivedAt: string;
  type: string;
  eventAt: string;
  profileReference: string;
  esimReference: string;
  packageReference: string;
  orderId: string;
  payload: Record<string, unknown>;
}

function eventFromRow(r: any): FirstyEvent {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(r.payload || '{}');
  } catch {
    /* kept as an empty object */
  }
  return {
    webhookId: r.webhook_id,
    receivedAt: r.received_at,
    type: r.type,
    eventAt: r.event_at,
    profileReference: r.profile_reference,
    esimReference: r.esim_reference,
    packageReference: r.package_reference,
    orderId: r.order_id,
    payload,
  };
}

/** Store a delivery. False when this webhook-id is already stored: act on an event once. */
export function recordEvent(e: Omit<FirstyEvent, 'receivedAt'>): boolean {
  const res = store()
    .prepare(
      `INSERT OR IGNORE INTO events (webhook_id, received_at, type, event_at, profile_reference, esim_reference, package_reference, order_id, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(e.webhookId, new Date().toISOString(), e.type, e.eventAt, e.profileReference, e.esimReference, e.packageReference, e.orderId, JSON.stringify(e.payload).slice(0, 20_000));
  return res.changes === 1;
}

export function listEvents(limit = 50): FirstyEvent[] {
  const n = Math.min(500, Math.max(1, Math.floor(limit) || 50));
  return (store().prepare('SELECT * FROM events ORDER BY received_at DESC LIMIT ?').all(n) as any[]).map(eventFromRow);
}

/** Counts for the daily report: orders and events since a moment, and running totals. */
export function countsSince(sinceIso: string): {
  orders: { source: string; status: string; n: number }[];
  events: { type: string; n: number }[];
  totals: { orders: number; withEsim: number; installed: number; activated: number; terminated: number };
} {
  const d = store();
  const totals = d
    .prepare(
      `SELECT COUNT(*) orders,
        SUM(esim_reference != '') withEsim,
        SUM(installed_at != '') installed,
        SUM(activated_at != '') activated,
        SUM(terminated_at != '') terminated
       FROM orders`,
    )
    .get() as any;
  return {
    orders: d.prepare('SELECT source, status, COUNT(*) n FROM orders WHERE created_at >= ? GROUP BY source, status ORDER BY n DESC').all(sinceIso) as any[],
    events: d.prepare('SELECT type, COUNT(*) n FROM events WHERE received_at >= ? GROUP BY type ORDER BY n DESC').all(sinceIso) as any[],
    totals: {
      orders: Number(totals?.orders || 0),
      withEsim: Number(totals?.withEsim || 0),
      installed: Number(totals?.installed || 0),
      activated: Number(totals?.activated || 0),
      terminated: Number(totals?.terminated || 0),
    },
  };
}

// ------------------------------ Gift codes --------------------------------

export interface GiftCode {
  code: string;
  createdAt: string;
  createdBy: string;
  label: string;
  mode: string;
  esimVariant: string;
  planReference: string;
  planName: string;
  maxUses: number;
  uses: number;
  expiresAt: string;
  disabled: boolean;
}

function giftFromRow(r: any): GiftCode {
  return {
    code: r.code,
    createdAt: r.created_at,
    createdBy: r.created_by,
    label: r.label,
    mode: r.mode,
    esimVariant: r.esim_variant,
    planReference: r.plan_reference,
    planName: r.plan_name,
    maxUses: Number(r.max_uses),
    uses: Number(r.uses),
    expiresAt: r.expires_at,
    disabled: !!r.disabled,
  };
}

/** Letters and digits that are not mistaken for each other when read aloud or typed. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** What a visitor typed, as stored: upper case, without spaces or dashes. */
export function normalizeGiftCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

/** A stored code as shown to people: XXXX-XXXX-XXXX. */
export function formatGiftCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

export function createGiftCode(input: { createdBy: string; label: string; mode: string; esimVariant: string; planReference: string; planName: string; maxUses: number; expiresAt: string }): GiftCode {
  // 12 characters of a 32-letter alphabet: 60 random bits.
  const bytes = crypto.randomBytes(12);
  const code = Array.from(bytes, (b) => CODE_ALPHABET[b % 32]).join('');
  store()
    .prepare(
      `INSERT INTO gift_codes (code, created_at, created_by, label, mode, esim_variant, plan_reference, plan_name, max_uses, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(code, new Date().toISOString(), input.createdBy, input.label, input.mode, input.esimVariant, input.planReference, input.planName, input.maxUses, input.expiresAt);
  return getGiftCode(code)!;
}

export function getGiftCode(code: string): GiftCode | null {
  if (!/^[A-Z0-9]{6,20}$/.test(code)) return null;
  const r = store().prepare('SELECT * FROM gift_codes WHERE code = ?').get(code);
  return r ? giftFromRow(r) : null;
}

export function listGiftCodes(limit = 200): GiftCode[] {
  return (store().prepare('SELECT * FROM gift_codes ORDER BY created_at DESC LIMIT ?').all(Math.min(500, Math.max(1, limit))) as any[]).map(giftFromRow);
}

export function setGiftCodeDisabled(code: string, disabled: boolean): GiftCode | null {
  store().prepare('UPDATE gift_codes SET disabled = ? WHERE code = ?').run(disabled ? 1 : 0, code);
  return getGiftCode(code);
}

/**
 * Take one use of a code, only if it is still usable right now. One statement,
 * so two people using the last use at the same moment cannot both get it.
 */
export function takeGiftUse(code: string): boolean {
  const now = new Date().toISOString();
  const res = store()
    .prepare("UPDATE gift_codes SET uses = uses + 1 WHERE code = ? AND disabled = 0 AND uses < max_uses AND (expires_at = '' OR expires_at > ?)")
    .run(code, now);
  return res.changes === 1;
}

/** Give a use back, after an order that created nothing. */
export function returnGiftUse(code: string): void {
  store().prepare('UPDATE gift_codes SET uses = uses - 1 WHERE code = ? AND uses > 0').run(code);
}

// ----------------------------- Registrations ------------------------------

export type RegistrationStatus =
  | 'ordering' // gift: the eSIM order is being placed
  | 'ordered' // an eSIM was ordered for this person
  | 'failed' // gift: the order created nothing
  | 'waiting' // request: waiting for the owner's decision
  | 'declined' // request: the owner said no
  | 'handled'; // business: the owner has answered it

export interface Registration {
  id: string;
  createdAt: string;
  updatedAt: string;
  kind: 'gift' | 'request' | 'business';
  status: RegistrationStatus;
  name: string;
  email: string;
  giftCode: string;
  destination: string;
  message: string;
  ip: string;
  orderId: string;
  decidedBy: string;
  error: string;
}

function regFromRow(r: any): Registration {
  return {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    kind: r.kind,
    status: r.status,
    name: r.name,
    email: r.email,
    giftCode: r.gift_code,
    destination: r.destination,
    message: r.message,
    ip: r.ip,
    orderId: r.order_id,
    decidedBy: r.decided_by,
    error: r.error,
  };
}

export function createRegistration(input: Pick<Registration, 'kind' | 'status' | 'name' | 'email' | 'giftCode' | 'destination' | 'message' | 'ip'>): Registration {
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  store()
    .prepare('INSERT INTO registrations (id, created_at, updated_at, kind, status, name, email, gift_code, destination, message, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, at, at, input.kind, input.status, input.name, input.email, input.giftCode, input.destination, input.message, input.ip);
  return getRegistration(id)!;
}

export function getRegistration(id: string): Registration | null {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const r = store().prepare('SELECT * FROM registrations WHERE id = ?').get(id);
  return r ? regFromRow(r) : null;
}

export function updateRegistration(id: string, patch: Partial<Pick<Registration, 'status' | 'orderId' | 'decidedBy' | 'error'>>): Registration | null {
  const cols: Record<string, string> = { status: 'status', orderId: 'order_id', decidedBy: 'decided_by', error: 'error' };
  const sets = ['updated_at = ?'];
  const values: any[] = [new Date().toISOString()];
  for (const [k, v] of Object.entries(patch)) {
    if (!cols[k] || v === undefined) continue;
    sets.push(`${cols[k]} = ?`);
    values.push(v);
  }
  store().prepare(`UPDATE registrations SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  return getRegistration(id);
}

/** Move a request from one status to another, only if it is still in the first: a double press decides once. */
export function claimRegistration(id: string, from: RegistrationStatus, to: RegistrationStatus, by: string): boolean {
  const res = store().prepare('UPDATE registrations SET status = ?, decided_by = ?, updated_at = ? WHERE id = ? AND status = ?').run(to, by, new Date().toISOString(), id, from);
  return res.changes === 1;
}

export function listRegistrations(limit = 100): Registration[] {
  return (store().prepare('SELECT * FROM registrations ORDER BY created_at DESC LIMIT ?').all(Math.min(500, Math.max(1, limit))) as any[]).map(regFromRow);
}

/** Has this address already had an eSIM (or one being ordered) from this code? */
export function giftUsedBy(code: string, email: string): boolean {
  return !!store().prepare("SELECT 1 FROM registrations WHERE gift_code = ? AND email = ? AND status IN ('ordering', 'ordered') LIMIT 1").get(code, email);
}

/** Requests from one address still waiting for a decision. */
export function waitingRequestsOf(email: string): number {
  return Number((store().prepare("SELECT COUNT(*) c FROM registrations WHERE kind IN ('request', 'business') AND status = 'waiting' AND email = ?").get(email) as any)?.c || 0);
}

// --------------------------- Price list (offers) --------------------------

export interface Offer {
  id: string;
  createdAt: string;
  createdBy: string;
  /** Test or live: an offer is sold only in the mode it was made in. */
  mode: string;
  /** ISO country code (upper case), a region (see countries.ts) or 'global': where the store lists it. */
  destination: string;
  esimVariant: string;
  planReference: string;
  planName: string;
  /** Data and validity in a few words, shown to the buyer. */
  planSummary: string;
  /** Price in the currency's smallest unit (cents). */
  amount: number;
  currency: string;
  /** The allowance and validity as numbers (0: not known), and the countries it works in. */
  megabytes: number;
  days: number;
  coverage: string[];
  active: boolean;
}

function offerFromRow(r: any): Offer {
  return {
    id: r.id,
    createdAt: r.created_at,
    createdBy: r.created_by,
    mode: r.mode,
    destination: r.destination,
    esimVariant: r.esim_variant,
    planReference: r.plan_reference,
    planName: r.plan_name,
    planSummary: r.plan_summary,
    amount: Number(r.amount),
    currency: r.currency,
    megabytes: Number(r.megabytes),
    days: Number(r.days),
    coverage: r.coverage ? r.coverage.split(' ') : [],
    active: !!r.active,
  };
}

export function createOffer(input: Omit<Offer, 'id' | 'createdAt' | 'active'>): Offer {
  const id = crypto.randomUUID();
  store()
    .prepare(
      `INSERT INTO offers (id, created_at, created_by, mode, destination, esim_variant, plan_reference, plan_name, plan_summary, amount, currency, megabytes, days, coverage, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    )
    .run(id, new Date().toISOString(), input.createdBy, input.mode, input.destination, input.esimVariant, input.planReference, input.planName, input.planSummary, input.amount, input.currency, input.megabytes, input.days, input.coverage.join(' '));
  return getOffer(id)!;
}

export function getOffer(id: string): Offer | null {
  const r = store().prepare('SELECT * FROM offers WHERE id = ?').get(String(id || ''));
  return r ? offerFromRow(r) : null;
}

export function listOffers(): Offer[] {
  return (store().prepare('SELECT * FROM offers ORDER BY destination, amount, created_at').all() as any[]).map(offerFromRow);
}

export function setOfferPrice(id: string, amount: number, currency: string): void {
  store().prepare('UPDATE offers SET amount = ?, currency = ? WHERE id = ?').run(amount, currency, id);
}

export function setOfferActive(id: string, active: boolean): Offer | null {
  store().prepare('UPDATE offers SET active = ? WHERE id = ?').run(active ? 1 : 0, String(id || ''));
  return getOffer(id);
}

// -------------------------------- Purchases --------------------------------

export type PurchaseStatus =
  | 'pending' // the checkout was opened, no payment yet
  | 'paid' // paid: the eSIM order is being placed, or has to be placed again
  | 'fulfilled' // paid and the eSIM is ordered
  | 'expired' // the checkout was left without paying
  | 'refunded'; // the payment was returned

export type Provider = 'stripe' | 'revolut' | 'account';

export interface Purchase {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** How it is paid: stripe, revolut, or a company's account. */
  provider: Provider;
  /** The company order it belongs to, if any. */
  batchId: string;
  /** The eSIM order this adds a plan to. Empty: it buys a new eSIM. */
  extendsOrder: string;
  /** The idempotency key of that added plan. */
  packageKey: string;
  /** When the buyer asked for delivery at once and accepted what it means for the right to withdraw. */
  agreedAt: string;
  /** Opens the buyer's status page (/paid/<token>). */
  token: string;
  status: PurchaseStatus;
  name: string;
  email: string;
  ip: string;
  offerId: string;
  mode: string;
  destination: string;
  esimVariant: string;
  planReference: string;
  planName: string;
  amount: number;
  currency: string;
  sessionId: string;
  paymentIntent: string;
  paidAt: string;
  refundedAt: string;
  orderId: string;
  error: string;
}

function purchaseFromRow(r: any): Purchase {
  return {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    provider: r.provider,
    batchId: r.batch_id,
    extendsOrder: r.extends_order,
    packageKey: r.package_key,
    agreedAt: r.agreed_at,
    token: r.token,
    status: r.status,
    name: r.name,
    email: r.email,
    ip: r.ip,
    offerId: r.offer_id,
    mode: r.mode,
    destination: r.destination,
    esimVariant: r.esim_variant,
    planReference: r.plan_reference,
    planName: r.plan_name,
    amount: Number(r.amount),
    currency: r.currency,
    sessionId: r.session_id,
    paymentIntent: r.payment_intent,
    paidAt: r.paid_at,
    refundedAt: r.refunded_at,
    orderId: r.order_id,
    error: r.error,
  };
}

export function createPurchase(input: Pick<Purchase, 'name' | 'email' | 'ip' | 'offerId' | 'mode' | 'destination' | 'esimVariant' | 'planReference' | 'planName' | 'amount' | 'currency' | 'provider'> & { batchId?: string; extendsOrder?: string; agreedAt?: string }): Purchase {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  store()
    .prepare(
      `INSERT INTO purchases (id, created_at, updated_at, token, status, name, email, ip, offer_id, mode, destination, esim_variant, plan_reference, plan_name, amount, currency, provider, batch_id, extends_order, package_key, agreed_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, now, now, crypto.randomBytes(16).toString('base64url'), input.name, input.email, input.ip, input.offerId, input.mode, input.destination, input.esimVariant, input.planReference, input.planName, input.amount, input.currency, input.provider, input.batchId || '', input.extendsOrder || '', input.extendsOrder ? crypto.randomUUID() : '', input.agreedAt || '');
  return getPurchase(id)!;
}

export function getPurchase(id: string): Purchase | null {
  const r = store().prepare('SELECT * FROM purchases WHERE id = ?').get(String(id || ''));
  return r ? purchaseFromRow(r) : null;
}

export function getPurchaseByToken(token: string): Purchase | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(String(token || ''))) return null;
  const r = store().prepare('SELECT * FROM purchases WHERE token = ?').get(token);
  return r ? purchaseFromRow(r) : null;
}

export function findPurchaseBySession(sessionId: string): Purchase | null {
  const r = sessionId ? store().prepare('SELECT * FROM purchases WHERE session_id = ?').get(sessionId) : null;
  return r ? purchaseFromRow(r) : null;
}

export function findPurchaseByIntent(paymentIntent: string): Purchase | null {
  if (!paymentIntent) return null;
  const r = store().prepare('SELECT * FROM purchases WHERE payment_intent = ?').get(paymentIntent);
  return r ? purchaseFromRow(r) : null;
}

const PURCHASE_COLUMNS: Partial<Record<keyof Purchase, string>> = {
  status: 'status',
  sessionId: 'session_id',
  paymentIntent: 'payment_intent',
  paidAt: 'paid_at',
  refundedAt: 'refunded_at',
  orderId: 'order_id',
  packageKey: 'package_key',
  error: 'error',
};

export function updatePurchase(id: string, patch: Partial<Pick<Purchase, 'status' | 'sessionId' | 'paymentIntent' | 'paidAt' | 'refundedAt' | 'orderId' | 'packageKey' | 'error'>>): Purchase | null {
  const sets: string[] = [];
  const values: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = PURCHASE_COLUMNS[k as keyof Purchase];
    if (!col || v === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(v as string | number | null);
  }
  sets.push('updated_at = ?');
  values.push(new Date().toISOString(), id);
  store().prepare(`UPDATE purchases SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return getPurchase(id);
}

/** Move a purchase from one state to another, only if it is still in the first. True when this call did it. */
export function claimPurchase(id: string, from: PurchaseStatus, to: PurchaseStatus): boolean {
  return store().prepare('UPDATE purchases SET status = ?, updated_at = ? WHERE id = ? AND status = ?').run(to, new Date().toISOString(), id, from).changes === 1;
}

export function listPurchases(limit = 100): Purchase[] {
  return (store().prepare('SELECT * FROM purchases ORDER BY created_at DESC LIMIT ?').all(Math.min(500, Math.max(1, limit))) as any[]).map(purchaseFromRow);
}

/** Checkouts opened by one address since a time: for the limit on the public page. */
export function purchasesBy(ip: string, sinceIso: string): number {
  return Number((store().prepare('SELECT COUNT(*) AS n FROM purchases WHERE ip = ? AND created_at >= ?').get(ip, sinceIso) as any).n);
}

/** Money taken and returned since a time, per currency. */
export function paymentsSince(sinceIso: string): { currency: string; paid: number; count: number; refunded: number; refunds: number; waiting: number }[] {
  return (store()
    .prepare(
      `SELECT currency,
              SUM(CASE WHEN paid_at >= ? THEN amount ELSE 0 END) AS paid,
              SUM(CASE WHEN paid_at >= ? THEN 1 ELSE 0 END) AS count,
              SUM(CASE WHEN refunded_at >= ? THEN amount ELSE 0 END) AS refunded,
              SUM(CASE WHEN refunded_at >= ? THEN 1 ELSE 0 END) AS refunds,
              SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS waiting
         FROM purchases WHERE paid_at != '' GROUP BY currency`,
    )
    .all(sinceIso, sinceIso, sinceIso, sinceIso) as any[]).map((r) => ({ currency: r.currency, paid: Number(r.paid), count: Number(r.count), refunded: Number(r.refunded), refunds: Number(r.refunds), waiting: Number(r.waiting) }));
}

/** Keep a payment delivery once. False when it was already kept (a repeat). */
export function recordPaymentEvent(eventId: string, type: string, purchaseId: string): boolean {
  return store().prepare('INSERT OR IGNORE INTO payment_events (event_id, received_at, type, purchase_id) VALUES (?, ?, ?, ?)').run(eventId, new Date().toISOString(), type, purchaseId).changes === 1;
}

// --------------------------- Company orders (batches) ----------------------

export interface Batch {
  id: string;
  createdAt: string;
  companyId: string;
  createdBy: string;
  provider: Provider;
  status: 'pending' | 'paid' | 'expired' | 'refunded';
  mode: string;
  planName: string;
  quantity: number;
  amount: number;
  currency: string;
  sessionId: string;
  paymentIntent: string;
  /** On account: when the owner marked it as paid by invoice. */
  settledAt: string;
}

const batchFrom = (r: any): Batch => ({
  id: r.id, createdAt: r.created_at, companyId: r.company_id, createdBy: r.created_by, provider: r.provider, status: r.status, mode: r.mode, planName: r.plan_name,
  quantity: Number(r.quantity), amount: Number(r.amount), currency: r.currency, sessionId: r.session_id, paymentIntent: r.payment_intent, settledAt: r.settled_at,
});

export function createBatch(b: Pick<Batch, 'companyId' | 'createdBy' | 'provider' | 'mode' | 'planName' | 'quantity' | 'amount' | 'currency'>): Batch {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  store()
    .prepare("INSERT INTO batches (id, created_at, updated_at, company_id, created_by, provider, status, mode, plan_name, quantity, amount, currency) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)")
    .run(id, now, now, b.companyId, b.createdBy, b.provider, b.mode, b.planName, b.quantity, b.amount, b.currency);
  return getBatch(id)!;
}
export function getBatch(id: string): Batch | null {
  const r = store().prepare('SELECT * FROM batches WHERE id = ?').get(String(id || ''));
  return r ? batchFrom(r) : null;
}
export function batchesOf(companyId: string, limit = 100): Batch[] {
  return (store().prepare('SELECT * FROM batches WHERE company_id = ? ORDER BY created_at DESC LIMIT ?').all(companyId, limit) as any[]).map(batchFrom);
}
export function findBatchBySession(sessionId: string): Batch | null {
  const r = sessionId ? store().prepare('SELECT * FROM batches WHERE session_id = ?').get(sessionId) : null;
  return r ? batchFrom(r) : null;
}
export function findBatchByIntent(paymentIntent: string): Batch | null {
  const r = paymentIntent ? store().prepare('SELECT * FROM batches WHERE payment_intent = ?').get(paymentIntent) : null;
  return r ? batchFrom(r) : null;
}
export function setBatchPayment(id: string, p: { sessionId?: string; paymentIntent?: string }): void {
  store().prepare("UPDATE batches SET session_id = COALESCE(?, session_id), payment_intent = COALESCE(?, payment_intent), updated_at = ? WHERE id = ?").run(p.sessionId ?? null, p.paymentIntent ?? null, new Date().toISOString(), id);
}
/** Move a company order and every purchase in it from one state to another, together. True when this call did it. */
export function claimBatch(id: string, from: Batch['status'], to: Batch['status']): boolean {
  return inTransaction(() => {
    const now = new Date().toISOString();
    if (store().prepare('UPDATE batches SET status = ?, updated_at = ? WHERE id = ? AND status = ?').run(to, now, id, from).changes !== 1) return false;
    if (to === 'refunded') store().prepare("UPDATE purchases SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE batch_id = ? AND status <> 'refunded'").run(now, now, id);
    else store().prepare("UPDATE purchases SET status = ?, updated_at = ?, paid_at = CASE WHEN ? = 'paid' THEN ? ELSE paid_at END WHERE batch_id = ? AND status = ?").run(to, now, to, now, id, from);
    return true;
  });
}
export function purchasesOfBatch(id: string): Purchase[] {
  return id ? (store().prepare('SELECT * FROM purchases WHERE batch_id = ? ORDER BY name, id').all(id) as any[]).map(purchaseFromRow) : [];
}
/** What a company has ordered on account and not yet settled, without what was refunded. */
export function openAccount(companyId: string, currency: string): number {
  const r = store()
    .prepare("SELECT COALESCE(SUM(p.amount), 0) AS n FROM purchases p JOIN batches b ON b.id = p.batch_id WHERE b.company_id = ? AND b.currency = ? AND b.provider = 'account' AND b.settled_at = '' AND p.status IN ('paid', 'fulfilled')")
    .get(companyId, currency) as any;
  return Number(r.n);
}
export function settleAccount(companyId: string): number {
  return Number(store().prepare("UPDATE batches SET settled_at = ? WHERE company_id = ? AND provider = 'account' AND settled_at = ''").run(new Date().toISOString(), companyId).changes);
}
/** Company orders that were paid but whose eSIMs were never started (the app was restarted): safe to go on with. */
export function stalledBatches(beforeIso: string): string[] {
  return (store().prepare("SELECT DISTINCT batch_id FROM purchases WHERE batch_id <> '' AND status = 'paid' AND error = '' AND order_id = '' GROUP BY batch_id HAVING MAX(updated_at) < ?").all(beforeIso) as any[]).map((r) => r.batch_id);
}
