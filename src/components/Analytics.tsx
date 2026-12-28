'use client';

import { useEffect, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { countable, countedAddress } from '@/lib/track';

const COOKIE = 'esim_consent';
const ASK = 'esim-cookie-settings';
const choice = () => /(?:^|; )esim_consent=(yes|no)/.exec(document.cookie)?.[1] || '';

let loaded = false;
/** After a yes. On the store pages Google's tag is there already (GoogleTag.tsx) and only hears the answer. */
function load(ids: { analytics: string; tagManager: string }) {
  if (loaded) return;
  loaded = true;
  const there = !!window.gtag;
  window.dataLayer = window.dataLayer || [];
  // Google's own function: it wants the arguments object, not an array.
  window.gtag ??= function gtag() { window.dataLayer!.push(arguments); }; // eslint-disable-line prefer-rest-params
  const add = (src: string) => { const s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); };
  // The visitor agreed to counting, not to advertising.
  window.gtag('consent', there ? 'update' : 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  if (ids.analytics && !there) {
    // With `set`: Google does not heed a page_location given with `config`.
    window.gtag('set', { page_location: countedAddress(location.origin, location.pathname, location.search) });
    window.gtag('js', new Date());
    window.gtag('config', ids.analytics, { allow_google_signals: false, allow_ad_personalization_signals: false });
    add(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ids.analytics)}`);
  }
  if (ids.tagManager) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    add(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(ids.tagManager)}`);
  }
}

/** Asks once whether visits may be counted with cookies. */
export default function Analytics({ ids }: { ids: { analytics: string; tagManager: string } }) {
  const { t } = useLocale();
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const here = countable(location.pathname, location.search);
    if (here && choice() === 'yes') load(ids);
    if (here && !choice()) setAsking(true);
    const open = () => setAsking(true);
    window.addEventListener(ASK, open);
    return () => window.removeEventListener(ASK, open);
  }, [ids]);

  const answer = (yes: boolean) => {
    const before = choice();
    document.cookie = `${COOKIE}=${yes ? 'yes' : 'no'}; Path=/; Max-Age=15552000; SameSite=Lax; Secure`;
    setAsking(false);
    if (yes && countable(location.pathname, location.search)) load(ids);
    if (!yes && (before === 'yes' || window.gtag)) {
      // Refused or taken back: remove what Google set, and load the page without it.
      const hosts = ['', ...location.hostname.split('.').map((_, i, a) => `; Domain=.${a.slice(i).join('.')}`)];
      for (const c of document.cookie.split('; ').map((x) => x.split('=')[0]).filter((n) => n.startsWith('_ga'))) for (const h of hosts) document.cookie = `${c}=; Path=/; Max-Age=0${h}`;
      location.reload();
    }
  };
  if (!asking) return null;
  return (
    <section className="rh-consent" aria-label={t('Cookie settings')}>
      <p>{t('We would like to count visits with Google Analytics, to see which pages help. It sets cookies only if you agree.')} <a href="/privacy">{t('Privacy Policy')}</a></p>
      <div>
        <button type="button" className="rh-btn rh-btn-ghost" onClick={() => answer(false)}>{t('No, thanks')}</button>
        <button type="button" className="rh-btn rh-btn-ghost" onClick={() => answer(true)}>{t('Agree')}</button>
      </div>
    </section>
  );
}

export function CookieSettings() {
  const { t } = useLocale();
  return <button type="button" onClick={() => window.dispatchEvent(new Event(ASK))}>{t('Cookie settings')}</button>;
}
