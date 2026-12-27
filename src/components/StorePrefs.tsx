'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { MdLanguage, MdPayments } from 'react-icons/md';
import { LANGUAGES, remember } from '@/lib/languages';

/** Language and currency, in the header of every customer page. The device decides until the visitor does. */
export default function StorePrefs({ locale, currency, currencies, labels }: { locale: string; currency: string; currencies: string[]; labels: { language: string; currency: string } }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const choose = (cookie: 'NEXT_LOCALE' | 'NEXT_CURRENCY', value: string) => {
    remember(cookie, value);
    // An address with a language in it (/de/…) would keep that language.
    const inAddress = /^\/([a-z]{2})(?=\/|$)/.exec(window.location.pathname)?.[1] || '';
    if (cookie === 'NEXT_LOCALE' && LANGUAGES[inAddress]) return window.location.assign(window.location.pathname.slice(3) || '/');
    start(() => router.refresh());
  };
  return (
    <div className="rh-prefs" aria-busy={busy}>
      <label title={labels.language}>
        <MdLanguage aria-hidden="true" />
        <span className="rh-sr">{labels.language}</span>
        <select value={locale} onChange={(e) => choose('NEXT_LOCALE', e.target.value)}>
          {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </label>
      {currencies.length > 1 && (
        <label title={labels.currency}>
          <MdPayments aria-hidden="true" />
          <span className="rh-sr">{labels.currency}</span>
          <select value={currency} onChange={(e) => choose('NEXT_CURRENCY', e.target.value)}>
            {currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
