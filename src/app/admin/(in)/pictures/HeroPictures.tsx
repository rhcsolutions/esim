'use client';

import { FaSpinner } from 'react-icons/fa';

export interface HeroSet { key: string; name: string; live: boolean; done: boolean; error: string; pictures: { id: string; slot: number; shown: boolean; url: string; what: string }[] }
export interface HeroView { on: boolean; base: HeroSet; events: (HeroSet & { id: string; on: boolean; day: string; from: string; until: string; due: boolean })[] }

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The front page's pictures: what is up, what comes when, and taking one off or having it made again. */
export default function HeroPictures({ hero, locked, busy, send }: { hero: HeroView; locked: boolean; busy: string; send: (body: object, said: string) => void }) {
  const Set = ({ s, when }: { s: HeroSet; when: string }) => (
    <div className="space-y-3 border-t border-dark-border pt-4">
      <h3 className="font-medium text-text-primary">{s.name} {s.live && <span className="ml-2 text-xs text-emerald-300">on the front page now</span>}</h3>
      <p className="text-sm text-text-secondary">{when}{!s.done && s.pictures.length > 0 && ` ${s.pictures.length} of 10 made so far; they are shown when all are there.`}</p>
      {s.error && <p className="text-sm text-red-300">{s.error} It is tried again by itself.</p>}
      {s.pictures.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {s.pictures.map((p) => (
            <li key={p.id} className="overflow-hidden rounded border border-dark-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${p.url}?s=1`} alt={p.what} width={960} height={536} loading="lazy" className={`block h-auto w-full ${p.shown ? '' : 'opacity-40'}`} />
              <div className="space-y-2 p-3">
                <p className="text-xs text-text-muted">{p.what}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" disabled={locked} onClick={() => send({ action: p.shown ? 'hero-hide' : 'hero-show', id: p.id }, p.shown ? 'The picture is off the front page.' : 'The picture is back.')}>{p.shown ? 'Take off' : 'Put back'}</button>
                  <button type="button" className="btn-secondary" disabled={locked || !hero.on} onClick={() => { if (window.confirm('Make this picture again? Google charges for one picture, and this one is replaced.')) send({ action: 'hero-again', id: p.id }, 'A new picture is there.'); }}>{busy === p.id && <FaSpinner className="animate-spin" aria-hidden />} Make again</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <section className="card-dark space-y-4" id="hero">
      <div>
        <h2 className="heading-md">Front page</h2>
        <p className="text-sm text-text-secondary">Ten pictures that always fit, and ten new ones a month before each event below. They are made one a minute and go up by themselves; you get a message each time.{!hero.on && ' Switched off at the moment, or the Gemini key is missing: see Settings, Google Gemini.'}</p>
      </div>
      <Set s={hero.base} when="Shown whenever there is no event." />
      {hero.events.map((e) => (
        <div key={e.id} className="space-y-2">
          <Set s={e} when={!e.on ? 'Switched off.' : e.due ? `Shown until ${day(e.until)}.` : `Made on ${day(e.from)}, for ${day(e.day)}. Shown until ${day(e.until)}.`} />
          <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={e.on} disabled={locked} onChange={(x) => send({ action: 'hero-event', id: e.id, on: x.target.checked }, 'Saved.')} /> Own pictures for this event</label>
        </div>
      ))}
    </section>
  );
}
