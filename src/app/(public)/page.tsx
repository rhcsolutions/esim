import fs from 'fs';
import path from 'path';
import type { Metadata } from 'next';
import EsimRegister from '@/components/EsimRegister';
import StoreBrowse, { type Place } from '@/components/StoreBrowse';
import { BusinessForm, BuyForm, type Plan } from '@/components/StoreForm';
import { COUNTRY_CODES, GLOBAL_DESTINATION, POPULAR, REGIONS } from '@/lib/firsty/countries';
import { money } from '@/lib/firsty/money';
import { offersIn, payWays, type PublicOffer } from '@/lib/firsty/payments';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getSecret } from '@/lib/settings';
import { businessOffer, getCurrency } from '@/lib/store-settings';

/**
 * The store. `/` lists the destinations with their lowest price, `/?to=FR` the
 * plans for one of them with the form that buys. While no way to pay is
 * switched on, the same form sends a request instead. Below: the business
 * offer, and gift codes and open requests. Its strings are listed in
 * i18n/strings.json.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Travel eSIM store | RHC Solutions',
  description: 'Mobile data for your trip. Choose a destination and your eSIM arrives by email, ready to install.',
  robots: { index: false, follow: false },
};

const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) || '');
const flags = new Set((() => { try { return fs.readdirSync(path.join(process.cwd(), 'public', 'flags')); } catch { return []; } })().map((f) => f.replace('.svg', '')));

/** The regions' UN codes: the platform knows their names in every language. */
const UN_REGION: Record<string, string> = { europe: '150', asia: '142', 'middle-east': '145', africa: '002', 'north-america': '003', 'latin-america': '419', caribbean: '029', oceania: '009' };

/** How much data, as people say it. Firsty counts 1000 MB to a GB. */
const size = (o: PublicOffer) => (o.megabytes >= 1000 ? `${o.megabytes / 1000} GB` : o.megabytes ? `${o.megabytes} MB` : o.name);

export default async function StorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const code = one(sp.code).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const currency = await getCurrency();
  const siteKey = getSecret('TURNSTILE_SITE_KEY');
  let offers: PublicOffer[] = [];
  let ways: string[] = [];
  try {
    offers = offersIn(currency); // cheapest first
    ways = payWays();
  } catch (e) {
    console.error('[store]', e instanceof Error ? e.message : e);
  }

  // Everything is named here: the server and the browser name some countries differently.
  const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
  const english = new Intl.DisplayNames(['en'], { type: 'region' });
  const nameOf = (c: string) => (c === GLOBAL_DESTINATION ? t('Worldwide') : names.of(UN_REGION[c] || c) || c);
  const price = (amount: number) => money(amount, currency, locale);
  const valid = (days: number) => (days ? t('Valid for {days} days').replace('{days}', String(days)) : '');

  const lowest = new Map<string, number>();
  for (const o of offers) if (!lowest.has(o.destination)) lowest.set(o.destination, o.amount);
  const places: Place[] = [...lowest].map(([c, amount]) => ({
    code: c,
    kind: c === GLOBAL_DESTINATION ? 'global' as const : REGIONS[c] ? 'region' as const : 'country' as const,
    name: nameOf(c),
    also: COUNTRY_CODES.includes(c) ? english.of(c) || '' : REGIONS[c] || '',
    from: t('from {price}').replace('{price}', price(amount)),
    popular: POPULAR.includes(c),
    flag: flags.has(c),
  })).sort((a, b) => a.name.localeCompare(b.name, locale));

  const to = one(sp.to);
  const place = places.find((p) => p.code === to);
  if (place) {
    const mine = offers.filter((o) => o.destination === place.code);
    const plans: Plan[] = mine.map((o) => ({ id: o.id, size: size(o), valid: valid(o.days), price: price(o.amount), amount: o.amount }));
    const covered = [...new Set(mine.flatMap((o) => o.coverage))];
    return (
      <section className="rh-phero rh-gridbg">
        <div className="rh-wrap rh-place">
          <p><a href="/">{t('All destinations')}</a></p>
          <h1>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {place.flag && <img src={`/flags/${place.code}.svg`} alt="" width={60} height={40} />}
            {place.name}
          </h1>
          <BuyForm key={place.code} plans={plans} ways={ways} currency={currency} destination={place.kind === 'country' ? place.code : GLOBAL_DESTINATION} siteKey={siteKey} />
          {covered.length > 1 && (
            <details className="rh-covered"><summary>{t('Countries covered')} ({covered.length})</summary><p>{covered.map((c) => names.of(c) || c).sort((a, b) => a.localeCompare(b, locale)).join(', ')}</p></details>
          )}
          <p className="rh-esim-fine">{t('Your phone must support eSIM and must not be locked to a network.')}</p>
        </div>
      </section>
    );
  }

  const business = businessOffer();
  const gift = (
    <section className="rh-band" id="gift">
      <div className="rh-wrap rh-esim">
        <h2>{t('Gift code or request')}</h2>
        <EsimRegister initialCode={code} turnstileSiteKey={siteKey} />
      </div>
    </section>
  );

  return (
    <>
      {/* Someone who arrives with a code came to use it. */}
      {code && gift}
      <section className="rh-phero rh-gridbg">
        <div className="rh-wrap">
          <h1>{t('Mobile data for your trip')}</h1>
          <p className="lead">{t('Choose a destination and your eSIM arrives by email, ready to install.')}</p>
          {places.length > 0 && <StoreBrowse places={places} />}
        </div>
      </section>

      <section className="rh-band rh-business" id="business">
        <div className="rh-wrap">
          <div>
            <h2>{t('{count} eSIMs or more for your company?').replace('{count}', String(business.from))}</h2>
            <p>{t('One order for all your workers, and each of them gets their own eSIM by email.')}</p>
            {business.discount > 0 && <p className="rh-saving">{t('Save {percent}% from {count} eSIMs in one order.').replace('{percent}', String(business.discount)).replace('{count}', String(business.from))}</p>}
          </div>
          <BusinessForm from={business.from} siteKey={siteKey} />
        </div>
      </section>

      {!code && gift}

      <section className="rh-band">
        <div className="rh-wrap rh-esim">
          <h2>{t('How it works')}</h2>
          <ol className="rh-esim-how">
            <li><strong>{t('Choose')}</strong> {t('Pick a destination and how much data you need.')}</li>
            <li><strong>{t('Install')}</strong> {t('Open the email on your phone and tap Install, or scan the QR code.')}</li>
            <li><strong>{t('Travel')}</strong> {t('Switch the eSIM on when you arrive and allow data roaming for it.')}</li>
          </ol>
          <p className="rh-esim-fine">{t('Your phone must support eSIM and must not be locked to a network.')}</p>
        </div>
      </section>
    </>
  );
}
