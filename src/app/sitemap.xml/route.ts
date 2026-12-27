import { LOCALES } from '@/lib/i18n';
import { addressIn, searchOn } from '@/lib/seo';
import { defaultCurrency } from '@/lib/store-settings';
import { storefront } from '@/lib/storefront';

export const dynamic = 'force-dynamic';

/** Every destination on sale, in every language. */
export function GET() {
  if (!searchOn()) return new Response('Not found', { status: 404 });
  const paths = ['/', ...storefront(defaultCurrency(), 'en', (s) => s).places.map((p) => p.href)];
  const urls = LOCALES.flatMap((l) => paths.map((p) => `<url><loc>${addressIn(l, p)}</loc></url>`));
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
