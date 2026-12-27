// What search engines and AI assistants read: addresses, titles, keywords and
// structured data of the store pages. Nothing is offered to them until the
// owner switches it on in Settings (SEARCH_ENGINES).
import { BRAND } from './brand';
import type { Metadata } from 'next';
import { LOCALES } from './i18n';
import { getSecret, publicUrl } from './settings';

export const searchOn = () => getSecret('SEARCH_ENGINES') === 'on';

export const addressIn = (locale: string, path: string) => `${publicUrl()}${locale === 'en' ? '' : `/${locale}`}${locale !== 'en' && path === '/' ? '' : path}`;

/** Search terms people use, next to the ones translated in i18n. Product words are the same in every language. */
const TERMS = ['eSIM', 'travel eSIM', 'prepaid eSIM', 'eSIM data plan', 'international eSIM', 'roaming', 'mobile data', 'QR code', 'privacy', 'iPhone eSIM', 'Android eSIM'];

export function storeMetadata(o: { path: string; urlLang: string; locale: string; title: string; description: string; keywords: string; place?: string }): Metadata {
  const url = addressIn(o.urlLang || 'en', o.path);
  const words = [...(o.place ? [`eSIM ${o.place}`, `${o.place} eSIM`] : []), ...o.keywords.split(',').map((w) => w.trim()), ...TERMS];
  return {
    title: `${o.title} | ${BRAND}`,
    description: o.description,
    keywords: [...new Set(words)],
    robots: searchOn() ? { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } : { index: false, follow: false },
    alternates: { canonical: url, languages: { ...Object.fromEntries(LOCALES.map((l) => [l, addressIn(l, o.path)])), 'x-default': addressIn('en', o.path) } },
    openGraph: { type: 'website', siteName: BRAND, title: o.title, description: o.description, url, locale: o.locale, images: [{ url: `${publicUrl()}/share.png`, width: 1200, height: 630 }] },
    twitter: { card: 'summary', title: o.title, description: o.description },
  };
}

/** JSON for a <script type="application/ld+json">; "<" is escaped so no text can end the script. */
export const jsonLd = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });

export const ORGANIZATION = () => ({ '@type': 'Organization', '@id': `${publicUrl()}/#org`, name: BRAND, url: publicUrl(), logo: `${publicUrl()}/logo.png` });
