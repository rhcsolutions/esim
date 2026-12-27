// Customer accounts: people who buy eSIMs. Kept apart from the admin accounts
// (auth.ts) in every way: own tables, own cookie, no roles.
//
// An address is always proven with a 6-digit code that was emailed to it: when
// registering, when signing in with a code, and before an account moves to
// another address. That proof is what makes it safe to show every eSIM ordered
// with that address, also from before the account existed. A password is a
// choice, set later in the account; the emailed code keeps working next to it.
//
// Changing the password or the address and deleting the account need a sign-in
// or a confirmation from the last 15 minutes, so a session left open on a
// shared device is not enough.
//
// A code belongs to the browser that asked for it (an id only that browser
// has), so wrong guesses made elsewhere cannot use up someone's code. Codes,
// ids and session tokens are stored as hashes.
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { burnPasswordCheck, clearFailures, hashPassword, noteFailure, passwordMatches, passwordProblem, sameOrigin, tooManyFailures } from './auth';
import { database, inTransaction, type Db } from './db';
import { deviceName } from './device';
import { eraseRecords, moveRecords, unfinishedFor } from './firsty/store';

export const CUSTOMER_COOKIE = '__Host-esim-customer';
const SESSION_DAYS = 30;
export const CODE_MINUTES = 10;
const CODE_TRIES = 5;
/** The wording of the terms and the privacy page a customer agreed to. Change it when either changes: everyone is then asked to accept again before they buy. */
export const TERMS_VERSION = '2026-12-27-2';
export const CONFIRM_MINUTES = 15;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface Customer {
  id: string;
  email: string;
  name: string;
  /** Where they live: two-letter code. Empty in accounts from before it was asked. */
  country: string;
  hasPassword: boolean;
  termsAt: string;
  termsVersion: string;
  /** Earlier versions they accepted, with the time: what they bought then stays under those. */
  termsBefore: string;
  createdAt: string;
}

/** Registered in full, but the terms have changed since they accepted them. */
export const termsDue = (c: Customer) => !!(c.name && c.country && c.termsAt) && c.termsVersion !== TERMS_VERSION;

/** Registered in full, so they may buy: name, country, and the terms of today accepted. */
export const canBuy = (c: Customer) => !!(c.name && c.country && c.termsAt) && !termsDue(c);

export interface Details { name: string; country: string }

let ready: Db | null = null;
function db(): Db {
  if (ready) return ready;
  const d = database();
  d.exec(`CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customer_sessions (
    token_hash TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    device TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS customer_sessions_of ON customer_sessions (customer_id);
  CREATE TABLE IF NOT EXISTS customer_codes (
    id_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    ip TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );`);
  const add = (table: string, columns: Record<string, string>) => {
    const have = new Set((d.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name));
    for (const [name, ddl] of Object.entries(columns)) if (!have.has(name)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
  };
  add('customers', { country: "TEXT NOT NULL DEFAULT ''", pass_hash: "TEXT NOT NULL DEFAULT ''", terms_at: "TEXT NOT NULL DEFAULT ''", terms_version: "TEXT NOT NULL DEFAULT ''", terms_before: "TEXT NOT NULL DEFAULT ''" });
  add('customer_sessions', { confirmed_at: 'INTEGER NOT NULL DEFAULT 0' });
  add('customer_codes', { purpose: "TEXT NOT NULL DEFAULT 'signin'", details: "TEXT NOT NULL DEFAULT ''" });
  return (ready = d);
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const fromRow = (r: any): Customer => ({ id: r.id, email: r.email, name: r.name, country: r.country, hasPassword: !!r.pass_hash, termsAt: r.terms_at, termsVersion: r.terms_version, termsBefore: r.terms_before, createdAt: r.created_at });

// ---- Codes

/** What a code may be used for. One sent for one thing never works for another. */
export type Purpose = 'signin' | `confirm:${string}` | `email:${string}`;

/** A new code for this address, or null when too many were asked for. The id goes to the browser, the code only by email. */
export function newCode(email: string, ip: string, purpose: Purpose = 'signin', details: Details | null = null): { id: string; code: string } | null {
  const now = Date.now();
  db().prepare('DELETE FROM customer_codes WHERE created_at < ?').run(now - DAY);
  const asked = (column: 'email' | 'ip', value: string, since: number) =>
    Number((db().prepare(`SELECT COUNT(*) AS n FROM customer_codes WHERE ${column} = ? AND created_at >= ?`).get(value, since) as any).n);
  if (asked('email', email, now - HOUR) >= 5 || asked('email', email, now - DAY) >= 15 || asked('ip', ip, now - HOUR) >= 20) return null;
  const id = crypto.randomBytes(24).toString('base64url');
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  db().prepare('INSERT INTO customer_codes (id_hash, email, ip, code_hash, created_at, purpose, details) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sha(id), email, ip, sha(`${id}:${code}`), now, purpose, details ? JSON.stringify(details) : '');
  return { id, code };
}

/** The address a code was sent to (and what was filled in when registering), when the code is right. Each code works once, within its time and tries. */
export function redeemCode(id: string, code: string, purpose: Purpose = 'signin'): { email: string; details: Details | null } | null {
  const key = sha(id);
  // The try is counted before the code is compared, so tries sent at the same moment all count.
  const counted = db().prepare('UPDATE customer_codes SET tries = tries + 1 WHERE id_hash = ? AND purpose = ? AND used = 0 AND tries < ? AND created_at >= ?').run(key, purpose, CODE_TRIES, Date.now() - CODE_MINUTES * 60_000);
  if (!Number(counted.changes)) return null;
  const r = db().prepare('SELECT email, code_hash, details FROM customer_codes WHERE id_hash = ?').get(key) as any;
  if (!r || !crypto.timingSafeEqual(Buffer.from(r.code_hash), Buffer.from(sha(`${id}:${code}`)))) return null;
  const taken = db().prepare('UPDATE customer_codes SET used = 1 WHERE id_hash = ? AND used = 0').run(key);
  return Number(taken.changes) ? { email: r.email, details: r.details ? JSON.parse(r.details) : null } : null;
}

// ---- Accounts and sessions

/** Sign in the owner of a proven address: the account is made on the first time. */
export function signInCustomer(email: string, userAgent: string, details: Details | null = null): { customer: Customer; cookie: string } {
  db().prepare("INSERT OR IGNORE INTO customers (id, email, created_at) VALUES (?, ?, ?)").run(crypto.randomUUID(), email, new Date().toISOString());
  const customer = fromRow(db().prepare('SELECT * FROM customers WHERE email = ?').get(email));
  // Someone who already has an account and registers again signs in; only what is missing is filled in.
  if (details && !canBuy(customer)) Object.assign(customer, completeCustomer(customer, details));
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db().prepare('DELETE FROM customer_sessions WHERE expires_at < ?').run(now);
  db().prepare('INSERT INTO customer_sessions (token_hash, customer_id, device, created_at, seen_at, confirmed_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sha(token), customer.id, deviceName(userAgent), now, now, now, now + SESSION_DAYS * DAY);
  return { customer, cookie: cookie(token, SESSION_DAYS * 86400) };
}

const cookie = (value: string, maxAge: number) => `${CUSTOMER_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
export const SIGNED_OUT = cookie('', 0);

function customerForToken(token: string): Customer | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const now = Date.now();
  const r = db().prepare('SELECT c.*, s.seen_at FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ?').get(sha(token), now) as any;
  if (!r) return null;
  if (now - r.seen_at > HOUR) db().prepare('UPDATE customer_sessions SET seen_at = ? WHERE token_hash = ?').run(now, sha(token));
  return fromRow(r);
}

const tokenOf = (request: Request) => new RegExp(`(?:^|;\\s*)${CUSTOMER_COOKIE}=([^;]*)`).exec(request.headers.get('cookie') || '')?.[1] || '';

/** For pages: the signed-in customer, or null. */
export async function currentCustomer(): Promise<Customer | null> {
  return customerForToken((await cookies()).get(CUSTOMER_COOKIE)?.value || '');
}

/** For API routes: the signed-in customer, or null; also null when another site sent a changing request. */
export function customerOf(request: Request): Customer | null {
  return sameOrigin(request) ? customerForToken(tokenOf(request)) : null;
}

export interface Device { name: string; seenAt: number; current: boolean }
export async function devicesOf(customerId: string): Promise<Device[]> {
  const mine = sha((await cookies()).get(CUSTOMER_COOKIE)?.value || '');
  const rows = db().prepare('SELECT token_hash, device, seen_at FROM customer_sessions WHERE customer_id = ? AND expires_at > ? ORDER BY seen_at DESC').all(customerId, Date.now()) as any[];
  return rows.map((r) => ({ name: r.device, seenAt: Number(r.seen_at), current: r.token_hash === mine })).sort((a, b) => Number(b.current) - Number(a.current));
}

export function signOutCustomer(request: Request, customerId: string, others: boolean): void {
  db().prepare(`DELETE FROM customer_sessions WHERE customer_id = ? AND token_hash ${others ? '<>' : '='} ?`).run(customerId, sha(tokenOf(request)));
}

/** Finish a registration: fills in what is still empty and records that the terms were accepted. */
export function completeCustomer(c: Customer, d: Details): Customer {
  db().prepare("UPDATE customers SET name = CASE WHEN name = '' THEN ? ELSE name END, country = CASE WHEN country = '' THEN ? ELSE country END WHERE id = ?").run(d.name, d.country, c.id);
  acceptTerms(c.id);
  return fromRow(db().prepare('SELECT * FROM customers WHERE id = ?').get(c.id));
}

/** Record that today's terms were accepted; what was accepted before is kept beside it. Accepting twice changes nothing. */
export function acceptTerms(id: string): void {
  db().prepare("UPDATE customers SET terms_before = CASE WHEN terms_at = '' THEN terms_before ELSE trim(terms_before || ' ' || terms_version || ' (' || terms_at || ')') END, terms_at = ?, terms_version = ? WHERE id = ? AND terms_version <> ?").run(new Date().toISOString(), TERMS_VERSION, id, TERMS_VERSION);
}

export function updateCustomer(id: string, d: Details): void {
  db().prepare('UPDATE customers SET name = ?, country = ? WHERE id = ?').run(d.name, d.country, id);
}

// ---- Password

/** The account of an address and password, null when either is wrong, or 'wait' after too many tries. Both wrong answers take as long. */
export function checkCustomerPassword(email: string, password: string, ip: string): Customer | null | 'wait' {
  const keys = [`customer:${email}`, `customer-ip:${ip}`];
  if (tooManyFailures(keys[0], 5) || tooManyFailures(keys[1], 20)) return 'wait';
  const r = db().prepare('SELECT * FROM customers WHERE email = ?').get(email) as any;
  if (!r?.pass_hash) burnPasswordCheck(password);
  if (r?.pass_hash && passwordMatches(r.pass_hash, password)) {
    clearFailures(keys[0]);
    return fromRow(r);
  }
  for (const k of keys) noteFailure(k);
  return null;
}

/** Set or change the password; every other device is signed out. Returns what is wrong with it, or ''. */
export function setCustomerPassword(request: Request, c: Customer, password: string): string {
  const problem = passwordProblem(password);
  if (problem) return problem;
  db().prepare('UPDATE customers SET pass_hash = ? WHERE id = ?').run(hashPassword(password), c.id);
  signOutCustomer(request, c.id, true);
  return '';
}

// ---- Is it really them, just now?

const confirmedSince = (token: string) => !!db().prepare('SELECT 1 FROM customer_sessions WHERE token_hash = ? AND confirmed_at >= ?').get(sha(token), Date.now() - CONFIRM_MINUTES * 60_000);
/** For API routes. */
export const isConfirmed = (request: Request) => confirmedSince(tokenOf(request));
/** For pages. */
export const isConfirmedNow = async () => confirmedSince((await cookies()).get(CUSTOMER_COOKIE)?.value || '');
export function confirmSession(request: Request): void {
  db().prepare('UPDATE customer_sessions SET confirmed_at = ? WHERE token_hash = ?').run(Date.now(), sha(tokenOf(request)));
}

// ---- Another address, and leaving

export const customerExists = (email: string) => !!db().prepare('SELECT 1 FROM customers WHERE email = ?').get(email);

/** Move the account and its records to an address its owner has just proven. Returns what stands in the way, or ''. */
export function changeCustomerEmail(request: Request, c: Customer, email: string): string {
  const problem = inTransaction(() => {
    if (customerExists(email)) return 'There is already an account with this address. Sign in with it, or choose another one.';
    // An eSIM being ordered right now would still go to the old address.
    if (unfinishedFor(c.email)) return 'An order you paid for is still being prepared. Try again when it is ready, or contact us.';
    db().prepare('UPDATE customers SET email = ? WHERE id = ?').run(email, c.id);
    moveRecords(c.email, email);
    db().prepare('DELETE FROM customer_codes WHERE email = ?').run(c.email);
    return '';
  });
  if (!problem) signOutCustomer(request, c.id, true);
  return problem;
}

/**
 * Delete the account and erase the person from everything that does not have to
 * be kept: see eraseRecords. Returns what stands in the way, or ''.
 */
export function deleteCustomer(c: Customer): string {
  return inTransaction(() => {
    if (unfinishedFor(c.email)) return 'An order you paid for is still being prepared. Try again when it is ready, or contact us.';
    db().prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(c.id);
    db().prepare('DELETE FROM customer_codes WHERE email = ?').run(c.email);
    db().prepare('DELETE FROM customers WHERE id = ?').run(c.id);
    eraseRecords(c.email);
    return '';
  });
}

/** Every account, for the CRM. */
export function listCustomers(): Customer[] {
  return (db().prepare('SELECT * FROM customers ORDER BY created_at').all() as any[]).map(fromRow);
}

/** Codes and sessions that no longer work are not kept. Called once a day (retention.ts). */
export function forgetExpired(now = Date.now()): void {
  db().prepare('DELETE FROM customer_codes WHERE created_at < ?').run(now - DAY);
  db().prepare('DELETE FROM customer_sessions WHERE expires_at < ?').run(now);
}
