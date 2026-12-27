import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import AccountFrame from '@/components/AccountFrame';
import { DeleteAccount, NameForm, SignOut } from '@/components/AccountForms';
import StorePrefs from '@/components/StorePrefs';
import { currentCustomer, devicesOf } from '@/lib/customers';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getCurrency, storeCurrencies } from '@/lib/store-settings';

/** Name, language and currency, signed-in devices, and leaving. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Account information | RHC Solutions', robots: { index: false, follow: false } };

export default async function SettingsPage() {
  const me = await currentCustomer();
  if (!me) redirect('/account/login');
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const devices = await devicesOf(me.id);

  return (
    <AccountFrame me={me} active="/account/settings" title={t('Account information')} t={t}>
      <div className="rh-set">
        <section><NameForm name={me.name} email={me.email} /></section>
        <section>
          <h2>{t('Language and currency')}</h2>
          <StorePrefs locale={locale} currency={await getCurrency()} currencies={storeCurrencies()} labels={{ language: t('Language'), currency: t('Currency') }} />
        </section>
        <section>
          <h2>{t('Signed-in devices')}</h2>
          <ul className="rh-devices">
            {devices.map((d, i) => (
              <li key={i}>
                <bdi>{d.name || t('Unknown device')}</bdi>
                <span>{d.current ? t('This device') : t('Last used {date}').replace('{date}', new Date(d.seenAt).toLocaleDateString(locale, { dateStyle: 'medium' }))}</span>
              </li>
            ))}
          </ul>
          <SignOut others={devices.length > 1} />
        </section>
        <section><DeleteAccount /></section>
      </div>
    </AccountFrame>
  );
}
