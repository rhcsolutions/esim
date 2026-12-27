'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import CodeForm from '@/components/CodeForm';
import { CountryField, type CountryName } from '@/components/RegisterForm';
import { useAccountCall } from '@/components/useAccountCall';

export function DetailsForm({ name: savedName, country: savedCountry, countries }: { name: string; country: string; countries: CountryName[] }) {
  const { t, busy, call, problem } = useAccountCall();
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [country, setCountry] = useState(savedCountry);
  const [saved, setSaved] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await call('PATCH', '/api/account', { name, country })) { setSaved(true); router.refresh(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <div className="rh-field">
        <label htmlFor="acc-name">{t('Full name')}</label>
        <input id="acc-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
      </div>
      <CountryField id="acc-country" countries={countries} value={country} onChange={(c) => { setCountry(c); setSaved(false); }} />
      <div className="rh-row"><button type="submit" className="rh-btn rh-btn-pri" disabled={busy}>{t('Save')}</button><span role="status">{saved && t('Saved.')}</span></div>
      {problem}
    </form>
  );
}

/** Asked before the password, the address or the account itself can change: the password, or a code by email. */
export function ConfirmIdentity({ email, hasPassword }: { email: string; hasPassword: boolean }) {
  const { t, busy, call, problem, setError } = useAccountCall();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [id, setId] = useState('');
  const done = (ok: unknown) => { if (ok) router.refresh(); };
  if (id) return <CodeForm email={email} action={t('Confirm')} busy={busy} problem={problem} onCode={async (code) => done(await call('PUT', '/api/account/confirm', { id, code }))} onBack={() => { setId(''); setError(''); }} />;
  const askCode = async () => { const j = await call('POST', '/api/account/confirm', {}); if (j) setId(j.id); };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (password) done(await call('PUT', '/api/account/confirm', { password })); }} noValidate>
      <p>{t('To change your password or email address, or to delete your account, first confirm that it is you.')}</p>
      {hasPassword && (
        <div className="rh-field">
          <label htmlFor="confirm-password">{t('Password')}</label>
          <input id="confirm-password" type="password" autoComplete="current-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
      )}
      <div className="rh-row">
        {hasPassword && <button type="submit" className="rh-btn rh-btn-pri" disabled={busy || !password}>{t('Confirm')}</button>}
        <button type="button" className={`rh-btn ${hasPassword ? 'rh-btn-ghost' : 'rh-btn-pri'}`} disabled={busy} onClick={askCode}>{t('Email me a code')}</button>
      </div>
      {problem}
    </form>
  );
}

export function PasswordForm({ email, hasPassword }: { email: string; hasPassword: boolean }) {
  const { t, busy, call, problem } = useAccountCall();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await call('PUT', '/api/account', { password })) { setPassword(''); setSaved(true); router.refresh(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <h2>{hasPassword ? t('Change password') : t('Set a password')}</h2>
      <p>{t('With a password you can sign in without waiting for an email. The emailed code keeps working too.')}</p>
      {/* So that a password manager files it under the right address. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div className="rh-field">
        <label htmlFor="acc-password">{t('New password')}</label>
        <input id="acc-password" type="password" autoComplete="new-password" maxLength={200} value={password} onChange={(e) => { setPassword(e.target.value); setSaved(false); }} aria-describedby="acc-password-note" />
        <small id="acc-password-note">{t('Use at least 12 characters.')}</small>
      </div>
      <div className="rh-row"><button type="submit" className="rh-btn rh-btn-pri" disabled={busy || !password}>{t('Save')}</button><span role="status">{saved && t('Saved. Your other devices are signed out.')}</span></div>
      {problem}
    </form>
  );
}

export function EmailForm({ email: current }: { email: string }) {
  const { t, busy, call, problem, setError } = useAccountCall();
  const [email, setEmail] = useState('');
  const [id, setId] = useState('');
  return (
    <>
      <h2>{t('Change email address')}</h2>
      {id ? (
        <CodeForm email={email.trim()} action={t('Use this address')} busy={busy} problem={problem} onBack={() => { setId(''); setError(''); }} onCode={async (code) => { if (await call('PUT', '/api/account/email', { id, code })) window.location.assign('/account/settings'); }} />
      ) : (
        <form onSubmit={async (e) => { e.preventDefault(); const j = await call('POST', '/api/account/email', { email }); if (j) setId(j.id); }} noValidate>
          <p>{t('Now: {email}. Your eSIMs and orders move to the new address with you.').replace('{email}', current)}</p>
          <div className="rh-field">
            <label htmlFor="acc-email">{t('New email address')}</label>
            <input id="acc-email" type="email" autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button type="submit" className="rh-btn rh-btn-pri" disabled={busy || !email.trim()}>{t('Email me a code')}</button>
          {problem}
        </form>
      )}
    </>
  );
}

export function SignOut({ others }: { others: boolean }) {
  const { t, busy, problem, call } = useAccountCall();
  const router = useRouter();
  return (
    <>
      <div className="rh-row">
        <button type="button" className="rh-btn rh-btn-ghost" disabled={busy} onClick={async () => { if (await call('DELETE', '/api/account/session')) window.location.assign('/'); }}>{t('Sign out')}</button>
        {others && <button type="button" className="rh-btn rh-btn-ghost" disabled={busy} onClick={async () => { if (await call('DELETE', '/api/account/session?others=1')) router.refresh(); }}>{t('Sign out all other devices')}</button>}
      </div>
      {problem}
    </>
  );
}

/** A button that asks once more before it does something that cannot be taken back. */
function Sure({ ask, yes, busy, onYes }: { ask: string; yes: string; busy: boolean; onYes: () => void }) {
  const { t } = useAccountCall();
  const [sure, setSure] = useState(false);
  return (
    <div className="rh-row">
      {sure ? (
        <>
          <button type="button" className="rh-btn rh-btn-pri" disabled={busy} onClick={onYes}>{yes}</button>
          <button type="button" className="rh-btn rh-btn-ghost" autoFocus onClick={() => setSure(false)}>{t('Go back')}</button>
        </>
      ) : <button type="button" className="rh-btn rh-btn-ghost" onClick={() => setSure(true)}>{ask}</button>}
    </div>
  );
}

export function DeleteAccount() {
  const { t, locale, busy, call, problem } = useAccountCall();
  return (
    <>
      <h2>{t('Delete account')}</h2>
      <p>{t('This erases your account and signs you out everywhere. Your eSIMs keep working, but we can no longer help you with them. We keep payment records for as long as the law asks.')}</p>
      <Sure ask={t('Delete account')} yes={t('Yes, delete my account')} busy={busy} onYes={async () => { if (await call('DELETE', `/api/account?locale=${locale}`)) window.location.assign('/'); }} />
      {problem}
    </>
  );
}

export function CancelEsim({ id }: { id: string }) {
  const { t, busy, call, problem } = useAccountCall();
  const router = useRouter();
  return (
    <>
      <p>{t('You have not installed this eSIM, so you can ask us to cancel it. We check it, refund you the way you paid, and tell you by email.')}</p>
      <Sure ask={t('Cancel this eSIM')} yes={t('Yes, ask to cancel it')} busy={busy} onYes={async () => { if (await call('POST', '/api/account/cancel', { id })) router.refresh(); }} />
      {problem}
    </>
  );
}
