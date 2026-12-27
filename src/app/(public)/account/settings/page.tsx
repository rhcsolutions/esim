import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import AccountFrame from '@/components/AccountFrame';
import { ConfirmIdentity, DeleteAccount, DetailsForm, EmailForm, PasswordForm, SignOut } from '@/components/AccountForms';
import StorePrefs from '@/components/StorePrefs';
import { currentCustomer, devicesOf, isConfirmedNow } from '@/lib/customers';
import { countryNames } from '@/lib/destinations';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getCurrency, storeCurrencies } from '@/lib/store-settings';

/** Name and country, password, address, language and currency, devices, the customer's data, and leaving. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Account information | eSIM Heimman', robots: { index: false, follow: false } };

export default async function SettingsPage() {
  const me = await currentCustomer();
  if (!me) redirect('/account/login');
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const confirmed = await isConfirmedNow();
  const devices = await devicesOf(me.id);

  return (
    <AccountFrame me={me} active="/account/settings" title={t('Account information')} t={t}>
      <div className="rh-set rh-stack">
        <section className="rh-card"><DetailsForm name={me.name} country={me.country} countries={countryNames(locale)} /></section>
        {confirmed ? (
          <>
            <section className="rh-card"><PasswordForm email={me.email} hasPassword={me.hasPassword} /></section>
            <section className="rh-card"><EmailForm email={me.email} /></section>
          </>
        ) : (
          <section className="rh-card"><h2>{t('Password, email address and deleting')}</h2><ConfirmIdentity email={me.email} hasPassword={me.hasPassword} /></section>
        )}
        <section className="rh-card">
          <h2>{t('Language and currency')}</h2>
          <StorePrefs locale={locale} currency={await getCurrency()} currencies={storeCurrencies()} labels={{ language: t('Language'), currency: t('Currency') }} />
        </section>
        <section className="rh-card">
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
        <section className="rh-card">
          <h2>{t('Your data')}</h2>
          <p>{t('Download a copy of everything we keep about you.')} <a href="/privacy">{t('Privacy Policy')}</a></p>
          <a className="rh-btn rh-btn-ghost" href="/api/account/data" download>{t('Download my data')}</a>
        </section>
        {confirmed && <section className="rh-card"><DeleteAccount /></section>}
      </div>
    </AccountFrame>
  );
}
