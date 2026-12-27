'use client';

import { useRef, useState } from 'react';
import CodeForm from '@/components/CodeForm';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';
import { useAccountCall } from '@/components/useAccountCall';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Signing in with an emailed code, or with the password for those who set one. */
export default function SignInForm({ siteKey, next }: { siteKey: string; next: string }) {
  const { t, busy, call, problem, setError } = useAccountCall();
  const [way, setWay] = useState<'code' | 'password'>('code');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [id, setId] = useState('');
  const [token, setToken] = useState('');
  const widget = useRef<CloudflareTurnstileHandle>(null);

  // The page is loaded anew, so the header knows who is signed in.
  const signIn = async (body: Record<string, unknown>) => {
    const j = await call('POST', '/api/account/session', body, true);
    if (j) window.location.assign(j.complete || next.startsWith('/account') ? next : `/account/register?next=${encodeURIComponent(next)}`);
    return !!j;
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) return setError(t('That email address does not look right.'));
    if (!token || busy) return;
    if (way === 'code') {
      const j = await call('POST', '/api/account/code', { email, turnstileToken: token }, true);
      setToken('');
      if (j) return setId(j.id);
    } else if (await signIn({ email, password, turnstileToken: token })) return;
    setToken('');
    widget.current?.reset();
  };

  if (id) return <div className="rh-form rh-esim-form"><CodeForm email={email.trim()} action={t('Sign in')} busy={busy} problem={problem} onCode={(code) => signIn({ id, code })} onBack={() => { setId(''); setError(''); }} /></div>;
  return (
    <form className="rh-form rh-esim-form" onSubmit={submit} noValidate>
      <div className="rh-field">
        <label htmlFor="login-email">{t('Email')}</label>
        <input id="login-email" type="email" autoComplete="username" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {way === 'password' && (
        <div className="rh-field">
          <label htmlFor="login-password">{t('Password')}</label>
          <input id="login-password" type="password" autoComplete="current-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
      )}
      <div className="rh-field rh-turnstile">
        <CloudflareTurnstile siteKey={siteKey} ref={widget} onVerify={(k) => setToken(k)} onError={() => { setToken(''); setError(t('Security verification failed. Please try again.')); }} onExpire={() => setToken('')} theme="dark" />
      </div>
      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || !token || (way === 'password' && !password)}>{busy ? t('Sending…') : way === 'code' ? t('Email me a code') : t('Sign in')}</button>
      {problem}
      <button type="button" className="rh-textbtn" onClick={() => { setWay(way === 'code' ? 'password' : 'code'); setError(''); }}>{way === 'code' ? t('Use my password') : t('No password, or forgot it? Email me a code')}</button>
    </form>
  );
}
