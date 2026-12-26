import type { Metadata } from 'next';
import { getLocale, getTranslator } from '@/lib/i18n';
import EsimRegister, { type EsimPlace } from '@/components/EsimRegister';
import { getSecret } from '@/lib/settings';
import { GLOBAL_DESTINATION } from '@/lib/firsty/countries';
import { publicOffers } from '@/lib/firsty/payments';

/**
 * Public eSIM page: a visitor uses a gift code and gets a travel eSIM by email,
 * asks for one and waits for approval, or (when card payment is set up and the
 * price list has plans) buys one by card. Not indexed for now:
 * people arrive with a link or a code. Its strings are listed in
 * i18n/strings.json.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Get your travel eSIM | RHC Solutions',
  description: 'Use your gift code or request a travel eSIM. It arrives by email, ready to install on your phone.',
  robots: { index: false, follow: false },
};

export default async function EsimPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.code) ? sp.code[0] : sp.code;
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const offers = publicOffers();

  // The destinations on sale, named here: the server and the browser name some countries differently.
  let regionName = (c: string) => c;
  try {
    const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
    regionName = (c) => names.of(c) || c;
  } catch { /* codes only */ }
  const places: EsimPlace[] = [...new Set(offers.map((o) => o.destination))]
    .map((c) => ({ code: c, name: c === GLOBAL_DESTINATION ? t('Several countries or worldwide') : regionName(c) }))
    .sort((a, b) => Number(a.code === GLOBAL_DESTINATION) - Number(b.code === GLOBAL_DESTINATION) || a.name.localeCompare(b.name, locale));

  return (
    <section className="rh-phero rh-gridbg">
      <div className="rh-wrap rh-esim rh-esim-page" style={{ position: 'relative', zIndex: 2 }}>
        <h1>{t('Get your travel eSIM')}</h1>
        <p className="lead">{t('Mobile data abroad without swapping SIM cards. Enter your details and your eSIM arrives by email, ready to install.')}</p>
        <EsimRegister initialCode={code} offers={offers} places={places} turnstileSiteKey={getSecret('TURNSTILE_SITE_KEY')} />
        <ol className="rh-esim-how">
          <li><strong>{t('Register')}</strong> {t('Enter your name, email and gift code, or send a request.')}</li>
          <li><strong>{t('Install')}</strong> {t('Open the email on your phone and tap Install, or scan the QR code.')}</li>
          <li><strong>{t('Travel')}</strong> {t('Switch the eSIM on when you arrive and allow data roaming for it.')}</li>
        </ol>
        <p className="rh-esim-fine">{t('Your phone must support eSIM and must not be locked to a network.')}</p>
      </div>
    </section>
  );
}
