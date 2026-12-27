'use client';

import { useEffect, useRef, useState } from 'react';
import { FaSpinner } from 'react-icons/fa';
import HeroPictures, { type HeroView } from './HeroPictures';

interface Place { code: string; name: string; popular: boolean; href: string }
interface Picture { id: string; place: string; shown: boolean; url: string; createdAt: string }
interface View { ready: boolean; model: string; today: number; most: number; places: Place[]; pictures: Picture[]; hero: HeroView }

/** Pictures for the destinations' pages: choose places, let Gemini make them, look, approve. */
export default function Pictures() {
  const [view, setView] = useState<View | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [wishes, setWishes] = useState('');
  const [search, setSearch] = useState('');
  const [running, setRunning] = useState<{ name: string; at: number; of: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [heroBusy, setHeroBusy] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [heroNote, setHeroNote] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = useRef(false);

  useEffect(() => {
    fetch('/api/admin/pictures').then(async (r) => (r.ok ? setView(await r.json()) : setNote({ ok: false, text: 'The pictures could not be read. Reload the page.' }))).catch(() => setNote({ ok: false, text: 'No connection. Reload the page.' }));
  }, []);

  const refused = useRef(false); // the last request: refused by Google's filter, so the next place may work

  const send = async (body: object, upload?: { to: string; file: File }): Promise<string> => {
    refused.current = false;
    try {
      const r = upload
        ? await fetch(`/api/admin/pictures?${upload.to}`, { method: 'POST', headers: { 'Content-Type': upload.file.type || 'application/octet-stream' }, body: upload.file })
        : await fetch('/api/admin/pictures', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) {
        refused.current = !!d.refused;
        if (typeof d.today === 'number') setView((v) => v && { ...v, today: d.today });
        return d.error || 'That did not work.';
      }
      setView(d);
      return '';
    } catch {
      return 'No answer from the server. Reload the page to see what is there.';
    }
  };

  // One after the other. A picture Google's filter refuses is passed over; any other
  // problem (key, billing, limit) stops the rest. Those not made stay chosen.
  const make = async () => {
    const list = view!.places.filter((p) => chosen.includes(p.code));
    stop.current = false;
    setNote(null);
    let done = 0;
    let error = '';
    const passed: string[] = [];
    for (const p of list) {
      if (stop.current) break;
      setRunning({ name: p.name, at: done + 1, of: list.length });
      error = await send({ action: 'make', place: p.code, wishes });
      if (error && refused.current) { passed.push(p.name); error = ''; continue; }
      if (error) { error = `${p.name}: ${error}`; break; }
      done++;
      setChosen((c) => c.filter((x) => x !== p.code));
    }
    setRunning(null);
    const made = `${done} ${done === 1 ? 'picture' : 'pictures'} made.`;
    if (passed.length) error = `Google refused ${passed.join(', ')}: change the wishes, or try once more. ${error}`.trim();
    setNote(error ? { ok: false, text: `${done ? `${made} ` : ''}${error}` } : { ok: true, text: `${made} Look at ${done === 1 ? 'it' : 'them'} below and press “Show in the store”.` });
  };

  const act = async (action: string, p: Picture, name: string) => {
    if (action === 'delete' && !window.confirm(`Delete this picture of ${name}? Making a new one costs money again.`)) return;
    setBusy(true);
    const error = await send({ action, id: p.id });
    setBusy(false);
    setNote(error ? { ok: false, text: error } : { ok: true, text: { show: `The picture is on the page of ${name}.`, hide: `The page of ${name} has no picture now.`, delete: 'Deleted.' }[action]! });
  };

  const heroSend = async (body: { id?: string }, said: string, upload?: { to: string; file: File }) => {
    setBusy(true);
    setHeroBusy(body.id || '');
    const error = await send(body, upload);
    setBusy(false);
    setHeroBusy('');
    setHeroNote(error ? { ok: false, text: error } : { ok: true, text: said });
  };

  if (!view) return note ? <p role="alert" className="text-sm text-red-300">{note.text}</p> : <p className="flex items-center gap-2 text-sm text-text-secondary"><FaSpinner className="animate-spin" aria-hidden /> Reading the pictures…</p>;

  const has = (code: string) => view.pictures.some((p) => p.place === code);
  const nameOf = (code: string) => view.places.find((p) => p.code === code)?.name || code;
  const missing = view.places.filter((p) => !has(p.code));
  const want = search.trim().toLowerCase();
  const listed = view.places.filter((p) => p.name.toLowerCase().includes(want));
  const waiting = view.pictures.filter((p) => !p.shown);
  const locked = !!running || busy;

  const Card = ({ p }: { p: Picture }) => {
    const name = nameOf(p.place);
    const page = view.places.find((x) => x.code === p.place)?.href;
    return (
      <li className="overflow-hidden rounded border border-dark-border">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.url} alt={`Picture of ${name}`} width={1376} height={768} loading="lazy" className="block h-auto w-full" />
        <div className="space-y-2 p-3">
          <p className="text-sm text-text-primary">{name}</p>
          <div className="flex flex-wrap gap-2">
            {p.shown
              ? <><button type="button" className="btn-secondary" disabled={locked} onClick={() => act('hide', p, name)}>Take off the page</button>{page && <a className="btn-secondary" href={page} target="_blank" rel="noreferrer">See the page</a>}</>
              : <><button type="button" className="btn-primary" disabled={locked} onClick={() => act('show', p, name)}>Show in the store</button><button type="button" className="btn-secondary" disabled={locked} onClick={() => act('delete', p, name)}>Delete</button></>}
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="heading-xl">Pictures</h1>
        <p className="text-sm text-text-secondary">Google’s Nano Banana draws them. Check that a place looks right: these pictures are invented, and the store says they are made with AI.</p>
      </div>
      {!view.ready && <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">Add your Gemini API key first: <a className="underline text-text-primary" href="/admin/settings#gemini">Settings, Google Gemini</a>.</p>}

      <HeroPictures hero={view.hero} locked={locked} busy={heroBusy} note={heroNote} send={heroSend} />

      <section className="card-dark space-y-4">
        <h2 className="heading-md">Pictures for destinations</h2>
        <p className="text-sm text-text-secondary">One for the top of a destination’s own page. Nothing is there until you approve it.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary" disabled={locked} onClick={() => setChosen(missing.filter((p) => p.popular).map((p) => p.code))}>Popular without a picture ({missing.filter((p) => p.popular).length})</button>
          <button type="button" className="btn-secondary" disabled={locked} onClick={() => setChosen(missing.map((p) => p.code))}>All without a picture ({missing.length})</button>
          <button type="button" className="btn-secondary" disabled={locked || !chosen.length} onClick={() => setChosen([])}>Choose none</button>
        </div>
        <div>
          <label className="mb-1 block text-sm" htmlFor="pic-search">Find a destination</label>
          <input id="pic-search" className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <fieldset className="grid max-h-64 gap-x-4 overflow-y-auto rounded border border-dark-border p-3 sm:grid-cols-2 lg:grid-cols-3" disabled={locked}>
          <legend className="sr-only">Destinations</legend>
          {listed.map((p) => (
            <label key={p.code} className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={chosen.includes(p.code)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.code] : c.filter((x) => x !== p.code)))} />
              <span>{p.name}{has(p.code) && <span className="text-text-muted"> (has one)</span>}</span>
            </label>
          ))}
          {!listed.length && <p className="text-sm text-text-muted">{view.places.length ? 'No destination matches.' : 'No destination is on sale yet.'}</p>}
        </fieldset>
        <div>
          <label className="mb-1 block text-sm" htmlFor="pic-wishes">Your wishes (optional, for all the chosen ones)</label>
          <input id="pic-wishes" className="input" value={wishes} maxLength={300} onChange={(e) => setWishes(e.target.value)} placeholder="For example: a beach in the evening" disabled={locked} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" disabled={locked || !view.ready || !chosen.length} onClick={make}>
            {running && <FaSpinner className="animate-spin" aria-hidden />} {running ? `Making ${running.at} of ${running.of}: ${running.name}` : `Make ${chosen.length} ${chosen.length === 1 ? 'picture' : 'pictures'}`}
          </button>
          {running && <button type="button" className="btn-secondary" onClick={() => { stop.current = true; }}>Stop after this one</button>}
          <p className="text-xs text-text-muted">Google charges your account for each picture: see its <a className="underline" href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noreferrer">prices</a>. Asked for today: {view.today} of at most {view.most}. Keep this page open while it works.</p>
        </div>
        <p role="status" className={`text-sm ${note?.ok ? 'text-emerald-300' : 'text-red-300'}`}>{note?.text}</p>
      </section>

      <section className="card-dark space-y-4">
        <h2 className="heading-md">Waiting for you ({waiting.length})</h2>
        {waiting.length ? <ul className="grid gap-4 sm:grid-cols-2">{waiting.map((p) => <Card key={p.id} p={p} />)}</ul> : <p className="text-sm text-text-muted">Nothing to approve.</p>}
      </section>
      <section className="card-dark space-y-4">
        <h2 className="heading-md">In the store ({view.pictures.length - waiting.length})</h2>
        <ul className="grid gap-4 sm:grid-cols-2">{view.pictures.filter((p) => p.shown).map((p) => <Card key={p.id} p={p} />)}</ul>
      </section>
    </div>
  );
}
