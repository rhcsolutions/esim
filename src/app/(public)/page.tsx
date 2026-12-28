import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { BRAND } from '@/lib/brand';
import HeroCarousel, { type Slide } from '@/components/HeroCarousel';
import GoogleTag from '@/components/GoogleTag';
import EsimRegister from '@/components/EsimRegister';
import PriceCompare, { type CompareRow } from '@/components/PriceCompare';
import PayLogos from '@/components/PayLogos';
import StoreBrowse, { type Place } from '@/components/StoreBrowse';
import { BusinessForm } from '@/components/StoreForm';
import StoreQuestions from '@/components/StoreQuestions';
import { payLogosFor, type PublicOffer } from '@/lib/firsty/payments';
import { marketPrices } from '@/lib/firsty/market';
import { money } from '@/lib/firsty/money';
import { dataSize } from '@/lib/destinations';
import { currentCustomer } from '@/lib/customers';
import { getLocale, getPathIn, getTranslator, getUrlLang } from '@/lib/i18n';
import { jsonLd, ORGANIZATION, storeMetadata } from '@/lib/seo';
import { heroNow } from '@/lib/hero';
import { pictureUrl } from '@/lib/place-pictures';
import { getSecret, publicUrl } from '@/lib/settings';
import { businessOffer, getCurrency, priceIn, storeCurrencies } from '@/lib/store-settings';
import { storefront } from '@/lib/storefront';

/**
 * The store's front page: the destinations with their lowest price, the
 * business offer, gift codes and open requests, and questions people ask. The
 * plans of one destination are on /esim/<name>. Its strings are listed in
 * i18n/strings.json.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getTranslator(locale);
  return storeMetadata({ path: '/', urlLang: await getUrlLang(), locale, title: t('Travel eSIM: mobile data abroad without roaming charges'), description: t('Prepaid eSIM data plans for your trip. Delivered by email, installed with a tap or a QR code. Keep your own number.'), keywords: t('travel eSIM, eSIM for travel, buy eSIM online, prepaid data plan, mobile internet abroad, no roaming charges, holiday, business trip, private internet, instead of public Wi-Fi') });
}

const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) || '');

/** Our prices beside other stores', for the destinations people travel to most. Null while there is too little to compare. */
function comparison(offers: PublicOffer[], places: Place[], currency: string, locale: string) {
  const rows = marketPrices();
  if (!rows.length) return null;
  const at = new Map(rows.map((r) => [`${r.provider}|${r.country}|${r.megabytes}`, r.cents]));
  const providers = [...new Set(rows.map((r) => r.provider))];
  const sizes = COMPARED_MB.flatMap((mb) => {
    const list: CompareRow[] = places.flatMap((p) => {
      const ours = offers.find((o) => o.destination === p.code && o.megabytes === mb);
      const theirs = providers.map((x) => at.get(`${x}|${p.code}|${mb}`));
      if (!ours || theirs.filter(Boolean).length < 3) return [];
      const show = (cents?: number) => { const c = cents ? priceIn(cents, 'eur', currency) : null; return c ? money(c, currency, locale) : ''; };
      return [{ code: p.code, name: p.name, href: p.href, flag: p.flag, ours: money(ours.amount, currency, locale), theirs: theirs.map(show) }];
    });
    return list.length ? [{ size: dataSize(mb), rows: list }] : [];
  });
  return sizes.length ? { sizes, providers, day: rows.map((r) => r.seenAt).sort()[0] } : null;
}
const COMPARED_MB = [1000, 3000, 5000, 10_000, 20_000];

export default async function StorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const code = one(sp.code).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const siteKey = getSecret('TURNSTILE_SITE_KEY');
  const currency = await getCurrency();
  const { places, ways, offers } = storefront(currency, locale, t, await getPathIn());
  const old = places.find((p) => p.code === one(sp.to)); // links from before each destination had its own address
  if (old) permanentRedirect(old.href);
  const logos = payLogosFor(storeCurrencies(), ways);

  const compare = comparison(offers, places, currency, locale);
  const business = businessOffer();
  const slides: Slide[] = heroNow().map((h) => {
    const p = places.find((x) => x.code === h.place);
    return { src: pictureUrl(h.id), href: p?.href || '', name: p?.name || '', from: p?.from || '', square: !h.place };
  });
  const heading = (
    <>
      <h1>{t('Mobile data for your trip')}</h1>
      <p className="rh-lead">{t('Choose a destination and your eSIM arrives by email, ready to install.')}</p>
    </>
  );
  const gift = (
    <section className="rh-band" id="gift">
      <div className="rh-wrap rh-split">
        <h2>{t('Gift code or request')}</h2>
        <EsimRegister initialCode={code} turnstileSiteKey={siteKey} />
      </div>
    </section>
  );

  return (
    <>
      <GoogleTag secret={'code' in sp} />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@graph': [ORGANIZATION(), { '@type': 'WebSite', name: BRAND, url: publicUrl(), inLanguage: locale, publisher: { '@id': `${publicUrl()}/#org` } }] })} />
      {/* Someone who arrives with a code came to use it. */}
      {code && gift}
      {slides.length > 0 && <HeroCarousel slides={slides}>{heading}</HeroCarousel>}
      <section className="rh-page">
        <div className="rh-wrap">
          {!slides.length && heading}
          {!(await currentCustomer()) && <div className="rh-card rh-join"><p>{t('First your account, then the destination and plan. After paying you get the QR code on screen and by email.')}</p><a className="rh-btn rh-btn-pri" href="/account/register?next=%2F">{t('Create my account')}</a></div>}
          {places.length > 0 && <StoreBrowse places={places} />}
        </div>
      </section>

      <section className="rh-band" id="business">
        <div className="rh-wrap rh-split">
          <div>
            <h2>{t('{count} eSIMs or more for your company?').replace('{count}', String(business.from))}</h2>
            <p>{t('One order for all your workers, and each of them gets their own eSIM by email.')}</p>
            {business.discount > 0 && <p className="rh-saving">{t('Save {percent}% from {count} eSIMs in one order.').replace('{percent}', String(business.discount)).replace('{count}', String(business.from))}</p>}
          </div>
          <BusinessForm from={business.from} siteKey={siteKey} />
        </div>
      </section>

      {compare && (
        <section className="rh-band" id="prices">
          <div className="rh-wrap">
            <h2>{t('Our prices next to other travel eSIMs')}</h2>
            <PriceCompare sizes={compare.sizes} providers={compare.providers} note={t('Prices of plans for one country with the same amount of data, seen on {date} on the other stores’ websites or on price comparison pages, converted to {currency}. They may have changed since then, and the number of days a plan is valid can differ. A dash means we have no price.').replace('{date}', new Date(compare.day).toLocaleDateString(locale, { dateStyle: 'medium' })).replace('{currency}', currency.toUpperCase())} />
          </div>
        </section>
      )}

      {!code && gift}

      <section className="rh-band">
        <div className="rh-wrap">
          <h2>{t('How it works')}</h2>
          <ol className="rh-how">
            <li className="rh-card"><img src="/icons/destinations.png" alt="" width={72} height={72} /><strong>{t('Choose')}</strong> {t('Pick a destination and how much data you need.')}</li>
            <li className="rh-card"><img src="/icons/qr-install.png" alt="" width={72} height={72} /><strong>{t('Install')}</strong> {t('Open the email on your phone and tap Install, or scan the QR code.')}</li>
            <li className="rh-card"><img src="/icons/roaming.png" alt="" width={72} height={72} /><strong>{t('Travel')}</strong> {t('Switch the eSIM on when you arrive and allow data roaming for it.')}</li>
          </ol>
          <p className="rh-fine">{t('Your phone must support eSIM and must not be locked to a network.')}</p>
        </div>
      </section>

      {logos.length > 0 && (
        <section className="rh-band">
          <div className="rh-wrap">
            <h2>{t('Ways to pay')}</h2>
            <PayLogos methods={logos} label={t('Ways to pay')} />
            <p className="rh-fine rh-gap">{t('Which ones you can use depends on your country and currency.')}</p>
          </div>
        </section>
      )}

      <StoreQuestions t={t} />
    </>
  );
}
