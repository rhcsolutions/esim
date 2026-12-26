import LocaleProvider from '@/components/LocaleProvider';
import { getLocale, messagesFor } from '@/lib/i18n';

// The frame of the customer pages: RHC Solutions look, with the way back to
// the main site. No analytics or marketing scripts run here, so there is no
// cookie banner: the only third party is the form's bot check.
const MAIN = 'https://rhcsolutions.com';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = messagesFor(locale);
  const t = (s: string) => messages[s] ?? s;
  return (
    <LocaleProvider locale={locale} messages={messages}>
      <div className="rh-site">
        <a className="rh-skip" href="#main">{t('Skip to content')}</a>
        <header className="rh-top">
          <div className="rh-wrap">
            <a className="rh-brand" href="/">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="" width={30} height={30} />
              <span>RHC Solutions</span>
              <small>eSIM</small>
            </a>
            <a className="rh-top-link rh-ltr" href={MAIN}>rhcsolutions.com</a>
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="rh-foot">
          <div className="rh-wrap">
            <span>© {new Date().getFullYear()} RHC Solutions</span>
            <nav aria-label="RHC Solutions">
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
