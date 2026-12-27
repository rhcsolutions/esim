// What the store pages, the sitemap and llms.txt share: the destinations on
// sale, their names, addresses and lowest prices.
import type { Place } from '@/components/StoreBrowse';
import { hasFlag, placeNamer, placePath } from './destinations';
import { COUNTRY_CODES, GLOBAL_DESTINATION, POPULAR, REGIONS } from './firsty/countries';
import { money } from './firsty/money';
import { offersIn, payWays, type PublicOffer } from './firsty/payments';

export function storefront(currency: string, locale: string, t: (s: string) => string, pathIn: (p: string) => string = (p) => p) {
  let offers: PublicOffer[] = [];
  let ways: string[] = [];
  try {
    offers = offersIn(currency); // cheapest first
    ways = payWays();
  } catch (e) {
    console.error('[store]', e instanceof Error ? e.message : e);
  }
  const english = new Intl.DisplayNames(['en'], { type: 'region' });
  // Everything is named here: the server and the browser name some countries differently.
  const nameOf = placeNamer(locale, t);
  const lowest = new Map<string, number>();
  for (const o of offers) if (!lowest.has(o.destination)) lowest.set(o.destination, o.amount);
  const places: Place[] = [...lowest].map(([c, amount]) => ({
    code: c,
    href: pathIn(placePath(c)),
    kind: c === GLOBAL_DESTINATION ? 'global' as const : REGIONS[c] ? 'region' as const : 'country' as const,
    name: nameOf(c),
    also: COUNTRY_CODES.includes(c) ? english.of(c) || '' : REGIONS[c] || '',
    from: t('from {price}').replace('{price}', money(amount, currency, locale)),
    popular: POPULAR.includes(c),
    flag: hasFlag(c),
  })).sort((a, b) => a.name.localeCompare(b.name, locale));
  return { offers, ways, places, nameOf };
}
