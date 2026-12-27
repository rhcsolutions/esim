// The app's one database: data/esim.db (SQLite, built into Node, so nothing
// has to be compiled on the server). It holds the settings and secrets, the
// admin accounts, and everything in src/lib/firsty/store.ts. The folder and
// the file are owner-only and are never committed (see .gitignore).
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

export function dataDir(): string {
  return process.env.ESIM_DATA_DIR || path.join(process.cwd(), 'data');
}

// One connection for the whole process: every route is bundled with its own
// copy of this module, so the handle is kept on globalThis.
const g = globalThis as unknown as { __esimDb?: DatabaseSync };

export function database(): DatabaseSync {
  if (g.__esimDb) return g.__esimDb;
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'esim.db');
  const db = new DatabaseSync(file, { allowUnknownNamedParameters: true });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* not the owner: the folder's own permissions still apply */
  }
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  g.__esimDb = db;
  return db;
}

/** Run fn inside one transaction: everything it writes is kept, or nothing is. */
export function inTransaction<T>(fn: () => T): T {
  const db = database();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const BACKUPS_KEPT = 14;

/**
 * A copy of the database once a day in data/backups/, keeping the last 14.
 * Called every minute by the app's clock; does nothing when today's copy exists.
 */
export function backupDaily(now = new Date()): string {
  const dir = path.join(dataDir(), 'backups');
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const file = path.join(dir, `esim-${day}.db`);
  if (fs.existsSync(file)) return '';
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  database().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  fs.chmodSync(file, 0o600);
  const old = fs.readdirSync(dir).filter((f) => /^esim-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(BACKUPS_KEPT);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}
