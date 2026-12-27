'use client';

import { useRef, useState } from 'react';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';

export default function LoginForm({ siteKey }: { siteKey: string }) {
  // With no site key the check is off. When the check itself cannot run, the server decides.
  const [token, setToken] = useState('');
  const [checked, setChecked] = useState(!siteKey);
  const widget = useRef<CloudflareTurnstileHandle>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, code, turnstileToken: token }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        // Only ever to a screen of this admin.
        window.location.href = typeof data.next === 'string' && data.next.startsWith('/admin') ? data.next : '/admin';
        return;
      }
      setError(data.error || 'Sign-in did not work. Try again.');
    } catch {
      setError('No answer from the server. Check your connection and try again.');
    }
    // A token works once.
    if (siteKey) { setToken(''); setChecked(false); widget.current?.reset(); }
    setBusy(false);
  };

  return (
    <form className="card-dark space-y-4" onSubmit={submit} noValidate>
      <div>
        <label className="mb-1 block text-sm" htmlFor="login-email">Email</label>
        <input id="login-email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div>
        <label className="mb-1 block text-sm" htmlFor="login-password">Password</label>
        <input id="login-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <div>
        <label className="mb-1 block text-sm" htmlFor="login-code">Code from your authenticator app</label>
        <input id="login-code" className="input rh-ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-describedby="login-code-hint" />
        <p id="login-code-hint" className="mt-1 text-xs text-text-muted">Leave empty if two-step sign-in is not on yet.</p>
      </div>
      {siteKey && <CloudflareTurnstile siteKey={siteKey} ref={widget} onVerify={(t) => { setToken(t); setChecked(true); }} onError={() => setChecked(true)} onExpire={() => { setToken(''); setChecked(false); }} />}
      {error && <p role="alert" className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      <button className="btn-primary w-full" type="submit" disabled={busy || !email || !password || !checked}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
