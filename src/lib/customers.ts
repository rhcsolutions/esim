// Customer accounts: people who buy eSIMs. Kept apart from the admin accounts
// (auth.ts) in every way: own tables, own cookie, no roles.
//
// There is no password. Signing in means typing a 6-digit code that was emailed
// to the address, and the first sign-in creates the account. That proof is what
// makes it safe to show every eSIM ordered with that address, also from before
// the account existed, and why the address of an account cannot be changed.
//
// A code belongs to the browser that asked for it (an id only that browser
// has), so wrong guesses made elsewhere cannot use up someone's code. Codes,
// ids and session tokens are stored as hashes.
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { sameOrigin } from './auth';
import { database, type Db } from './db';
import { deviceName } from './device';

export const CUSTOMER_COOKIE = '__Host-esim-customer';
const SESSION_DAYS = 30;
export const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface Customer {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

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
  return (ready = d);
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const fromRow = (r: any): Customer => ({ id: r.id, email: r.email, name: r.name, createdAt: r.created_at });

// ---- Codes

/** A new code for this address, or null when too many were asked for. The id goes to the browser, the code only by email. */
export function newCode(email: string, ip: string): { id: string; code: string } | null {
  const now = Date.now();
  db().prepare('DELETE FROM customer_codes WHERE created_at < ?').run(now - DAY);
  const asked = (column: 'email' | 'ip', value: string, since: number) =>
    Number((db().prepare(`SELECT COUNT(*) AS n FROM customer_codes WHERE ${column} = ? AND created_at >= ?`).get(value, since) as any).n);
  if (asked('email', email, now - HOUR) >= 5 || asked('email', email, now - DAY) >= 15 || asked('ip', ip, now - HOUR) >= 20) return null;
  const id = crypto.randomBytes(24).toString('base64url');
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  db().prepare('INSERT INTO customer_codes (id_hash, email, ip, code_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(sha(id), email, ip, sha(`${id}:${code}`), now);
  return { id, code };
}

/** The address a code was sent to, when the code is right. Each code works once, within its time and tries. */
export function redeemCode(id: string, code: string): string {
  const key = sha(id);
  // The try is counted before the code is compared, so tries sent at the same moment all count.
  const counted = db().prepare('UPDATE customer_codes SET tries = tries + 1 WHERE id_hash = ? AND used = 0 AND tries < ? AND created_at >= ?').run(key, CODE_TRIES, Date.now() - CODE_MINUTES * 60_000);
  if (!Number(counted.changes)) return '';
  const r = db().prepare('SELECT email, code_hash FROM customer_codes WHERE id_hash = ?').get(key) as any;
  if (!r || !crypto.timingSafeEqual(Buffer.from(r.code_hash), Buffer.from(sha(`${id}:${code}`)))) return '';
  const taken = db().prepare('UPDATE customer_codes SET used = 1 WHERE id_hash = ? AND used = 0').run(key);
  return Number(taken.changes) ? r.email : '';
}

// ---- Accounts and sessions

/** Sign in the owner of a proven address: the account is made on the first time. */
export function signInCustomer(email: string, userAgent: string): { customer: Customer; cookie: string } {
  db().prepare("INSERT OR IGNORE INTO customers (id, email, created_at) VALUES (?, ?, ?)").run(crypto.randomUUID(), email, new Date().toISOString());
  const customer = fromRow(db().prepare('SELECT * FROM customers WHERE email = ?').get(email));
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db().prepare('DELETE FROM customer_sessions WHERE expires_at < ?').run(now);
  db().prepare('INSERT INTO customer_sessions (token_hash, customer_id, device, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(sha(token), customer.id, deviceName(userAgent), now, now, now + SESSION_DAYS * DAY);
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

export function renameCustomer(id: string, name: string): void {
  db().prepare('UPDATE customers SET name = ? WHERE id = ?').run(name, id);
}

/** The account, its sessions and its codes. Orders are business records and stay. */
export function deleteCustomer(c: Customer): void {
  db().prepare('DELETE FROM customer_sessions WHERE customer_id = ?').run(c.id);
  db().prepare('DELETE FROM customers WHERE id = ?').run(c.id);
}
