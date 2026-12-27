import type { Metadata } from 'next';
import { ContactForm } from '@/components/StoreForm';
import { currentCustomer } from '@/lib/customers';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getSecret } from '@/lib/settings';

/** The contact form: goes to the owner's Telegram with what we know about the customer (contactOwner). ?esim=<order id> or ?i=<install token> says which eSIM it is about. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Contact | eSIM Heimman', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) || '').slice(0, 80);

export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const me = await currentCustomer();
  const t = await getTranslator(await getLocale());
  return (
    <section className="rh-page">
      <div className="rh-wrap rh-split">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="rh-pic" src="/icons/support.png" alt="" width={72} height={72} />
          <h1>{t('Contact')}</h1>
          <p className="rh-lead">{t('Write to us and we will reply by email.')}</p>
        </div>
        <ContactForm siteKey={getSecret('TURNSTILE_SITE_KEY')} me={me ? { name: me.name, email: me.email } : undefined} about={{ esim: one(sp.esim), link: one(sp.i) }} />
      </div>
    </section>
  );
}
