// Every setting and secret of the app, in the settings table of data/esim.db.
// There are no .env files. Values are edited on /admin/settings.
import { database } from './db';

export function getSecret(key: string): string {
  const row = database().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined;
  return typeof row?.value === 'string' ? row.value : '';
}

export function setSecrets(values: Record<string, string>): void {
  const stmt = database().prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at');
  const now = new Date().toISOString();
  for (const [key, value] of Object.entries(values)) {
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(key)) throw new Error(`Not a setting name: ${key}`);
    stmt.run(key, String(value ?? ''), now);
  }
}

export function deleteSecret(key: string): void {
  database().prepare('DELETE FROM settings WHERE key = ?').run(key);
}

/** Who runs the store, for the terms, the privacy page and the footer of emails. Filled in by the owner in Settings. */
export const legal = () => ({ name: getSecret('LEGAL_NAME') || 'RHC Solutions', address: getSecret('LEGAL_ADDRESS'), nif: getSecret('LEGAL_NIF'), registration: getSecret('LEGAL_REGISTRATION').replace(/\.+$/, ''), email: getSecret('PRIVACY_EMAIL'), recordYears: Number(getSecret('RECORD_YEARS')) || 7 });

/** The address customers, Firsty and Stripe reach this app at, without a trailing slash. */
export function publicUrl(): string {
  return (getSecret('PUBLIC_URL') || 'https://esim.heimman.com').replace(/\/+$/, '');
}
