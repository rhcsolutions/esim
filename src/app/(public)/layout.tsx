import { MdAccountCircle } from 'react-icons/md';
import { BRAND } from '@/lib/brand';
import Analytics, { CookieSettings } from '@/components/Analytics';
import LocaleProvider from '@/components/LocaleProvider';
import PayLogos from '@/components/PayLogos';
import { QUESTIONS } from '@/components/StoreQuestions';
import StorePrefs from '@/components/StorePrefs';
import { currentCustomer } from '@/lib/customers';
import { googleIds } from '@/lib/google';
import { payLogosFor } from '@/lib/firsty/payments';
import { getLocale, getPathIn, messagesFor } from '@/lib/i18n';
import { getCurrency, storeCurrencies } from '@/lib/store-settings';

// The frame of the customer pages. Google Analytics and Tag Manager are
// there only when the owner set them up, and set cookies only after a yes; no other third party but the
// form's bot check.

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = messagesFor(locale);
  const pathIn = await getPathIn();
  const me = await currentCustomer();
  const google = googleIds();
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
              <img src="/logo-mark.png" alt="" width={32} height={32} />
              <span>eSIM <b>Heimman</b></span>
            </a>
            <nav className="rh-top-nav" aria-label="eSIM">
              <a className="rh-top-link" href={pathIn('/#business')}>{t('For business')}</a>
              <a className="rh-top-link" href={pathIn('/#gift')}>{t('Gift code')}</a>
            </nav>
            <a className="rh-top-link rh-top-me" href={me ? '/account' : '/account/login'}>
              <MdAccountCircle aria-hidden="true" />
              <span>{me ? t('My eSIMs') : t('Sign in')}</span>
            </a>
            <StorePrefs locale={locale} currency={await getCurrency()} currencies={storeCurrencies()} labels={{ language: t('Language'), currency: t('Currency') }} />
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="rh-foot">
          <div className="rh-wrap">
            <PayLogos mono methods={payLogosFor(storeCurrencies())} label={t('Ways to pay')} />
            <span>© {new Date().getFullYear()} {BRAND}</span>
            <nav aria-label={BRAND}>
              <a href="/admin/login">{t('Company sign-in')}</a>
              <a href="/contacts">{t('Contact')}</a>
              <a href="/privacy">{t('Privacy Policy')}</a>
              <a href="/terms">{t('Terms of Service')}</a>
              {/* The Portuguese complaints book: the law wants it easy to find, under its own name. */}
              <a href="https://www.livroreclamacoes.pt/" target="_blank" rel="noreferrer" lang="pt">Livro de Reclamações</a>
              {google && <CookieSettings />}
            </nav>
          </div>
        </footer>
        {google && <Analytics ids={google} />}
      </div>
    </LocaleProvider>
  );
}
