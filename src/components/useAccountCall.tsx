'use client';

import { useState } from 'react';
import { FaExclamationTriangle } from 'react-icons/fa';
import { useLocale } from '@/components/LocaleProvider';

const FAILED = 'Something went wrong. Please try again, or contact us.';

/** What every account form shares: sending, waiting, and saying what went wrong in the visitor's language. */
export function useAccountCall() {
  const { t, locale } = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** The answer when it worked, else null with the reason on screen. `stay`: a 401 is about what was typed, not about the session. */
  const call = async (method: string, path: string, body?: Record<string, unknown>, stay = false): Promise<any> => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify({ ...body, locale }) : undefined });
      // Signed out meanwhile, on another device or by time.
      if (res.status === 401 && !stay) { window.location.assign('/account/login'); return null; }
      const j = await res.json().catch(() => null);
      if (res.ok && j?.ok) return j;
      setError(t(j?.message || FAILED));
    } catch {
      setError(t(FAILED));
    } finally {
      setBusy(false);
    }
    return null;
  };
  const problem = <div role="alert">{error && <div className="rh-form-msg err"><FaExclamationTriangle aria-hidden="true" /><span>{error}</span></div>}</div>;
  return { t, locale, busy, call, problem, setError };
}
