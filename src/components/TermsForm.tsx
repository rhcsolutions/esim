'use client';

import { useState } from 'react';
import { useAccountCall } from '@/components/useAccountCall';

/** For customers who accepted an earlier version of the terms. `version`: the one the link opens, so exactly that is recorded. */
export default function TermsForm({ version, next }: { version: string; next: string }) {
  const { t, busy, call, problem } = useAccountCall();
  const [terms, setTerms] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!busy && terms && await call('PATCH', '/api/account', { accept: version })) window.location.assign(next);
  };
  return (
    <form className="rh-gap" onSubmit={submit}>
      <label className="rh-check">
        <input id="new-terms" type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>{t('I accept the terms of service.')} <a href="/terms" target="_blank">{t('Terms of Service')}</a></span>
      </label>
      {problem}
      <button type="submit" className="rh-btn rh-btn-pri" disabled={busy || !terms}>{busy ? t('Sending…') : t('Continue')}</button>
    </form>
  );
}
