'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

/** What the forms of the account page share: sending, waiting, and what went wrong. */
function useCall() {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const call = async (method: string, path: string, body?: unknown): Promise<boolean> => {
    setBusy(true);
    setNote('');
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    setBusy(false);
    // Signed out meanwhile, on another device or by time.
    if (res?.status === 401) { window.location.assign('/account/login'); return false; }
    if (!res?.ok) setNote(t('Something went wrong. Please try again, or contact us.'));
    return !!res?.ok;
  };
  return { t, busy, note, setNote, call };
}

export function NameForm({ name: saved, email }: { name: string; email: string }) {
  const { t, busy, note, setNote, call } = useCall();
  const router = useRouter();
  const [name, setName] = useState(saved);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await call('PATCH', '/api/account', { name })) { setNote(t('Saved.')); router.refresh(); }
  };
  return (
    <form onSubmit={save}>
      <div className="rh-field">
        <label htmlFor="acc-name">{t('Full name')}</label>
        <input id="acc-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => { setName(e.target.value); setNote(''); }} />
      </div>
      <div className="rh-field">
        <label htmlFor="acc-email">{t('Email')}</label>
        <input id="acc-email" type="email" readOnly value={email} aria-describedby="acc-email-note" />
        <small id="acc-email-note">{t('Your eSIMs are tied to this address, so it cannot be changed.')}</small>
      </div>
      <div className="rh-row"><button type="submit" className="rh-btn rh-btn-pri" disabled={busy}>{t('Save')}</button><span role="status">{note}</span></div>
    </form>
  );
}

export function SignOut({ others }: { others: boolean }) {
  const { t, busy, note, call } = useCall();
  const router = useRouter();
  return (
    <div className="rh-row">
      <button type="button" className="rh-btn rh-btn-ghost" disabled={busy} onClick={async () => { if (await call('DELETE', '/api/account/session')) window.location.assign('/'); }}>{t('Sign out')}</button>
      {others && <button type="button" className="rh-btn rh-btn-ghost" disabled={busy} onClick={async () => { if (await call('DELETE', '/api/account/session?others=1')) router.refresh(); }}>{t('Sign out all other devices')}</button>}
      <span role="status">{note}</span>
    </div>
  );
}

export function DeleteAccount() {
  const { t, busy, note, call } = useCall();
  const [sure, setSure] = useState(false);
  return (
    <>
      <h2>{t('Delete account')}</h2>
      <p>{t('This removes your account and signs you out everywhere. Your eSIMs keep working. We keep the records of your orders for accounting.')}</p>
      <div className="rh-row">
        {sure ? (
          <>
            <button type="button" className="rh-btn rh-btn-pri" disabled={busy} onClick={async () => { if (await call('DELETE', '/api/account')) window.location.assign('/'); }}>{t('Yes, delete my account')}</button>
            <button type="button" className="rh-btn rh-btn-ghost" autoFocus onClick={() => setSure(false)}>{t('Cancel')}</button>
          </>
        ) : <button type="button" className="rh-btn rh-btn-ghost" onClick={() => setSure(true)}>{t('Delete account')}</button>}
        <span role="alert">{note}</span>
      </div>
    </>
  );
}
