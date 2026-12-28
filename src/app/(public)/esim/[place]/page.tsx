import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { MdArrowBack } from 'react-icons/md';
import { BRAND } from '@/lib/brand';
import BuySteps from '@/components/BuySteps';
import GoogleTag from '@/components/GoogleTag';
import { BuyForm, type Plan } from '@/components/StoreForm';
import StoreQuestions from '@/components/StoreQuestions';
import { canBuy, currentCustomer, termsDue } from '@/lib/customers';
import { dataSize, placeNamer, placeOfSlug, placePath } from '@/lib/destinations';
import { GLOBAL_DESTINATION } from '@/lib/firsty/countries';
import { money } from '@/lib/firsty/money';
import { payLogosFor } from '@/lib/firsty/payments';
import { getLocale, getPathIn, getTranslator, getUrlLang } from '@/lib/i18n';
import { addressIn, jsonLd, storeMetadata } from '@/lib/seo';
import { shownPicture } from '@/lib/place-pictures';
import { getSecret, publicUrl } from '@/lib/settings';
import { getCurrency } from '@/lib/store-settings';
import { storefront } from '@/lib/storefront';

/**
 * One destination: its plans, with the form that buys. While no way to pay is
 * switched on, the same form sends a request instead.
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ place: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The two lines search engines show, also used on the page itself. */
const words = (t: (s: string) => string, place: string) => ({
  title: t('eSIM {place}: prepaid mobile data').replace('{place}', place),
  description: t('Mobile internet without roaming charges. Your eSIM arrives by email and is installed with a tap or a QR code. Keep your own number.'),
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = placeOfSlug((await params).place);
  if (!code) return {};
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const place = placeNamer(locale, t)(code);
  const { title, description } = words(t, place);
  return storeMetadata({ path: placePath(code), urlLang: await getUrlLang(), locale, title, description: `${title}. ${description}`, keywords: t('travel eSIM, eSIM for travel, buy eSIM online, prepaid data plan, mobile internet abroad, no roaming charges, holiday, business trip, private internet, instead of public Wi-Fi'), place });
}

export default async function PlacePage({ params, searchParams }: Props) {
  const code = placeOfSlug((await params).place);
  if (!code) notFound();
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const pathIn = await getPathIn();
  const currency = await getCurrency();
  const { offers, ways, places, nameOf } = storefront(currency, locale, t);
  const place = places.find((p) => p.code === code);
  if (!place) redirect(pathIn('/')); // not on sale now
  const me = await currentCustomer();
  const ready = !!me && canBuy(me);

  const mine = offers.filter((o) => o.destination === code);
  const plans: Plan[] = mine.map((o) => ({ id: o.id, size: dataSize(o.megabytes) || o.name, valid: o.days ? t('Valid for {days} days').replace('{days}', String(o.days)) : '', price: money(o.amount, currency, locale), amount: o.amount }));
  const covered = [...new Set(mine.flatMap((o) => o.coverage))];
  const amounts = mine.map((o) => o.amount / 100);
  const url = addressIn((await getUrlLang()) || 'en', placePath(code));
  const { title, description } = words(t, place.name);
  const picture = shownPicture(code);

  return (
    <>
      <GoogleTag secret={'code' in (await searchParams)} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'Product', name: `eSIM ${place.name}`, description, url, image: `${publicUrl()}/logo.png`, brand: { '@type': 'Brand', name: BRAND }, offers: { '@type': 'AggregateOffer', priceCurrency: currency.toUpperCase(), lowPrice: Math.min(...amounts), highPrice: Math.max(...amounts), offerCount: mine.length, availability: 'https://schema.org/InStock', url } },
            { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: t('All destinations'), item: addressIn((await getUrlLang()) || 'en', '/') }, { '@type': 'ListItem', position: 2, name: place.name, item: url }] },
          ],
        })}
      />
      <section className="rh-page">
        <div className="rh-wrap">
          <a className="rh-back" href={pathIn('/')}><MdArrowBack aria-hidden="true" />{t('All destinations')}</a>
          <div className="rh-place-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {place.flag && <img src={`/flags/${place.code}.svg`} alt="" width={48} height={32} />}
            <h1>{title}</h1>
          </div>
          <p className="rh-lead">{description}</p>
          {picture && (
            <figure className="rh-place-pic">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={picture} alt={place.name} width={1376} height={768} />
              <figcaption>{t('Picture made with AI')}</figcaption>
            </figure>
          )}
          <BuySteps now={ready ? 3 : 1} t={t} />
          <BuyForm key={place.code} plans={plans} plan={String((await searchParams).plan || '')} ways={ways} currency={currency} destination={place.kind === 'country' ? place.code : GLOBAL_DESTINATION} siteKey={getSecret('TURNSTILE_SITE_KEY')} me={ready ? { name: me.name, email: me.email } : undefined} signedIn={!!me} newTerms={!!me && termsDue(me)} here={pathIn(placePath(code))} logos={payLogosFor([currency], ways)} payLabel={t('Ways to pay')}>
            <p>{t('Your phone must support eSIM and must not be locked to a network.')}</p>
            {covered.length > 1 && (
              <details><summary>{t('Countries covered')} ({covered.length})</summary><p>{covered.map(nameOf).sort((a, b) => a.localeCompare(b, locale)).join(', ')}</p></details>
            )}
          </BuyForm>
        </div>
      </section>
      <StoreQuestions t={t} />
    </>
  );
}
