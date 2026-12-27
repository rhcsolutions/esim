// Currencies: which ones the store shows, converting a price, and reading the
// European Central Bank's daily rates. No imports, so the tests can load it.
// Amounts are whole numbers in the smallest unit (cents); every currency here
// has two decimals, at Stripe and at Revolut.
export const CURRENCIES = ['eur', 'usd', 'gbp', 'chf', 'ils', 'pln', 'czk', 'sek', 'nok', 'dkk', 'ron', 'huf', 'cad', 'aud'];

/** Prices are rounded up to this step after converting, so they look like prices. */
const STEP: Record<string, number> = { czk: 100, sek: 100, nok: 100, dkk: 100, huf: 1000 };

/** Units of each currency for one euro, and the day they are from. */
export interface Rates { day: string; perEuro: Record<string, number> }

const BY_COUNTRY: Record<string, string> = { US: 'usd', PR: 'usd', GB: 'gbp', GG: 'gbp', JE: 'gbp', IM: 'gbp', CH: 'chf', LI: 'chf', IL: 'ils', PL: 'pln', CZ: 'czk', SE: 'sek', NO: 'nok', DK: 'dkk', RO: 'ron', HU: 'huf', CA: 'cad', AU: 'aud' };
for (const c of 'AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC MT NL PT SI SK SM VA ME XK'.split(' ')) BY_COUNTRY[c] = 'eur';

export function currencyOfCountry(country: string): string {
  return BY_COUNTRY[String(country || '').toUpperCase()] || '';
}

/** The ECB's daily file: <Cube time='…'> and one <Cube currency='USD' rate='1.07'/> per currency. */
export function parseEcb(xml: string): Rates | null {
  const day = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!day) return null;
  const perEuro: Record<string, number> = { eur: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const code = m[1].toLowerCase();
    const rate = Number(m[2]);
    if (CURRENCIES.includes(code) && rate > 0 && Number.isFinite(rate)) perEuro[code] = rate;
  }
  // A file that lost its dollars is not a rate list.
  return perEuro.usd > 0.3 && perEuro.usd < 4 ? { day, perEuro } : null;
}

/** Rates older than this are not used to charge anybody. */
export const MAX_AGE_DAYS = 10;
export function ratesFresh(r: Rates | null, now = Date.now()): r is Rates {
  return !!r && now - Date.parse(`${r.day}T00:00:00Z`) < MAX_AGE_DAYS * 86400_000;
}

/** A price in another currency, with the margin (percent) on top, rounded up. Null when there is no rate. */
export function convert(amount: number, from: string, to: string, rates: Rates | null, marginPercent = 0): number | null {
  if (from === to) return amount;
  const a = rates?.perEuro[from];
  const b = rates?.perEuro[to];
  if (!a || !b) return null;
  const step = STEP[to] || 10;
  return Math.ceil(((amount * b) / a) * (1 + marginPercent / 100) / step - 1e-9) * step;
}

/** What one eSIM costs a company that takes this many. */
export function businessPrice(amount: number, quantity: number, from: number, discountPercent: number): number {
  return quantity >= from && discountPercent > 0 ? Math.round(amount * (1 - discountPercent / 100)) : amount;
}
