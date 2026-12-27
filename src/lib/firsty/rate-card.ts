// What Firsty charges us for its bundled plans, per country and size. Firsty has
// no API for it: the owner pastes the rate card from the partner area. It is
// kept in the database only. The repository is public, so cost prices and the
// multiplier never go into the code.
import { database } from '../db';
import { getSecret, setSecrets } from '../settings';
import { parseRateCard, type Cost } from './rate-card-parse';
import { InputError } from './index';

function db() {
  const d = database();
  d.exec('CREATE TABLE IF NOT EXISTS rate_card (country TEXT NOT NULL, megabytes INTEGER NOT NULL, cents INTEGER NOT NULL, PRIMARY KEY (country, megabytes))');
  return d;
}

export function listCosts(): Cost[] {
  return (db().prepare('SELECT * FROM rate_card ORDER BY country, megabytes').all() as any[]).map((r) => ({ country: r.country, megabytes: Number(r.megabytes), cents: Number(r.cents) }));
}

/** The price is the cost times this. 0: not set. */
export function priceMultiplier(): number {
  const n = Number(getSecret('PRICE_MULTIPLIER'));
  return n >= 1 && n <= 100 ? n : 0;
}
export function setMultiplier(v: unknown): void {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) < 1 || Number(t) > 100) throw new InputError('Enter the multiplier as a number from 1 to 100.');
  setSecrets({ PRICE_MULTIPLIER: t });
}

/** Replace the rate card with a pasted one. Nothing is kept from a paste that cannot be read. */
export function saveRateCard(text: string): { countries: number; unknown: string[] } {
  const { costs, unknown } = parseRateCard(text.slice(0, 200_000));
  if (!costs.length) throw new InputError('No prices were found. Paste the “Bundled” table with its first line: Country, 1 GB, 2 GB and so on.');
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  try {
    d.exec('DELETE FROM rate_card');
    const add = d.prepare('INSERT OR REPLACE INTO rate_card (country, megabytes, cents) VALUES (?, ?, ?)');
    for (const c of costs) add.run(c.country, c.megabytes, c.cents);
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
  return { countries: new Set(costs.map((c) => c.country)).size, unknown };
}

export const rateCardSummary = () => ({ countries: new Set(listCosts().map((c) => c.country)).size, multiplier: priceMultiplier() });
