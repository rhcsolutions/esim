'use client';

import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

/** The second half wherever an email address is proven: type the 6-digit code that was sent to it. */
export default function CodeForm({ email, action, busy, problem, onCode, onBack }: { email: string; action: string; busy: boolean; problem: React.ReactNode; onCode: (code: string) => void; onBack: () => void }) {
  const { t } = useLocale();
  const [code, setCode] = useState('');
  const digits = code.replace(/\s/g, '');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy && digits.length === 6) onCode(digits); }} noValidate>
      <p role="status">{t('We sent a code to {email}. It works for 10 minutes.').replace('{email}', email)}</p>
      <div className="rh-field">
        <label htmlFor="email-code">{t('6-digit code')}</label>
        <input id="email-code" className="rh-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={9} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />
      </div>
      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || digits.length !== 6}>{action}</button>
      {problem}
      <button type="button" className="rh-textbtn" onClick={onBack}>{t('Send a new code or use another address')}</button>
    </form>
  );
}
