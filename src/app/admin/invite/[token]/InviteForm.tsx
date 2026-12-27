'use client';

import { useState } from 'react';

export default function InviteForm({ token, email }: { token: string; email: string }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError('The two passwords are not the same.');
    setBusy(true);
    setError('');
    const res = await fetch('/api/admin/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) || {};
    if (res?.ok && typeof j.next === 'string' && j.next.startsWith('/admin')) { window.location.href = j.next; return; }
    setError(j.error || 'No answer from the server. Try again.');
    setBusy(false);
  };

  return (
    <form className="card-dark space-y-4" onSubmit={submit}>
      <div><label className="mb-1 block text-sm" htmlFor="inv-email">Email</label><input id="inv-email" className="input rh-ltr" autoComplete="username" value={email} readOnly /></div>
      <div>
        <label className="mb-1 block text-sm" htmlFor="inv-password">New password</label>
        <input id="inv-password" className="input" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="inv-hint" />
        <p id="inv-hint" className="mt-1 text-xs text-text-muted">At least 12 characters. A few unrelated words work well.</p>
      </div>
      <div><label className="mb-1 block text-sm" htmlFor="inv-again">New password again</label><input id="inv-again" className="input" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></div>
      {error && <p role="alert" className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      <button className="btn-primary w-full" type="submit" disabled={busy || !password || !again}>{busy ? 'Saving…' : 'Save and sign in'}</button>
    </form>
  );
}
