'use client';

import { useRef, useState } from 'react';
import CodeForm from '@/components/CodeForm';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';
import { useAccountCall } from '@/components/useAccountCall';

export interface CountryName { code: string; name: string }

export function CountryField({ id, countries, value, onChange }: { id: string; countries: CountryName[]; value: string; onChange: (code: string) => void }) {
  const { t } = useAccountCall();
  return (
    <div className="rh-field">
      <label htmlFor={id}>{t('Country you live in')}</label>
      <select id={id} autoComplete="country" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('Choose a country')}</option>
        {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
      </select>
    </div>
  );
}

/** Name, email and country, then the emailed code. For someone already signed in (`me`): only what is missing. */
export default function RegisterForm({ siteKey, countries, country: guess, next, me }: { siteKey: string; countries: CountryName[]; country: string; next: string; me?: { name: string; email: string } }) {
  const { t, busy, call, problem, setError } = useAccountCall();
  const [v, setV] = useState({ name: me?.name || '', email: me?.email || '', country: guess });
  const [terms, setTerms] = useState(false);
  const [id, setId] = useState('');
  const [token, setToken] = useState('');
  const widget = useRef<CloudflareTurnstileHandle>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!terms) return setError(t('Accept the terms to create an account.'));
    if (me) {
      if (await call('PATCH', '/api/account', { name: v.name, country: v.country, terms })) window.location.assign(next);
      return;
    }
    if (!token) return;
    const j = await call('POST', '/api/account/code', { ...v, terms, register: true, turnstileToken: token }, true);
    setToken('');
    if (j) setId(j.id);
    else widget.current?.reset();
  };

  if (id) {
    return (
      <div className="rh-form rh-esim-form">
        <CodeForm email={v.email.trim()} action={t('Confirm my email')} busy={busy} problem={problem} onBack={() => { setId(''); setError(''); }} onCode={async (code) => { if (await call('POST', '/api/account/session', { id, code }, true)) window.location.assign(next); }} />
      </div>
    );
  }
  return (
    <form className="rh-form rh-esim-form" onSubmit={submit} noValidate>
      <div className="rh-field">
        <label htmlFor="reg-name">{t('Full name')}</label>
        <input id="reg-name" autoComplete="name" maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </div>
      <div className="rh-field">
        <label htmlFor="reg-email">{t('Email')}</label>
        <input id="reg-email" type="email" autoComplete="email" inputMode="email" maxLength={200} readOnly={!!me} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
      </div>
      <CountryField id="reg-country" countries={countries} value={v.country} onChange={(country) => setV({ ...v, country })} />
      <label className="rh-check">
        <input id="reg-terms" type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>{t('I accept the terms of service.')} <a href="https://rhcsolutions.com/terms" target="_blank" rel="noreferrer">{t('Terms of Service')}</a></span>
      </label>
      {!me && (
        <div className="rh-field rh-turnstile">
          <CloudflareTurnstile siteKey={siteKey} ref={widget} onVerify={(k) => setToken(k)} onError={() => { setToken(''); setError(t('Security verification failed. Please try again.')); }} onExpire={() => setToken('')} theme="dark" />
        </div>
      )}
      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || (!me && !token)}>{busy ? t('Sending…') : t('Continue')}</button>
      {problem}
      <p className="rh-form-note">{t('We use your details only for your account and your orders.')} <a href="/privacy" target="_blank">{t('Privacy Policy')}</a></p>
    </form>
  );
}
