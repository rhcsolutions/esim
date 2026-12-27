import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import SignInForm from '@/components/SignInForm';
import { currentCustomer } from '@/lib/customers';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getSecret } from '@/lib/settings';

/** Customer sign-in, which is also how an account is made: an emailed code, no password. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in | RHC Solutions', robots: { index: false, follow: false } };

export default async function LoginPage() {
  if (await currentCustomer()) redirect('/account');
  const t = await getTranslator(await getLocale());
  return (
    <section className="rh-phero rh-gridbg">
      <div className="rh-wrap rh-login">
        <h1>{t('Sign in')}</h1>
        <p className="lead">{t('See your eSIMs, the data left on them and your orders. New here? Signing in creates your account.')}</p>
        <SignInForm siteKey={getSecret('TURNSTILE_SITE_KEY')} />
      </div>
    </section>
  );
}
