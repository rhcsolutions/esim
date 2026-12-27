import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import EsimRegister from '@/components/EsimRegister';
import PayLogos from '@/components/PayLogos';
import StoreBrowse from '@/components/StoreBrowse';
import { BusinessForm } from '@/components/StoreForm';
import StoreQuestions from '@/components/StoreQuestions';
import { payLogosFor } from '@/lib/firsty/payments';
import { currentCustomer } from '@/lib/customers';
import { getLocale, getPathIn, getTranslator, getUrlLang } from '@/lib/i18n';
import { jsonLd, ORGANIZATION, storeMetadata } from '@/lib/seo';
import { getSecret, publicUrl } from '@/lib/settings';
import { businessOffer, getCurrency, storeCurrencies } from '@/lib/store-settings';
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

export default async function StorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const code = one(sp.code).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const siteKey = getSecret('TURNSTILE_SITE_KEY');
  const { places, ways } = storefront(await getCurrency(), locale, t, await getPathIn());
  const old = places.find((p) => p.code === one(sp.to)); // links from before each destination had its own address
  if (old) permanentRedirect(old.href);
  const logos = payLogosFor(storeCurrencies(), ways);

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
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@graph': [ORGANIZATION(), { '@type': 'WebSite', name: 'RHC Solutions eSIM', url: publicUrl(), inLanguage: locale, publisher: { '@id': `${publicUrl()}/#org` } }] })} />
      {/* Someone who arrives with a code came to use it. */}
      {code && gift}
      <section className="rh-phero rh-gridbg">
        <div className="rh-wrap">
          <h1>{t('Mobile data for your trip')}</h1>
          <p className="lead">{t('Choose a destination and your eSIM arrives by email, ready to install.')}</p>
          {!(await currentCustomer()) && <p className="rh-join"><a className="rh-btn rh-btn-pri" href="/account/register?next=%2F">{t('Create my account')}</a> <span>{t('First your account, then the destination and plan. After paying you get the QR code on screen and by email.')}</span></p>}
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

      {logos.length > 0 && (
        <section className="rh-band">
          <div className="rh-wrap">
            <h2>{t('Ways to pay')}</h2>
            <PayLogos methods={logos} label={t('Ways to pay')} />
            <p className="rh-esim-fine">{t('Which ones you can use depends on your country and currency.')}</p>
          </div>
        </section>
      )}

      <StoreQuestions t={t} />
    </>
  );
}
