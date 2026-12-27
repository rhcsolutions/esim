'use client';

import { useCallback, useEffect, useState } from 'react';
import { FaSpinner } from 'react-icons/fa';

interface Text { source: string; text: string; by: 'you' | 'store' | 'gemini' | '' }
interface View { on: boolean; error: string; locale: string; languages: { code: string; name: string; missing: number }[]; texts: Text[] }

const BY = { you: 'Your wording', store: 'Comes with the store', gemini: 'Translated by Gemini', '': 'Not translated yet: shown in English' };

/** Every text of the store in one language, to read and to correct. */
export default function Translations() {
  const [view, setView] = useState<View | null>(null);
  const [lang, setLang] = useState('de');
  const [find, setFind] = useState('');
  const [edit, setEdit] = useState<{ source: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback((l: string) => {
    fetch(`/api/admin/translations?lang=${l}`).then(async (r) => (r.ok ? setView(await r.json()) : setNote({ ok: false, text: 'The texts could not be read. Reload the page.' }))).catch(() => setNote({ ok: false, text: 'No connection. Reload the page.' }));
  }, []);
  useEffect(() => load(lang), [lang, load]);

  const save = async (source: string, text: string) => {
    setBusy(true);
    try {
      const r = await fetch('/api/admin/translations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, source, text }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setView(d);
      setEdit(null);
      setNote({ ok: true, text: 'Saved. The store shows it within half a minute.' });
    } catch (e) {
      setNote({ ok: false, text: (e instanceof Error && e.message) || 'That did not work. Try again.' });
    }
    setBusy(false);
  };

  if (!view) return note ? <p role="alert" className="text-sm text-red-300">{note.text}</p> : <p className="flex items-center gap-2 text-sm text-text-secondary"><FaSpinner className="animate-spin" aria-hidden /> Reading the texts…</p>;
  const want = find.trim().toLowerCase();
  const shown = view.texts.filter((t) => !want || `${t.source} ${t.text}`.toLowerCase().includes(want));
  const missing = view.languages.reduce((n, l) => n + l.missing, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="heading-xl">Translations</h1>
        <p className="text-sm text-text-secondary">The store opens in the language of the visitor’s device. New texts are translated by themselves with Google Gemini{view.on ? '' : ', but that is switched off or the key is missing: see Settings, Google Gemini'}. {missing ? `${missing} texts are waiting.` : 'Everything is translated.'}</p>
        {view.error && <p className="text-sm text-red-300">{view.error}</p>}
      </div>
      <section className="card-dark space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">Language
            <select id="tr-lang" className="input mt-1 min-h-[44px]" value={lang} onChange={(e) => { setLang(e.target.value); setEdit(null); setNote(null); }}>
              {view.languages.map((l) => <option key={l.code} value={l.code}>{l.name}{l.missing ? ` (${l.missing} missing)` : ''}</option>)}
            </select>
          </label>
          <label className="block text-sm">Find a text
            <input id="tr-find" type="search" className="input mt-1 min-h-[44px]" value={find} onChange={(e) => setFind(e.target.value)} />
          </label>
        </div>
        <p role="status" className={`text-sm ${note?.ok ? 'text-emerald-300' : 'text-red-300'}`}>{note?.text}</p>
        <ul className="divide-y divide-dark-border">
          {shown.map((t) => (
            <li key={t.source} className="grid gap-2 py-3 text-sm md:grid-cols-2 md:gap-6">
              <p className="text-text-secondary">{t.source}</p>
              {edit?.source === t.source ? (
                <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); save(t.source, edit.text); }}>
                  <textarea className="input" rows={3} lang={lang} dir="auto" aria-label={`Translation of: ${t.source}`} autoFocus value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className="btn-primary" disabled={busy || !edit.text.trim()}>Save</button>
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                    {t.by === 'you' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(t.source, '')}>Take back my wording</button>}
                  </div>
                </form>
              ) : (
                <div>
                  <p className="text-text-primary" lang={lang} dir="auto">{t.text || '–'}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-text-muted">{BY[t.by]} <button type="button" className="min-h-8 underline text-text-primary" onClick={() => { setEdit({ source: t.source, text: t.text }); setNote(null); }}>Change</button></p>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!shown.length && <p className="text-sm text-text-muted">No text matches.</p>}
      </section>
    </div>
  );
}
