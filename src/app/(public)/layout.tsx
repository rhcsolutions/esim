import { FaUserCircle } from 'react-icons/fa';
import LocaleProvider from '@/components/LocaleProvider';
import PayLogos from '@/components/PayLogos';
import { QUESTIONS } from '@/components/StoreQuestions';
import StorePrefs from '@/components/StorePrefs';
import { currentCustomer } from '@/lib/customers';
import { payLogosFor } from '@/lib/firsty/payments';
import { getLocale, getPathIn, messagesFor } from '@/lib/i18n';
import { getCurrency, storeCurrencies } from '@/lib/store-settings';

// The frame of the customer pages: RHC Solutions look, with the way back to
// the main site. No analytics or marketing scripts run here, so there is no
// cookie banner: the only third party is the form's bot check.
const MAIN = 'https://rhcsolutions.com';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = messagesFor(locale);
  const pathIn = await getPathIn();
  const me = await currentCustomer();
  const t = (s: string) => messages[s] ?? s;
  // The long answers are drawn by the server only: no need to send them twice.
  const long = new Set(QUESTIONS.flat());
  const forBrowser = Object.fromEntries(Object.entries(messages).filter(([k]) => !long.has(k)));
  return (
    <LocaleProvider locale={locale} messages={forBrowser}>
      <div className="rh-site">
        <a className="rh-skip" href="#main">{t('Skip to content')}</a>
        <header className="rh-top">
          <div className="rh-wrap">
            <a className="rh-brand" href={pathIn('/')}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="" width={30} height={30} />
              <span>RHC Solutions</span>
              <small>eSIM</small>
            </a>
            <nav className="rh-top-nav" aria-label="eSIM">
              <a className="rh-top-link" href={pathIn('/#business')}>{t('For business')}</a>
              <a className="rh-top-link" href={pathIn('/#gift')}>{t('Gift code')}</a>
            </nav>
            <a className="rh-top-link rh-top-me" href={me ? '/account' : '/account/login'}>
              <FaUserCircle aria-hidden="true" />
              <span>{me ? t('My eSIMs') : t('Sign in')}</span>
            </a>
            <StorePrefs locale={locale} currency={await getCurrency()} currencies={storeCurrencies()} labels={{ language: t('Language'), currency: t('Currency') }} />
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="rh-foot">
          <div className="rh-wrap">
            <PayLogos mono methods={payLogosFor(storeCurrencies())} label={t('Ways to pay')} />
            <span>© {new Date().getFullYear()} RHC Solutions</span>
            <nav aria-label="RHC Solutions">
              <a href="/admin/login">{t('Company sign-in')}</a>
              <a className="rh-ltr" href={MAIN}>rhcsolutions.com</a>
              <a href={`${MAIN}/contact`}>{t('Contact')}</a>
              <a href={`${MAIN}/privacy`}>{t('Privacy Policy')}</a>
              <a href={`${MAIN}/terms`}>{t('Terms of Service')}</a>
            </nav>
          </div>
        </footer>
      </div>
    </LocaleProvider>
  );
}
