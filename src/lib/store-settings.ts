// The store's own settings: currency, exchange rates, and the business offer.
import { cookies, headers } from 'next/headers';
import { getSecret, setSecrets } from './settings';
import { convert, currencyOfCountry, CURRENCIES, parseEcb, ratesFresh, type Rates } from './fx';

export const CURRENCY_COOKIE = 'NEXT_CURRENCY';
const RATES = 'FX_RATES';
const ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export function currentRates(): Rates | null {
  try {
    const r = JSON.parse(getSecret(RATES) || 'null') as Rates | null;
    return ratesFresh(r) ? r : null;
  } catch {
    return null;
  }
}

const g = globalThis as unknown as { __esimRatesAt?: number };

/** Called every minute by the app's clock: reads the ECB's rates every six hours (half an hour after a failure). */
export async function ratesTick(now = Date.now()): Promise<void> {
  if (now < (g.__esimRatesAt || 0)) return;
  g.__esimRatesAt = now + 30 * 60_000;
  const res = await fetch(ECB, { signal: AbortSignal.timeout(15_000) });
  const rates = res.ok ? parseEcb(await res.text()) : null;
  if (!rates) throw new Error(`no exchange rates (HTTP ${res.status})`);
  setSecrets({ [RATES]: JSON.stringify(rates) });
  g.__esimRatesAt = now + 6 * 3600_000;
}

const percent = (key: string, fallback: number, max: number) => {
  const raw = getSecret(key);
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

/** A listed price in the currency a customer pays in. Null when it cannot be converted now. */
export function priceIn(amount: number, from: string, to: string): number | null {
  return convert(amount, from, to, currentRates(), percent('FX_MARGIN', 2, 20));
}

/** The business offer: from how many eSIMs, and how much less. 0 percent: ask for an offer. */
export function businessOffer(): { from: number; discount: number } {
  return { from: Math.max(2, Math.floor(percent('BUSINESS_MIN', 10, 1000))), discount: percent('BUSINESS_DISCOUNT', 0, 90) };
}

export const defaultCurrency = () => (CURRENCIES.includes(getSecret('STORE_CURRENCY')) ? getSecret('STORE_CURRENCY') : 'eur');

/** Currencies the store can show right now: all of them, or only the default when there are no rates. */
export function storeCurrencies(): string[] {
  const r = currentRates();
  return r ? CURRENCIES.filter((c) => r.perEuro[c]) : [defaultCurrency()];
}

/** The visitor's currency: their own choice, else their country's (Cloudflare, then the device's region). */
export async function getCurrency(): Promise<string> {
  const can = storeCurrencies();
  const h = await headers();
  const region = /^[a-z]{2,3}-([A-Z]{2})\b/i.exec(String(h.get('accept-language') || ''))?.[1] || '';
  const wanted = [(await cookies()).get(CURRENCY_COOKIE)?.value || '', currencyOfCountry(h.get('cf-ipcountry') || ''), currencyOfCountry(region), defaultCurrency()];
  return wanted.find((c) => can.includes(c)) || can[0];
}
