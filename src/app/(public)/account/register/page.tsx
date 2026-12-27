import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import BuySteps from '@/components/BuySteps';
import TermsForm from '@/components/TermsForm';
import RegisterForm from '@/components/RegisterForm';
import { safeNext } from '@/lib/checkout-url';
import { canBuy, currentCustomer, TERMS_VERSION, termsDue } from '@/lib/customers';
import { countryNames } from '@/lib/destinations';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getSecret } from '@/lib/settings';

/** The first step of buying: name, email and country, then the emailed code. Afterwards to the store, or back to the plan. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Create an account | eSIM Heimman', robots: { index: false, follow: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeNext((await searchParams).next, '/');
  const me = await currentCustomer();
  if (me && canBuy(me)) redirect(next);
  const due = !!me && termsDue(me);
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const countries = countryNames(locale);
  const here = me?.country || (await headers()).get('cf-ipcountry') || '';
  return (
    <section className="rh-page">
      <div className="rh-wrap">
        <BuySteps now={1} t={t} />
        <div className="rh-split rh-gap">
          <div>
          <h1>{due ? t('We have new terms of service') : me ? t('Finish my registration') : t('Create an account')}</h1>
          {!me && <p className="rh-lead">{t('Already registered?')} <a href={`/account/login?next=${encodeURIComponent(next)}`}>{t('Sign in')}</a></p>}
          {due && <p className="rh-lead">{t('Please read and accept the new terms before your next purchase. The eSIMs you already have keep working.')}</p>}
          </div>
          {due ? <div className="rh-card"><TermsForm version={TERMS_VERSION} next={next} /></div> : <RegisterForm siteKey={getSecret('TURNSTILE_SITE_KEY')} countries={countries} country={countries.some((c) => c.code === here) ? here : ''} next={next} me={me ? { name: me.name, email: me.email } : undefined} />}
        </div>
      </div>
    </section>
  );
}
