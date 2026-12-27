'use client';

import { useRef, useState } from 'react';
import { FaExclamationTriangle } from 'react-icons/fa';
import { useLocale } from '@/components/LocaleProvider';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Two steps: the email address, then the code that was sent to it. */
export default function SignInForm({ siteKey }: { siteKey: string }) {
  const { t, locale } = useLocale();
  const [email, setEmail] = useState('');
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const widget = useRef<CloudflareTurnstileHandle>(null);

  const post = async (path: string, body: unknown): Promise<any> => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => null);
      if (res.ok && j?.ok) return j;
      setError(t(j?.message || 'Something went wrong. Please try again, or contact us.'));
    } catch {
      setError(t('Something went wrong. Please try again, or contact us.'));
    }
    setBusy(false);
    return null;
  };

  const askCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) return setError(t('That email address does not look right.'));
    if (!token || busy) return;
    const j = await post('/api/account/code', { email, locale, turnstileToken: token });
    setToken('');
    if (!j) return widget.current?.reset();
    setBusy(false);
    setCode('');
    setId(j.id);
  };
  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    // The page is loaded anew, so the header knows who is signed in.
    if (await post('/api/account/session', { id, code })) window.location.assign('/account');
  };

  const problem = <div role="alert">{error && <div className="rh-form-msg err"><FaExclamationTriangle aria-hidden="true" /><span>{error}</span></div>}</div>;

  if (id) {
    return (
      <form key="code" className="rh-form rh-esim-form" onSubmit={signIn} noValidate>
        <p role="status">{t('We sent a code to {email}. It works for 10 minutes.').replace('{email}', email.trim())}</p>
        <div className="rh-field">
          <label htmlFor="login-code">{t('6-digit code')}</label>
          <input id="login-code" className="rh-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={9} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />
        </div>
        <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || code.replace(/\s/g, '').length !== 6}>{t('Sign in')}</button>
        {problem}
        <button type="button" className="rh-textbtn" onClick={() => { setId(''); setError(''); }}>{t('Send a new code or use another address')}</button>
      </form>
    );
  }
  return (
    <form key="email" className="rh-form rh-esim-form" onSubmit={askCode} noValidate>
      <div className="rh-field">
        <label htmlFor="login-email">{t('Email')}</label>
        <input id="login-email" type="email" autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="rh-field rh-turnstile">
        <CloudflareTurnstile siteKey={siteKey} ref={widget} onVerify={(k) => setToken(k)} onError={() => { setToken(''); setError(t('Security verification failed. Please try again.')); }} onExpire={() => setToken('')} theme="dark" />
      </div>
      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || !token}>{busy ? t('Sending…') : t('Email me a code')}</button>
      {problem}
      <p className="rh-form-note">{t('No password needed: we email you a code each time.')}{' '}{t('By submitting this form, you agree to our')} <a href="https://rhcsolutions.com/privacy">{t('privacy policy')}</a>.</p>
    </form>
  );
}
