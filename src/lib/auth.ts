// Who may use /admin: accounts with a password and a one-time code from an
// authenticator app, and sessions kept in the database so they can be ended.
// The first account is made when the owner arrives from rhcsolutions.com with a
// signed entry link (see main-site.ts); it then sets a password and two-step
// sign-in on /admin/account.
import crypto from 'crypto';
import { cookies, headers } from 'next/headers';
import { database, inTransaction } from './db';
import { getSecret } from './settings';
import { matchTotp, newTotpSecret } from './totp';

export const SESSION_COOKIE = '__Host-esim-session';
const SESSION_HOURS = 12;
export const MIN_PASSWORD = 12;

/**
 * super     everything: settings, people, companies, prices, refunds
 * operator  orders, gift codes, requests, payments that need an eSIM
 * manager   the telecom manager of one company: buys and sees that company's eSIMs only
 */
export type Role = 'super' | 'operator' | 'manager';
export const ROLES: Role[] = ['super', 'operator', 'manager'];

export interface Admin {
  role: Role;
  /** The company a manager belongs to. Empty for the others. */
  companyId: string;
  createdAt: string;
  lastLoginAt: string;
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
    CREATE INDEX IF NOT EXISTS auth_failures_key ON auth_failures (key, at);
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      name TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'eur',
      credit INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS invites (
      token_hash TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );`);
    // Accounts from before there were roles are the owner's.
    const have = new Set((d.prepare('PRAGMA table_info(admins)').all() as any[]).map((c) => c.name));
    if (!have.has('role')) d.exec("ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT ''; UPDATE admins SET role = 'super'");
    if (!have.has('company_id')) d.exec("ALTER TABLE admins ADD COLUMN company_id TEXT NOT NULL DEFAULT ''");
    ready = true;
  }
  return d;
}

const shape = (r: any): Admin => ({ role: r.role, companyId: r.company_id || '', createdAt: r.created_at, lastLoginAt: r.last_login_at || '', id: r.id, email: r.email, name: r.name, hasPassword: !!r.pass_hash, totpOn: !!r.totp_secret });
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

export function createAdmin(email: string, name: string, role: Role, companyId = ''): Admin {
  const e = normalEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('That email address does not look right.');
  const found = findAdmin(e);
  if (found) return found;
  db().prepare('INSERT INTO admins (id, email, name, created_at, role, company_id) VALUES (?, ?, ?, ?, ?, ?)').run(crypto.randomUUID(), e, String(name || '').slice(0, 120), new Date().toISOString(), role, role === 'manager' ? companyId : '');
  return findAdmin(e)!;
}

// ---- Passwords: scrypt with a salt per account

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  return `scrypt$32768$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function passwordMatches(stored: string, password: string): boolean {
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
  if (!r) return null;
  const me = shape(r);
  // An unknown role has no rights; a manager of a closed company neither.
  if (!ROLES.includes(me.role)) return null;
  if (me.role === 'manager' && !getCompany(me.companyId)?.active) return null;
  return me;
}

/** Where a person starts after signing in. */
export const homeOf = (a: Admin) => (a.role === 'manager' ? '/admin/company' : '/admin');

export function sessionsOf(adminId: string, currentToken: string): { id: string; createdAt: string; ip: string; current: boolean }[] {
  const now = new Date().toISOString();
  return (db().prepare('SELECT * FROM sessions WHERE admin_id = ? AND expires_at > ? ORDER BY created_at DESC').all(adminId, now) as any[]).map((s) => ({ id: s.token_hash.slice(0, 12), createdAt: s.created_at, ip: s.ip, current: s.token_hash === hashToken(currentToken) }));
}

// ---- Companies

export interface Company {
  id: string;
  createdAt: string;
  name: string;
  currency: string;
  /** How much the company may order on account, in cents. 0: it pays when ordering. */
  credit: number;
  active: boolean;
}
const companyFrom = (r: any): Company => ({ id: r.id, createdAt: r.created_at, name: r.name, currency: r.currency, credit: Number(r.credit), active: !!r.active });

export function getCompany(id: string): Company | null {
  const r = id ? db().prepare('SELECT * FROM companies WHERE id = ?').get(id) : null;
  return r ? companyFrom(r) : null;
}
export function listCompanies(): Company[] {
  return (db().prepare('SELECT * FROM companies ORDER BY name').all() as any[]).map(companyFrom);
}
export function saveCompany(c: { id?: string; name: string; currency: string; credit: number; active: boolean }): Company {
  const id = c.id || crypto.randomUUID();
  db()
    .prepare('INSERT INTO companies (id, created_at, name, currency, credit, active) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, currency = excluded.currency, credit = excluded.credit, active = excluded.active')
    .run(id, new Date().toISOString(), c.name, c.currency, c.credit, c.active ? 1 : 0);
  return getCompany(id)!;
}

// ---- People

export function getAdmin(id: string): Admin | null {
  const r = db().prepare('SELECT * FROM admins WHERE id = ?').get(String(id || ''));
  return r ? shape(r) : null;
}
export function setName(id: string, name: string): void {
  db().prepare('UPDATE admins SET name = ? WHERE id = ?').run(name.slice(0, 120), id);
}
/** Change what a person may do. Their sessions end, so the change counts at once. */
export function setRole(id: string, role: Role, companyId: string): void {
  db().prepare('UPDATE admins SET role = ?, company_id = ? WHERE id = ?').run(role, role === 'manager' ? companyId : '', id);
  db().prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
}
export function removeAdmin(id: string): void {
  inTransaction(() => {
    for (const t of ['sessions', 'invites']) db().prepare(`DELETE FROM ${t} WHERE admin_id = ?`).run(id);
    db().prepare('DELETE FROM admins WHERE id = ?').run(id);
  });
}
/** For a lost phone: two-step sign-in off, and signed out everywhere. */
export function clearTotp(id: string): void {
  db().prepare("UPDATE admins SET totp_secret = '', totp_pending = '' WHERE id = ?").run(id);
  db().prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
}

export const INVITE_HOURS = 72;
/** A link that lets a person choose their password, once. A new link replaces the one before. */
export function newInvite(adminId: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  db().prepare('DELETE FROM invites WHERE admin_id = ?').run(adminId);
  db().prepare('INSERT INTO invites (token_hash, admin_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), adminId, new Date(Date.now() + INVITE_HOURS * 3600_000).toISOString());
  return token;
}
export function invitedBy(token: string): Admin | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const r = db().prepare('SELECT admin_id FROM invites WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), new Date().toISOString()) as any;
  return r ? getAdmin(r.admin_id) : null;
}
/** Use the link: it works once, and every earlier session of the account ends. */
export function acceptInvite(token: string, password: string): Admin | null {
  const who = invitedBy(token);
  if (!who || db().prepare('DELETE FROM invites WHERE token_hash = ?').run(hashToken(token)).changes !== 1) return null;
  setPassword(who.id, password);
  db().prepare('DELETE FROM sessions WHERE admin_id = ?').run(who.id);
  return who;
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
export function sameOrigin(request: Request): boolean {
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

/** For API routes: whoever is signed in, a company's manager included. Only for a person's own account. */
export function accountOf(request: Request): Admin | null {
  if (!sameOrigin(request)) return null;
  return adminForToken(tokenFromCookieHeader(request.headers.get('cookie')));
}

/** For API routes: the signed-in admin or operator, or null. Never a company's manager. */
export function adminOf(request: Request): Admin | null {
  const me = accountOf(request);
  return me && (me.role === 'super' || me.role === 'operator') ? me : null;
}

/** For API routes that change how the app works: a super admin, or null. */
export function superOf(request: Request): Admin | null {
  const me = accountOf(request);
  return me?.role === 'super' ? me : null;
}

/** For API routes of the company pages: a manager and their company, or null. */
export function managerOf(request: Request): { me: Admin; company: Company } | null {
  const me = accountOf(request);
  const company = me?.role === 'manager' ? getCompany(me.companyId) : null;
  return me && company?.active ? { me, company } : null;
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
