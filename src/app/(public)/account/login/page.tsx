import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import SignInForm from '@/components/SignInForm';
import { currentCustomer } from '@/lib/customers';
import { getLocale, getTranslator } from '@/lib/i18n';
import { safeNext } from '@/lib/checkout-url';
import { getSecret } from '@/lib/settings';

/** Customer sign-in: an emailed code, or the password for those who set one. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in | eSIM Heimman', robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeNext((await searchParams).next);
  if (await currentCustomer()) redirect(next);
  const t = await getTranslator(await getLocale());
  return (
    <section className="rh-page">
      <div className="rh-wrap rh-split">
        <div>
        <h1>{t('Sign in')}</h1>
        <p className="rh-lead">{t('See your eSIMs, the data left on them and your orders.')} <a href={`/account/register?next=${encodeURIComponent(next === '/account' ? '/' : next)}`}>{t('New here? Create an account.')}</a></p>
        </div>
        <SignInForm siteKey={getSecret('TURNSTILE_SITE_KEY')} next={next} />
      </div>
    </section>
  );
}
