'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { readZohoFile } from '@/lib/zoho';
import { FaCheckCircle, FaExternalLinkAlt, FaSpinner } from 'react-icons/fa';

interface Field { key: string; label: string; hint: string; secret: boolean; choices: { value: string; label: string }[] | null; filled: boolean; value: string; ends: string }
interface Group { id: string; section: string; title: string; about: string; test: string; connected: boolean | null; steps: string[]; fields: Field[] }
type Note = { ok: boolean; text: string };

/** Text with links written [text](address). They come from settings-fields.ts, never from a visitor. */
const linked = (text: string) =>
  text.split(/(\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (!m) return part;
    const out = m[2].startsWith('https://');
    return (
      <a key={i} className="text-text-primary underline underline-offset-2" href={m[2]} target="_blank" rel="noreferrer">
        {m[1]}{out && <FaExternalLinkAlt className="ms-1 inline text-[0.7em]" aria-label="(opens in a new tab)" />}
      </a>
    );
  });

// Every setting of the app, in one screen with one Save. A secret is never
// shown whole: the field gives its first and last 4 characters, and typing replaces it.
export default function SettingsPage() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const [tests, setTests] = useState<Record<string, Note | 'busy'>>({});
  const [chats, setChats] = useState<{ id: string; name: string }[] | null>(null);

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
    // Zoho's whole file pasted into one of its fields fills all three.
    const file = key.startsWith('ZOHO_') ? readZohoFile(value) : null;
    setDraft((d) => ({ ...d, ...(file || { [key]: value }) }));
    setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
    setNote(null);
  };

  const save = async (extra: Record<string, string> = {}): Promise<boolean> => {
    if (busy || !(changed.length || Object.keys(extra).length)) return false;
    let saved = false;
    setBusy(true);
    setNote(null);
    try {
      const values: Record<string, string> = {};
      for (const k of changed) values[k] = draft[k];
      Object.assign(values, extra);
      const res = await fetch('/api/admin/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) });
      const data = await res.json().catch(() => ({}));
      if (data.groups) setGroups(data.groups);
      if (res.ok && data.ok) {
        saved = true;
        setDraft({});
        setErrors({});
        setNote({ ok: true, text: data.message || 'Saved.' });
        setTests({});
      } else {
        setErrors(data.errors || {});
        setNote({ ok: false, text: data.error || 'Not saved. Try again.' });
      }
    } catch {
      setNote({ ok: false, text: 'No answer from the server. Nothing was saved.' });
    }
    setBusy(false);
    return saved;
  };

  // The code in the file lasts minutes, so it is saved and used at once.
  const zohoFile = async (file: File | undefined) => {
    if (!file) return;
    const found = file.size < 10_000 ? readZohoFile(await file.text()) : null;
    if (!found) setTests((t) => ({ ...t, zoho: { ok: false, text: 'This is not the file Zoho gives with a new code. It ends in .json and holds client_id, client_secret and code.' } }));
    else if (await save(found)) { await test('zoho'); await load(); }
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

  // Tries the settings as they are saved: nothing is ordered or charged.
  const test = async (id: string, part = id) => {
    setTests((t) => ({ ...t, [part]: 'busy' }));
    const answer = await fetch('/api/admin/settings/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).then((r) => r.json()).catch(() => ({ ok: false, message: 'No answer from the server.' }));
    if (id === 'telegram-chats' && answer.ok) setChats(answer.chats);
    setTests((t) => ({ ...t, [part]: id === 'telegram-chats' && answer.ok ? { ok: answer.chats.length > 0, text: answer.chats.length ? 'Choose the chat that should get the alerts:' : 'Nobody has written to the bot yet. Send it any message in Telegram, then press this again.' } : { ok: !!answer.ok, text: answer.message || 'That did not work.' } }));
  };

  const addChat = (id: string) => {
    const now = (draft.TELEGRAM_CHAT_ID ?? stored.TELEGRAM_CHAT_ID?.value ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    if (!now.includes(id)) set('TELEGRAM_CHAT_ID', [...now, id].join(', '));
  };

  return (
    <div className="space-y-6 pb-24">
      <div>
        <h1 className="heading-xl">Settings</h1>
        <p className="text-sm text-text-secondary">The accounts this app works with. Everything is kept in the app’s own database on the server; after saving, only the first and last 4 characters of a key are shown.</p>
      </div>

      {!groups && <p className="flex items-center gap-2 text-sm text-text-secondary"><FaSpinner className="animate-spin" aria-hidden /> Reading the settings…</p>}

      {(groups || []).map((g, i) => {
        const need = g.fields.filter((f) => !['store', 'search'].includes(g.id) && !f.choices && !/optional/i.test(f.label));
        const done = g.connected ?? need.every((f) => f.filled);
        const tried = tests[g.id];
        const dirty = g.fields.some((f) => changed.includes(f.key));
        return (
        <Fragment key={g.id}>
        {g.section !== groups?.[i - 1]?.section && <h2 className="heading-lg pt-2">{g.section}</h2>}
        <section id={g.id} className="card-dark space-y-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="heading-md">{g.title}</h3>
              {g.id !== 'store' && <span className={`text-xs ${done ? 'text-emerald-300' : 'text-text-muted'}`}>{g.connected === null ? (done ? 'Set up' : 'Not set up') : done ? 'Connected' : 'Not connected'}</span>}
            </div>
            <p className="mt-1 text-sm text-text-secondary">{linked(g.about)}</p>
          </div>
          <details className="rounded border border-dark-border px-3 text-sm" open={!done || undefined}>
            <summary className="cursor-pointer py-3 font-medium text-text-primary">How to set it up</summary>
            <ol className="list-decimal break-words space-y-2 pb-3 ps-5 text-text-secondary">
              {g.steps.map((step) => <li key={step}>{linked(step)}</li>)}
            </ol>
          </details>
          <div className="grid gap-4 sm:grid-cols-2">
            {g.fields.map((f) => {
              const id = `set-${f.key}`;
              const value = draft[f.key] ?? (f.secret ? '' : f.value);
              const error = errors[f.key];
              return (
                <div key={f.key}>
                  <label className="mb-1 flex items-center justify-between gap-2 text-sm" htmlFor={id}>
                    <span>{f.label}</span>
                    {f.secret && f.filled && <span className="flex items-center gap-1 text-xs text-emerald-300"><FaCheckCircle aria-hidden /> Stored{f.ends && <code className="rh-ltr">{f.ends}</code>}</span>}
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
          <div className="flex flex-wrap items-center gap-3">
            {g.test && (
              <button type="button" className="btn-secondary" onClick={() => test(g.id)} disabled={tried === 'busy' || dirty}>
                {tried === 'busy' && <FaSpinner className="animate-spin" aria-hidden />} {g.test}
              </button>
            )}
            {g.id === 'zoho' && (
              <label className="btn-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2">
                Connect with Zoho’s file
                <input id="zoho-file" type="file" accept=".json,application/json,.txt" className="sr-only" disabled={busy || tried === 'busy'} onChange={(e) => { zohoFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            )}
            {g.id === 'telegram' && <button type="button" className="btn-secondary" onClick={() => test('telegram-chats', 'telegram')} disabled={tried === 'busy' || dirty || !stored.TELEGRAM_BOT_TOKEN?.filled}>Find my chat</button>}
            {dirty && <span className="text-xs text-text-muted">Save first, then test.</span>}
            <p role="status" className={`min-w-0 text-sm ${typeof tried === 'object' && tried.ok ? 'text-emerald-300' : 'text-red-300'}`}>{typeof tried === 'object' ? tried.text : ''}</p>
          </div>
          {g.id === 'telegram' && !!chats?.length && (
            <ul className="flex flex-wrap gap-2">
              {chats.map((c) => <li key={c.id}><button type="button" className="btn-secondary" onClick={() => addChat(c.id)}>{c.name} <span className="rh-ltr text-text-muted">{c.id}</span></button></li>)}
            </ul>
          )}
          {g.id === 'github' && stored.GITHUB_REPO?.filled && <Github />}
        </section>
        </Fragment>
        );
      })}

      <div className="adm-savebar fixed inset-x-0 bottom-0 z-10 border-t border-dark-border bg-dark-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-3 px-4 py-3">
          <p className={`min-w-0 flex-1 text-sm ${note ? (note.ok ? 'text-emerald-300' : 'text-red-300') : 'text-text-secondary'}`} role="status" aria-live="polite">
            {note ? note.text : changed.length ? `${changed.length} unsaved ${changed.length === 1 ? 'change' : 'changes'}` : 'No unsaved changes'}
          </p>
          <button type="button" className="btn-primary min-h-11" onClick={() => save()} disabled={busy || !changed.length}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

interface GithubView { repo: string; url: string; running: string; latest: { sha: string; title: string; at: string }; waiting: number | null; pulls: { number: number; title: string; url: string }[]; check: { name: string; result: string; url: string } | null; error?: string }

/** What runs here, next to what is on GitHub. */
function Github() {
  const [v, setV] = useState<GithubView | null>(null);
  useEffect(() => {
    fetch('/api/admin/github', { cache: 'no-store' }).then((r) => r.json()).then(setV).catch(() => setV({ error: 'GitHub could not be read.' } as GithubView));
  }, []);
  if (!v) return <p className="text-sm text-text-secondary">Reading GitHub…</p>;
  if (v.error) return <p className="text-sm text-red-300">{v.error}</p>;
  const row = 'flex flex-wrap gap-x-3';
  return (
    <dl className="space-y-1 rounded border border-dark-border p-3 text-sm">
      <div className={row}><dt className="w-36 text-text-muted">Running here</dt><dd>{v.running ? <code>{v.running}</code> : 'Unknown'}{v.waiting === 0 && ' (the latest)'}{!!v.waiting && ` (${v.waiting} newer ${v.waiting === 1 ? 'commit' : 'commits'}: restart the app to use ${v.waiting === 1 ? 'it' : 'them'})`}</dd></div>
      <div className={row}><dt className="w-36 text-text-muted">Latest on GitHub</dt><dd className="min-w-0"><code>{v.latest.sha}</code> {v.latest.title}</dd></div>
      <div className={row}><dt className="w-36 text-text-muted">Checks</dt><dd>{v.check ? <a className="underline" href={v.check.url} target="_blank" rel="noreferrer">{v.check.name}: {v.check.result}</a> : 'None have run'}</dd></div>
      <div className={row}><dt className="w-36 text-text-muted">Open pull requests</dt><dd>{v.pulls.length ? v.pulls.map((p) => <a key={p.number} className="block underline" href={p.url} target="_blank" rel="noreferrer">#{p.number} {p.title}</a>) : 'None'}</dd></div>
      <div className={row}><dt className="w-36 text-text-muted">Repository</dt><dd><a className="underline" href={v.url} target="_blank" rel="noreferrer">{v.repo}</a></dd></div>
    </dl>
  );
}
