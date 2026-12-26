'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FaCheckCircle, FaSpinner } from 'react-icons/fa';

interface Field { key: string; label: string; hint: string; secret: boolean; choices: { value: string; label: string }[] | null; filled: boolean; value: string }
interface Group { id: string; title: string; about: string; fields: Field[] }

// Every setting of the app, in one screen with one Save. A secret is never
// shown: the field says whether one is stored, and typing replaces it.
export default function SettingsPage() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      if (res.status === 401) { window.location.href = '/admin/login'; return; }
      const data = await res.json();
      setGroups(data.groups || []);
    } catch {
      setNote({ ok: false, text: 'The settings could not be read. Reload the page.' });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const stored = useMemo(() => {
    const m: Record<string, Field> = {};
    for (const g of groups || []) for (const f of g.fields) m[f.key] = f;
    return m;
  }, [groups]);
  const changed = Object.keys(draft).filter((k) => stored[k] && (stored[k].secret ? draft[k] !== '' : draft[k] !== stored[k].value));

  const set = (key: string, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
    setNote(null);
  };

  const save = async () => {
    if (busy || !changed.length) return;
    setBusy(true);
    setNote(null);
    try {
      const values: Record<string, string> = {};
      for (const k of changed) values[k] = draft[k];
      const res = await fetch('/api/admin/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) });
      const data = await res.json().catch(() => ({}));
      if (data.groups) setGroups(data.groups);
      if (res.ok && data.ok) {
        setDraft({});
        setErrors({});
        setNote({ ok: true, text: 'Saved.' });
      } else {
        setErrors(data.errors || {});
        setNote({ ok: false, text: data.error || 'Not saved. Try again.' });
      }
    } catch {
      setNote({ ok: false, text: 'No answer from the server. Nothing was saved.' });
    }
    setBusy(false);
  };

  const clear = async (f: Field) => {
    if (busy || !window.confirm(`Remove the stored ${f.label.toLowerCase()}?`)) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: { [f.key]: '' } }) });
      const data = await res.json().catch(() => ({}));
      if (data.groups) setGroups(data.groups);
      setErrors(data.errors || {});
      setNote(res.ok && data.ok ? { ok: true, text: 'Removed.' } : { ok: false, text: data.errors?.[f.key] || data.error || 'Not removed.' });
    } catch {
      setNote({ ok: false, text: 'No answer from the server. Nothing was changed.' });
    }
    setBusy(false);
  };

  return (
    <div className="space-y-6 pb-24">
      <div>
        <h1 className="heading-xl">Settings</h1>
        <p className="text-sm text-text-secondary">The accounts this app works with. Everything is kept in the app’s own database on the server; secrets are never shown again after saving.</p>
      </div>

      {!groups && <p className="flex items-center gap-2 text-sm text-text-secondary"><FaSpinner className="animate-spin" aria-hidden /> Reading the settings…</p>}

      {(groups || []).map((g) => (
        <section key={g.id} id={g.id} className="card-dark scroll-mt-20 space-y-4">
          <div>
            <h2 className="heading-md">{g.title}</h2>
            <p className="mt-1 text-sm text-text-secondary">{g.about}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {g.fields.map((f) => {
              const id = `set-${f.key}`;
              const value = draft[f.key] ?? (f.secret ? '' : f.value);
              const error = errors[f.key];
              return (
                <div key={f.key}>
                  <label className="mb-1 flex items-center justify-between gap-2 text-sm" htmlFor={id}>
                    <span>{f.label}</span>
                    {f.secret && f.filled && <span className="flex items-center gap-1 text-xs text-emerald-300"><FaCheckCircle aria-hidden /> Stored</span>}
                  </label>
                  {f.choices ? (
                    <select id={id} className="input" value={value || f.choices[0].value} onChange={(e) => set(f.key, e.target.value)}>
                      {f.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  ) : (
                    <input
                      id={id}
                      className={`input rh-ltr${f.secret ? ' adm-secret-mask' : ''}`}
                      type="text"
                      value={value}
                      onChange={(e) => set(f.key, e.target.value)}
                      placeholder={f.secret ? (f.filled ? 'Type to replace the stored one' : 'Not set') : 'Not set'}
                      autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true"
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${id}-err` : f.hint ? `${id}-hint` : undefined}
                    />
                  )}
                  {f.hint && !error && <p id={`${id}-hint`} className="mt-1 text-xs text-text-muted">{f.hint}</p>}
                  {error && <p id={`${id}-err`} role="alert" className="mt-1 text-xs text-red-300">{error}</p>}
                  {f.secret && f.filled && <button type="button" className="mt-1 text-xs text-text-muted underline" onClick={() => clear(f)} disabled={busy}>Remove</button>}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-dark-border bg-dark-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-3 px-4 py-3">
          <p className={`min-w-0 flex-1 text-sm ${note ? (note.ok ? 'text-emerald-300' : 'text-red-300') : 'text-text-secondary'}`} role="status" aria-live="polite">
            {note ? note.text : changed.length ? `${changed.length} unsaved ${changed.length === 1 ? 'change' : 'changes'}` : 'No unsaved changes'}
          </p>
          <button type="button" className="btn-primary min-h-11" onClick={save} disabled={busy || !changed.length}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
