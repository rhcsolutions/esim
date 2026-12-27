'use client';

import { useCallback, useEffect, useState } from 'react';
import { FaCheckCircle, FaExclamationTriangle } from 'react-icons/fa';

interface Me { email: string; name: string; hasPassword: boolean; totpOn: boolean; moveOpen: boolean }
type Note = { ok: boolean; text: string } | null;

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/admin/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && !!data.ok, data };
}

const Line = ({ note }: { note: Note }) => (note ? <p role="status" className={`text-sm ${note.ok ? 'text-emerald-300' : 'text-red-300'}`}>{note.text}</p> : null);

// Your own sign-in: password, two-step sign-in and, during the move from
// rhcsolutions.com, the button that closes the door behind it.
export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState('');

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [pwNote, setPwNote] = useState<Note>(null);

  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [oldCode, setOldCode] = useState('');
  const [totpNote, setTotpNote] = useState<Note>(null);

  const [moveNote, setMoveNote] = useState<Note>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/account', { cache: 'no-store' }).catch(() => null);
    if (!res || res.status === 401) { window.location.href = '/admin/login'; return; }
    setMe(await res.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!me) return <p className="text-sm text-text-secondary">Reading your account…</p>;

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) { setPwNote({ ok: false, text: 'The two new passwords are not the same.' }); return; }
    setBusy('password');
    const r = await post({ action: 'password', current, next });
    setPwNote({ ok: r.ok, text: r.ok ? r.data.message : r.data.error || 'Not saved.' });
    if (r.ok) { setCurrent(''); setNext(''); setAgain(''); await load(); }
    setBusy('');
  };

  const beginTotp = async () => {
    setBusy('totp');
    const r = await post({ action: 'totp-begin', code: oldCode });
    if (r.ok) { setSetup({ qr: r.data.qr, secret: r.data.secret }); setTotpNote(null); setOldCode(''); }
    else setTotpNote({ ok: false, text: r.data.error || 'Could not start.' });
    setBusy('');
  };

  const confirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('totp');
    const r = await post({ action: 'totp-confirm', code });
    setTotpNote({ ok: r.ok, text: r.ok ? r.data.message : r.data.error || 'Not confirmed.' });
    if (r.ok) { setSetup(null); setCode(''); await load(); }
    setBusy('');
  };

  const finishMove = async () => {
    if (!window.confirm('Finish the move? After this, nobody can sign in here from rhcsolutions.com and no more data is accepted from it. Your password and authenticator app are then the only way in.')) return;
    setBusy('move');
    const r = await post({ action: 'finish-move' });
    setMoveNote({ ok: r.ok, text: r.ok ? r.data.message : r.data.error || 'Not finished.' });
    if (r.ok) await load();
    setBusy('');
  };

  const ready = me.hasPassword && me.totpOn;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="heading-xl">Account</h1>
        <p className="text-sm text-text-secondary">Signed in as <span className="rh-ltr text-text-primary">{me.email}</span>. A session lasts 12 hours.</p>
      </div>

      <section className="card-dark space-y-4" id="password">
        <h2 className="heading-md">{me.hasPassword ? 'Change the password' : 'Set a password'}</h2>
        <form className="grid gap-4 sm:max-w-md" onSubmit={savePassword}>
          {/* Lets a password manager file the new password under the right account. */}
          <input type="text" name="username" autoComplete="username" value={me.email} readOnly hidden />
          {me.hasPassword && (
            <div>
              <label className="mb-1 block text-sm" htmlFor="acc-current">Current password</label>
              <input id="acc-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
            </div>
          )}
          <div>
            <label className="mb-1 block text-sm" htmlFor="acc-next">New password</label>
            <input id="acc-next" className="input" type="password" autoComplete="new-password" minLength={12} value={next} onChange={(e) => setNext(e.target.value)} required aria-describedby="acc-next-hint" />
            <p id="acc-next-hint" className="mt-1 text-xs text-text-muted">At least 12 characters. A few unrelated words work well.</p>
          </div>
          <div>
            <label className="mb-1 block text-sm" htmlFor="acc-again">New password again</label>
            <input id="acc-again" className="input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
          </div>
          <Line note={pwNote} />
          <div><button className="btn-primary" type="submit" disabled={busy !== '' || !next || !again}>{busy === 'password' ? 'Saving…' : 'Save password'}</button></div>
        </form>
      </section>

      <section className="card-dark space-y-4" id="two-step">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="heading-md">Two-step sign-in</h2>
          {me.totpOn
            ? <span className="flex items-center gap-1 text-sm text-emerald-300"><FaCheckCircle aria-hidden /> On</span>
            : <span className="flex items-center gap-1 text-sm text-amber-200"><FaExclamationTriangle aria-hidden /> Off</span>}
        </div>
        <p className="text-sm text-text-secondary">Signing in then also asks for a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password and others).</p>

        {!setup && (
          <div className="flex flex-wrap items-end gap-3">
            {me.totpOn && (
              <div>
                <label className="mb-1 block text-sm" htmlFor="acc-old">Current code, to move to another app or phone</label>
                <input id="acc-old" className="input rh-ltr w-40" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={oldCode} onChange={(e) => setOldCode(e.target.value.replace(/\D/g, ''))} />
              </div>
            )}
            <button type="button" className={me.totpOn ? 'btn-secondary' : 'btn-primary'} onClick={beginTotp} disabled={busy !== '' || (me.totpOn && oldCode.length !== 6)}>
              {me.totpOn ? 'Set up again' : 'Turn on'}
            </button>
          </div>
        )}

        {setup && (
          <form className="space-y-4" onSubmit={confirmTotp}>
            <ol className="list-decimal space-y-1 ps-5 text-sm text-text-secondary">
              <li>Scan this code with your authenticator app, or type the key into it.</li>
              <li>Enter the 6-digit code the app shows.</li>
            </ol>
            <div className="flex flex-wrap items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded bg-white p-2" />
              <div className="min-w-0 space-y-3">
                <div>
                  <div className="text-xs text-text-muted">Key</div>
                  <code className="rh-ltr break-all text-sm text-text-primary">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
                </div>
                <div>
                  <label className="mb-1 block text-sm" htmlFor="acc-code">Code from the app</label>
                  <input id="acc-code" className="input rh-ltr w-40" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-primary" type="submit" disabled={busy !== '' || code.length !== 6}>{busy === 'totp' ? 'Checking…' : 'Confirm'}</button>
                  <button className="btn-secondary" type="button" onClick={() => { setSetup(null); setCode(''); }}>Cancel</button>
                </div>
              </div>
            </div>
          </form>
        )}
        <Line note={totpNote} />
      </section>

      {me.moveOpen && (
        <section className="card-dark space-y-3">
          <h2 className="heading-md">Finish the move from rhcsolutions.com</h2>
          <p className="text-sm text-text-secondary">
            While the move is open, the admin of rhcsolutions.com can send its eSIM data here and sign in here with one press. When your data is here and you can sign in on your own, close that door. It cannot be opened again.
          </p>
          <ul className="space-y-1 text-sm">
            <li className={me.hasPassword ? 'text-emerald-300' : 'text-amber-200'}>{me.hasPassword ? 'Password set' : 'Set a password first'}</li>
            <li className={me.totpOn ? 'text-emerald-300' : 'text-amber-200'}>{me.totpOn ? 'Two-step sign-in on' : 'Turn on two-step sign-in first'}</li>
          </ul>
          <Line note={moveNote} />
          <button type="button" className="btn-danger" onClick={finishMove} disabled={busy !== '' || !ready}>{busy === 'move' ? 'Finishing…' : 'Finish the move'}</button>
        </section>
      )}
    </div>
  );
}
