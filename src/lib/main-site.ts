// The move from rhcsolutions.com. Until the owner presses "Finish the move" on
// /admin/account, this app accepts two things signed by the main site:
//   - the data and settings of the eSIM pages (POST /api/setup/import), and
//   - an entry link that signs the main site's admin in here (/admin/enter).
// The main site's public key is read from the main site itself over https, so
// no key is ever typed or stored here. After "Finish the move" both are refused
// for good, and this app stands alone.
import crypto from 'crypto';
import { database } from './db';
import { getSecret, publicUrl, setSecrets } from './settings';

export const MAIN_ORIGIN = 'https://rhcsolutions.com';
const KEY_URL = `${MAIN_ORIGIN}/api/esim/move-key`;
const FINISHED = 'MOVE_FINISHED';

export function moveOpen(): boolean {
  return getSecret(FINISHED) !== 'yes';
}

export function finishMove(): void {
  setSecrets({ [FINISHED]: 'yes' });
}

async function mainKey(): Promise<crypto.KeyObject | null> {
  try {
    const res = await fetch(KEY_URL, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const jwk: any = await res.json();
    if (jwk?.kty !== 'OKP' || jwk?.crv !== 'Ed25519' || typeof jwk?.x !== 'string' || jwk.d !== undefined) return null;
    return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, format: 'jwk' });
  } catch {
    return null;
  }
}

function claimOnce(jti: string, exp: number): boolean {
  const db = database();
  db.exec('CREATE TABLE IF NOT EXISTS used_tokens (jti TEXT PRIMARY KEY, exp INTEGER NOT NULL)');
  db.prepare('DELETE FROM used_tokens WHERE exp < ?').run(Math.floor(Date.now() / 1000) - 3600);
  try {
    db.prepare('INSERT INTO used_tokens (jti, exp) VALUES (?, ?)').run(jti, exp);
    return true;
  } catch {
    return false; // seen before
  }
}

export type Opened = { ok: true; body: Record<string, any> } | { ok: false; status: number; why: string };

/**
 * Check something the main site signed: "<base64url JSON>.<base64url signature>".
 * It must be for this address, for this purpose, fresh, and not used before.
 */
export async function openEnvelope(envelope: unknown, purpose: 'enter' | 'import'): Promise<Opened> {
  if (!moveOpen()) return { ok: false, status: 410, why: 'The move is finished: this app no longer accepts anything from the main site.' };
  const text = typeof envelope === 'string' ? envelope : '';
  const dot = text.indexOf('.');
  if (dot < 1 || text.indexOf('.', dot + 1) !== -1) return { ok: false, status: 400, why: 'Not a signed message.' };
  const payload = text.slice(0, dot);
  const signature = Buffer.from(text.slice(dot + 1), 'base64url');
  const key = await mainKey();
  if (!key) return { ok: false, status: 424, why: 'The main site could not be asked for its key.' };
  let valid = false;
  try {
    valid = signature.length === 64 && crypto.verify(null, Buffer.from(payload), key, signature);
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, status: 401, why: 'The signature is not the main site’s.' };

  let body: any;
  try {
    body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, status: 400, why: 'Not a signed message.' };
  }
  const now = Math.floor(Date.now() / 1000);
  const host = new URL(publicUrl()).host;
  if (body?.purpose !== purpose) return { ok: false, status: 400, why: 'Signed for something else.' };
  if (body?.aud !== host) return { ok: false, status: 400, why: 'Signed for another address.' };
  if (typeof body.iat !== 'number' || typeof body.exp !== 'number' || body.exp - body.iat > 600 || body.iat > now + 60 || body.exp < now) {
    return { ok: false, status: 401, why: 'Too old. Start again from the main site.' };
  }
  if (typeof body.jti !== 'string' || body.jti.length < 16 || !claimOnce(body.jti, body.exp)) return { ok: false, status: 401, why: 'Already used. Start again from the main site.' };
  return { ok: true, body };
}

// ---- What an import may bring

const SETTINGS = ['FIRSTY_CLIENT_ID', 'FIRSTY_CLIENT_SECRET', 'FIRSTY_MODE', 'STRIPE_SECRET_KEY', 'BREVO_API_KEY', 'SENDER_EMAIL', 'SENDER_NAME', 'OWNER_EMAIL', 'REPLY_TO_EMAIL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'];
const TABLES = ['orders', 'events', 'gift_codes', 'registrations', 'offers', 'purchases', 'payment_events'];

export interface ImportResult {
  settings: string[];
  rows: Record<string, { received: number; added: number; total: number }>;
}

/**
 * Take over the settings and rows of an import. Rows that are already here are
 * kept as they are (they may have moved on since), so sending the same import
 * twice changes nothing. Everything is written in one go, or nothing is.
 */
export function applyImport(body: Record<string, any>): ImportResult {
  const db = database();
  const result: ImportResult = { settings: [], rows: {} };
  db.exec('BEGIN IMMEDIATE');
  try {
    const given = body.settings && typeof body.settings === 'object' ? body.settings : {};
    const keep: Record<string, string> = {};
    for (const key of SETTINGS) {
      const v = given[key];
      // A value already set here by the owner is not replaced.
      if (typeof v === 'string' && v.trim() !== '' && v.length <= 2000 && !getSecret(key)) keep[key] = v.trim();
    }
    setSecrets(keep);
    result.settings = Object.keys(keep);

    const tables = body.tables && typeof body.tables === 'object' ? body.tables : {};
    for (const table of TABLES) {
      const rows: unknown[] = Array.isArray(tables[table]) ? tables[table] : [];
      const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => String(c.name));
      let added = 0;
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const cols = columns.filter((c) => {
          const v = (row as any)[c];
          return v === null || typeof v === 'string' || typeof v === 'number';
        });
        if (cols.length === 0) continue;
        const r = db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => (row as any)[c]));
        added += Number(r.changes);
      }
      result.rows[table] = { received: rows.length, added, total: Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as any).n) };
    }
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
