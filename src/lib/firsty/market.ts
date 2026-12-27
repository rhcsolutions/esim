// What other travel eSIM stores ask for the same plan, and the prices we set
// from it. The rows are collected by hand from the other stores' public pages
// and kept in the database, in euro cents, with the page and the day they were
// seen. The front page shows them (PriceCompare); our own prices that follow
// the market are in market_targets and go before cost times the multiplier.
import { database } from '../db';

function db() {
  const d = database();
  d.exec(`CREATE TABLE IF NOT EXISTS market_prices (provider TEXT NOT NULL, country TEXT NOT NULL, megabytes INTEGER NOT NULL, days INTEGER NOT NULL DEFAULT 0, cents INTEGER NOT NULL, url TEXT NOT NULL DEFAULT '', seen_at TEXT NOT NULL, PRIMARY KEY (provider, country, megabytes));
    CREATE TABLE IF NOT EXISTS market_targets (country TEXT NOT NULL, megabytes INTEGER NOT NULL, cents INTEGER NOT NULL, set_at TEXT NOT NULL, PRIMARY KEY (country, megabytes))`);
  return d;
}

export interface MarketPrice { provider: string; country: string; megabytes: number; days: number; cents: number; url: string; seenAt: string }

export const marketPrices = (): MarketPrice[] =>
  (db().prepare('SELECT * FROM market_prices ORDER BY provider, country, megabytes').all() as any[]).map((r) => ({ provider: r.provider, country: r.country, megabytes: Number(r.megabytes), days: Number(r.days), cents: Number(r.cents), url: r.url, seenAt: r.seen_at }));

/** Our prices that follow the market: "GB|1000" → euro cents. */
export const marketTargets = (): Map<string, number> => new Map((db().prepare('SELECT * FROM market_targets').all() as any[]).map((r) => [`${r.country}|${r.megabytes}`, Number(r.cents)]));

export function marketSummary(): { plans: number; day: string } {
  const r = db().prepare('SELECT count(*) AS n, max(set_at) AS day FROM market_targets').get() as any;
  return { plans: Number(r.n), day: String(r.day || '').slice(0, 10) };
}

/** Back to cost times the multiplier for every plan, from the next pricing on. */
export function dropMarketTargets(): void {
  db().exec('DELETE FROM market_targets');
}
