'use client';

import { useState } from 'react';
import { FaSpinner } from 'react-icons/fa';

interface Slot { slot: number; what: string; prompt: string; picture: { id: string; shown: boolean; url: string; own: boolean } | null }
export interface HeroSet { key: string; name: string; live: boolean; done: boolean; error: string; slots: Slot[] }
export interface HeroView { on: boolean; base: HeroSet; events: (HeroSet & { id: string; on: boolean; day: string; from: string; until: string; due: boolean })[] }
type Send = (body: { id?: string; action?: string; on?: boolean }, said: string, upload?: { to: string; file: File }) => void;

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** One place in a set: its picture or an empty frame, the description to paste into Gemini, and the upload. */
function SlotCard({ s, set, on, locked, busy, send }: { s: Slot; set: HeroSet; on: boolean; locked: boolean; busy: string; send: Send }) {
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  const p = s.picture;
  const me = `${set.key}/${s.slot}`;
  const working = busy === me || (!!p && busy === p.id);
  const field = `up-${set.key}-${s.slot}`;
  const copy = () => navigator.clipboard.writeText(s.prompt).then(() => { setCopied('yes'); setTimeout(() => setCopied(''), 2500); }, () => setCopied('no'));
  return (
    <li className="overflow-hidden rounded border border-dark-border">
      {p
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={`${p.url}?s=1`} alt={p.own ? 'Your own picture' : s.what} width={960} height={536} loading="lazy" className={`block aspect-video h-auto w-full bg-dark-bg ${p.own ? 'object-contain' : 'object-cover'} ${p.shown ? '' : 'opacity-40'}`} />
        : <div className="flex aspect-video items-center justify-center bg-dark-bg text-sm text-text-muted">No picture yet</div>}
      <div className="space-y-2 p-3">
        <p className="text-sm text-text-secondary">{s.slot + 1}. {p?.own ? 'Your own picture, without a destination' : s.what}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={copy}>{copied === 'yes' ? 'Copied' : 'Copy description'}</button>
          <label htmlFor={field} className={`${p ? 'btn-secondary' : 'btn-primary'} cursor-pointer focus-within:outline focus-within:outline-2 ${locked ? 'pointer-events-none opacity-50' : ''}`}>
            {working && <FaSpinner className="animate-spin" aria-hidden />} {p ? 'Replace' : 'Upload'}
            <input id={field} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={locked} aria-label={`${p ? 'Replace' : 'Upload'} picture ${s.slot + 1}: ${s.what}`} onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) send({ id: me }, `Picture ${s.slot + 1} of ${set.name} is saved.`, { to: new URLSearchParams({ set: set.key, slot: String(s.slot) }).toString(), file });
            }} />
          </label>
          {p && <button type="button" className="btn-secondary" disabled={locked} onClick={() => send({ action: p.shown ? 'hero-hide' : 'hero-show', id: p.id }, p.shown ? 'The picture is off the front page.' : 'The picture is back.')}>{p.shown ? 'Take off' : 'Put back'}</button>}
          {p && on && <button type="button" className="btn-secondary" disabled={locked} onClick={() => { if (window.confirm('Make this picture again? Google charges for one picture, and this one is replaced.')) send({ action: 'hero-again', id: p.id }, 'A new picture is there.'); }}>Make again</button>}
        </div>
        {copied === 'no' && <p className="select-all text-xs text-text-muted">{s.prompt}</p>}
      </div>
    </li>
  );
}

function SetBlock({ s, when, open, ...rest }: { s: HeroSet; when: string; open: boolean; on: boolean; locked: boolean; busy: string; send: Send }) {
  const have = s.slots.filter((x) => x.picture).length;
  return (
    <div className="space-y-3 border-t border-dark-border pt-4">
      <h3 className="font-medium text-text-primary">{s.name} {s.live && <span className="ml-2 text-xs text-emerald-300">on the front page now</span>}</h3>
      <p className="text-sm text-text-secondary">{when} {have} of 10 pictures are there.{!s.done && ' They go up when all ten are.'}</p>
      {s.error && <p className="text-sm text-red-300">{s.error} It is tried again by itself.</p>}
      {!s.done && have > 0 && <button type="button" className="btn-secondary" disabled={rest.locked} onClick={() => rest.send({ action: 'hero-set', id: s.key }, `${s.name} is ready as it is.`)}>Use {have === 1 ? 'this one' : `these ${have}`} without waiting for the rest</button>}
      <details open={open}>
        <summary className="min-h-9 cursor-pointer text-sm underline">The ten pictures</summary>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {s.slots.map((x) => <SlotCard key={x.slot} s={x} set={s} {...rest} />)}
        </ul>
      </details>
    </div>
  );
}

/** The front page's pictures: what is up, what comes when, and uploading, replacing or taking one off. */
export default function HeroPictures({ hero, locked, busy, note, send }: { hero: HeroView; locked: boolean; busy: string; note: { ok: boolean; text: string } | null; send: Send }) {
  const rest = { on: hero.on, locked, busy, send };
  return (
    <section className="card-dark space-y-4" id="hero">
      <div className="space-y-2">
        <h2 className="heading-md">Front page</h2>
        <p className="text-sm text-text-secondary">Ten pictures that always fit, and ten of their own for each event below, shown from a month before it. {hero.on ? 'Google makes what is missing by itself, one a minute, and charges for each; you get a message when a set is up.' : 'You make them: nothing is asked of Google by itself. You get a message a month before each event.'}</p>
        <p className="text-sm text-text-secondary">To add one yourself: press “Copy description”, paste it into the <a className="underline text-text-primary" href="https://gemini.google.com/app" target="_blank" rel="noreferrer">Gemini app</a>, download the picture in full size, and upload it here in the same place. A square picture counts as a drawing of your own: it is shown whole, at the side, without a link to a destination.</p>
      </div>
      {note && <p role="status" className={`fixed bottom-4 right-4 z-20 max-w-sm rounded border border-dark-border bg-dark-card p-3 text-sm shadow-lg ${note.ok ? 'text-emerald-300' : 'text-red-300'}`}>{note.text}</p>}
      <SetBlock s={hero.base} when="Shown whenever there is no event." open {...rest} />
      {hero.events.map((e) => (
        <div key={e.id} className="space-y-2">
          <SetBlock s={e} open={e.due && e.on} when={!e.on ? 'Switched off.' : e.due ? `Shown until ${day(e.until)}.` : `For ${day(e.day)}. Shown from ${day(e.from)} until ${day(e.until)}.`} {...rest} />
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={e.on} disabled={locked} onChange={(x) => send({ action: 'hero-event', id: e.id, on: x.target.checked }, 'Saved.')} /> Own pictures for this event</label>
        </div>
      ))}
    </section>
  );
}
