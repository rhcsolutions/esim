import { BRAND } from '@/lib/brand';
import { publicUrl } from '@/lib/settings';
import { searchOn } from '@/lib/seo';
import { businessOffer, defaultCurrency } from '@/lib/store-settings';
import { storefront } from '@/lib/storefront';

export const dynamic = 'force-dynamic';

/** The store in plain text, for AI assistants (llmstxt.org). */
export function GET() {
  if (!searchOn()) return new Response('Not found', { status: 404 });
  const site = publicUrl();
  const { places } = storefront(defaultCurrency(), 'en', (s) => s);
  const b = businessOffer();
  const text = `# ${BRAND}

> Store for prepaid travel eSIMs: mobile data abroad without roaming charges. ${places.length} destinations. The eSIM arrives by email and is installed with a tap or a QR code.

- An eSIM is a SIM card built into the phone. The phone must support eSIM and must not be locked to a network.
- The plans are for mobile data. The traveller's own SIM stays in the phone for calls, texts and WhatsApp.
- To buy, a customer makes an account with a name, an email address and a country. The store has no advertising trackers. Card details go to the payment provider only.
- Install before leaving, on Wi-Fi. On arrival, switch the eSIM on and allow data roaming for it.
- Prices below are the lowest plan per destination, in ${defaultCurrency().toUpperCase()}. The store shows other currencies too, and the price on the page is the one that counts.

## Pages

- [Store](${site}/): all destinations, gift codes
- [Business](${site}/#business): offers for companies from ${b.from} eSIMs${b.discount ? `, ${b.discount}% less in one order` : ''}
- [Questions](${site}/#questions): phones, own number, public Wi-Fi, privacy
- [Contact](${publicUrl()}/contacts)

## Destinations

${places.map((p) => `- [eSIM ${p.name}](${site}${p.href}): ${p.from}`).join('\n')}
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
