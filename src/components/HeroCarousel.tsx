'use client';

import { useEffect, useState } from 'react';
import { MdChevronLeft, MdChevronRight, MdPause, MdPlayArrow } from 'react-icons/md';
import { useLocale } from '@/components/LocaleProvider';

export interface Slide { src: string; href: string; name: string; from: string; /** A square drawing: shown whole at the side, over a blurred copy of itself. */ square: boolean }

const EACH_MS = 6000;

/**
 * The front page's pictures, one after the other behind the heading. They stand
 * still for people who asked their device for less motion, while the pointer or
 * the keyboard is on them, and after a press on the pause button.
 */
export default function HeroCarousel({ slides, children }: { slides: Slide[]; children: React.ReactNode }) {
  const { t } = useLocale();
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState(1); // how many pictures have been fetched: the next one only shortly before its turn
  const [on, setOn] = useState(false);
  const [held, setHeld] = useState(false);
  const many = slides.length > 1;

  useEffect(() => { setOn(!window.matchMedia('(prefers-reduced-motion: reduce)').matches); setSeen(2); }, []);
  useEffect(() => {
    if (!on || held || !many) return;
    const timer = setInterval(() => { if (!document.hidden) go(1); }, EACH_MS);
    return () => clearInterval(timer);
  });

  const go = (by: number) => {
    const next = (at + by + slides.length) % slides.length;
    setAt(next);
    setSeen((n) => Math.max(n, by < 0 && next > at ? slides.length : next + 2));
  };
  const now = slides[at];

  return (
    <section className="rh-hero" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="rh-hero-pics" aria-hidden="true">
        {slides.slice(0, seen).map((s, i) => (
          <div key={s.src} className={`${s.square ? 'is-square' : ''} ${i === at ? 'is-on' : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.square && <img className="rh-hero-blur" src={`${s.src}?s=1`} alt="" />}
            <picture>
              <source media="(max-width: 700px)" srcSet={`${s.src}?s=1`} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.src} alt="" fetchPriority={i ? 'low' : 'high'} />
            </picture>
          </div>
        ))}
      </div>
      <div className="rh-wrap">
        {children}
        <div className="rh-hero-bar">
          {now.href ? <a className="rh-hero-place" href={now.href}>{now.name} <small>{now.from}</small></a> : <span />}
          <span className="rh-hero-ai">{t('Picture made with AI')}</span>
          {many && (
            <span className="rh-hero-nav">
              <button type="button" onClick={() => go(-1)} aria-label={t('Previous picture')}><MdChevronLeft aria-hidden="true" /></button>
              <button type="button" onClick={() => setOn(!on)} aria-label={on ? t('Stop the pictures') : t('Start the pictures')}>{on ? <MdPause aria-hidden="true" /> : <MdPlayArrow aria-hidden="true" />}</button>
              <button type="button" onClick={() => go(1)} aria-label={t('Next picture')}><MdChevronRight aria-hidden="true" /></button>
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
