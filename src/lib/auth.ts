// Who may use /admin: accounts with a password and a one-time code from an
// authenticator app, and sessions kept in the database so they can be ended.
// The first account is made when the owner arrives from rhcsolutions.com with a
// signed entry link (see main-site.ts); it then sets a password and two-step
// sign-in on /admin/account.
import crypto from 'crypto';
import { cookies, headers } from 'next/headers';
import { database } from './db';
import { getSecret } from './settings';
import { matchTotp, newTotpSecret } from './totp';

export const SESSION_COOKIE = '__Host-esim-session';
const SESSION_HOURS = 12;
export const MIN_PASSWORD = 12;

export interface Admin {
  id: string;
  email: string;
  name: string;
  hasPassword: boolean;
  totpOn: boolean;
}

let ready = false;
function db() {
  const d = database();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      pass_hash TEXT NOT NULL DEFAULT '',
      totp_secret TEXT NOT NULL DEFAULT '',
      totp_pending TEXT NOT NULL DEFAULT '',
      totp_last_step INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS auth_failures (
      key TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_failures_key ON auth_failures (key, at);`);
    ready = true;
  }
  return d;
}

const shape = (r: any): Admin => ({ id: r.id, email: r.email, name: r.name, hasPassword: !!r.pass_hash, totpOn: !!r.totp_secret });
const normalEmail = (e: unknown) => String(e || '').trim().toLowerCase().slice(0, 200);

export function adminCount(): number {
  return Number((db().prepare('SELECT COUNT(*) AS n FROM admins').get() as any).n);
}

export function listAdmins(): Admin[] {
  return (db().prepare('SELECT * FROM admins ORDER BY created_at').all() as any[]).map(shape);
}

export function findAdmin(email: string): Admin | null {
  const r = db().prepare('SELECT * FROM admins WHERE email = ?').get(normalEmail(email));
  return r ? shape(r) : null;
}

export function createAdmin(email: string, name = ''): Admin {
  const e = normalEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('That email address does not look right.');
  const found = findAdmin(e);
  if (found) return found;
  db().prepare('INSERT INTO admins (id, email, name, created_at) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), e, String(name || '').slice(0, 120), new Date().toISOString());
  return findAdmin(e)!;
}

// ---- Passwords: scrypt with a salt per account

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  return `scrypt$32768$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function passwordMatches(stored: string, password: string): boolean {
  const [kind, n, r, p, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 128 * 1024 * 1024 });
  return crypto.timingSafeEqual(want, got);
}

export function passwordProblem(password: string): string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > 200) return 'That password is too long.';
  if (/^(.)\1+$/.test(password) || /^(?:0123456789|1234567890|password)/i.test(password)) return 'That password is too easy to guess.';
  return '';
}

export function setPassword(adminId: string, password: string): void {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  db().prepare('UPDATE admins SET pass_hash = ? WHERE id = ?').run(hashPassword(password), adminId);
}

/** The work of a password check, for a sign-in try that names no account: both then take as long. */
export function burnPasswordCheck(password: string): void {
  crypto.scryptSync(String(password || ''), Buffer.alloc(16), 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
}

export function checkPassword(adminId: string, password: string): boolean {
  const r = db().prepare('SELECT pass_hash FROM admins WHERE id = ?').get(adminId) as any;
  return !!r?.pass_hash && passwordMatches(r.pass_hash, String(password || ''));
}

// ---- Two-step sign-in

/** Start setting up an authenticator app: the secret is kept aside until a code from it is confirmed. */
export function beginTotp(adminId: string): string {
  const secret = newTotpSecret();
  db().prepare('UPDATE admins SET totp_pending = ? WHERE id = ?').run(secret, adminId);
  return secret;
}

export function confirmTotp(adminId: string, code: string): boolean {
  const r = db().prepare('SELECT totp_pending FROM admins WHERE id = ?').get(adminId) as any;
  const step = r?.totp_pending ? matchTotp(r.totp_pending, code) : -1;
  if (step < 0) return false;
  db().prepare("UPDATE admins SET totp_secret = totp_pending, totp_pending = '', totp_last_step = ? WHERE id = ?").run(step, adminId);
  return true;
}

/** Check a sign-in code. Each code is accepted once. */
export function useTotp(adminId: string, code: string): boolean {
  const r = db().prepare('SELECT totp_secret, totp_last_step FROM admins WHERE id = ?').get(adminId) as any;
  if (!r?.totp_secret) return false;
  const step = matchTotp(r.totp_secret, code);
  if (step < 0 || step <= Number(r.totp_last_step)) return false;
  db().prepare('UPDATE admins SET totp_last_step = ? WHERE id = ?').run(step, adminId);
  return true;
}

// ---- Too many wrong sign-ins

const WINDOW_MS = 15 * 60_000;

export function tooManyFailures(key: string, limit: number): boolean {
  const since = Date.now() - WINDOW_MS;
  db().prepare('DELETE FROM auth_failures WHERE at < ?').run(since);
  return Number((db().prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE key = ? AND at >= ?').get(key, since) as any).n) >= limit;
}

export function noteFailure(key: string): void {
  db().prepare('INSERT INTO auth_failures (key, at) VALUES (?, ?)').run(key, Date.now());
}

export function clearFailures(key: string): void {
  db().prepare('DELETE FROM auth_failures WHERE key = ?').run(key);
}

// ---- Sessions

const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export function startSession(adminId: string, ip = ''): { token: string; maxAge: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db().prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date(now).toISOString());
  db().prepare('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at, ip) VALUES (?, ?, ?, ?, ?)').run(hashToken(token), adminId, new Date(now).toISOString(), new Date(now + SESSION_HOURS * 3600_000).toISOString(), ip.slice(0, 64));
  db().prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(new Date(now).toISOString(), adminId);
  return { token, maxAge: SESSION_HOURS * 3600 };
}

export function endSession(token: string): void {
  if (token) db().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function endOtherSessions(adminId: string, keepToken: string): void {
  db().prepare('DELETE FROM sessions WHERE admin_id = ? AND token_hash <> ?').run(adminId, hashToken(keepToken || '-'));
}

export function adminForToken(token: string): Admin | null {
  if (!token || token.length > 200) return null;
  const r = db().prepare('SELECT a.* FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?').get(hashToken(token), new Date().toISOString());
  return r ? shape(r) : null;
}

export function sessionCookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function tokenFromCookieHeader(header: string | null): string {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}

/** A request that changes something must come from this app's own pages, not from another site. */
function sameOrigin(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const origin = request.headers.get('origin');
  if (!origin) return true; // not a browser page: no other site is involved
  try {
    const host = new URL(origin).host;
    const own = [request.headers.get('x-forwarded-host'), request.headers.get('host'), new URL(getSecret('PUBLIC_URL') || 'https://esim.heimman.com').host];
    return own.some((h) => !!h && h.split(',')[0].trim() === host);
  } catch {
    return false;
  }
}

/** For API routes: the signed-in admin, or null. */
export function adminOf(request: Request): Admin | null {
  if (!sameOrigin(request)) return null;
  return adminForToken(tokenFromCookieHeader(request.headers.get('cookie')));
}

/** For API routes that only need a name for the record. */
export async function adminEmail(request: Request): Promise<string | null> {
  return adminOf(request)?.email || null;
}

export function sessionTokenOf(request: Request): string {
  return tokenFromCookieHeader(request.headers.get('cookie'));
}

/** For pages: the signed-in admin, or null. */
export async function currentAdmin(): Promise<Admin | null> {
  const jar = await cookies();
  return adminForToken(jar.get(SESSION_COOKIE)?.value || '');
}

export async function requestIp(): Promise<string> {
  const h = await headers();
  return (h.get('cf-connecting-ip') || h.get('x-real-ip') || '').slice(0, 64);
}
