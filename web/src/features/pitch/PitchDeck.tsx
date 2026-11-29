import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../styles/pitch.css';
import { SLIDES } from './slides';

const W = 1280;
const H = 720;
const BAR = 56; // control bar height (px)

function fromHash(total: number) {
  const n = Number.parseInt(window.location.hash.replace('#', ''), 10);
  return Number.isFinite(n) && n >= 1 && n <= total ? n - 1 : 0;
}

/**
 * The finale pitch: ten slides on one 1280×720 canvas scaled to the screen (fits 16:9 projectors and
 * short laptop screens, sized from width and height), and a stacked, scrolling layout on phones.
 * ←/→, Space, PageUp/PageDown, Home/End, swipe or tap to move; N toggles speaker notes; F fullscreen.
 * The slide number lives in the URL hash (#3) so anyone can open a given slide.
 */
export function PitchDeckPage() {
  const total = SLIDES.length;
  const [i, setI] = useState(() => fromHash(total));
  const [notes, setNotes] = useState(false);
  const [phone, setPhone] = useState(false);
  const [scale, setScale] = useState(1);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const live = useRef<HTMLParagraphElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const go = useCallback((n: number) => setI(() => Math.max(0, Math.min(total - 1, n))), [total]);
  const next = useCallback(() => setI((v) => Math.min(total - 1, v + 1)), [total]);
  const prev = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  useEffect(() => {
    document.title = `${SLIDES[i].title} · Paisa Wapas pitch`;
    const want = `#${i + 1}`;
    if (window.location.hash !== want) history.replaceState(null, '', want);
    root.current?.scrollTo({ top: 0 });
  }, [i]);

  useEffect(() => {
    const onHash = () => setI(fromHash(total));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [total]);

  useLayoutEffect(() => {
    const fit = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isPhone = w < 760 || w / h < 0.95;
      setPhone(isPhone);
      setScale(Math.min(w / W, (h - BAR) / H));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key;
      if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) {
        e.preventDefault();
        next();
      } else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey)) {
        e.preventDefault();
        prev();
      } else if (k === 'Home') {
        e.preventDefault();
        go(0);
      } else if (k === 'End') {
        e.preventDefault();
        go(total - 1);
      } else if (k === 'n' || k === 'N') {
        setNotes((v) => !v);
      } else if (k === 'f' || k === 'F') {
        fullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, go, total, fullscreen]);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      if (dx < 0) next();
      else prev();
    }
  };
  // a tap on the slide (not on a link or button, not a text selection) moves forward on wide screens
  const onClick = (e: React.MouseEvent) => {
    if (phone) return;
    const el = e.target as HTMLElement;
    if (el.closest('a, button, figure')) return;
    if (window.getSelection()?.toString()) return;
    const x = e.clientX / window.innerWidth;
    if (x < 0.2) prev();
    else next();
  };

  const s = SLIDES[i];
  const Body = s.Body;

  return (
    <div ref={root} className={`pd-root ${phone ? 'pd-phone' : 'pd-wide'}`}>
      <div className="pd-progress" aria-hidden="true">
        <span style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
      <main className="pd-viewport" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onClick={onClick}>
        <section
          key={s.id}
          className={`pd-slide pd-tone-${s.tone}`}
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${total}: ${s.title}`}
          style={phone ? undefined : ({ ['--s' as string]: scale } as React.CSSProperties)}
        >
          <div className="pd-sweep" aria-hidden="true" />
          <Body />
          <p className="pd-foot" aria-hidden="true">
            <span>Paisa Wapas</span>
            <span>
              {String(i + 1).padStart(2, '0')} / {total}
            </span>
          </p>
        </section>
      </main>
      {notes && (
        <aside className="pd-notes" aria-label="Speaker notes">
          <p className="pd-notes-k">Speaker notes · slide {i + 1}</p>
          <p>{s.notes}</p>
        </aside>
      )}
      <nav className="pd-nav" aria-label="Slides">
        <button type="button" className="pd-btn" onClick={prev} disabled={i === 0} aria-label="Previous slide">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3L5 8l5 5" />
          </svg>
        </button>
        <ol className="pd-dots">
          {SLIDES.map((x, k) => (
            <li key={x.id}>
              <button type="button" className="pd-dot" aria-label={`Slide ${k + 1}: ${x.title}`} aria-current={k === i ? 'step' : undefined} onClick={() => go(k)} />
            </li>
          ))}
        </ol>
        <span className="pd-count">
          {i + 1} / {total}
        </span>
        <button type="button" className="pd-btn" onClick={next} disabled={i === total - 1} aria-label="Next slide">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3l5 5-5 5" />
          </svg>
        </button>
        <button type="button" className="pd-btn pd-btn-text" onClick={() => setNotes((v) => !v)} aria-pressed={notes}>
          Notes
        </button>
        <button type="button" className="pd-btn pd-btn-text pd-hide-phone" onClick={fullscreen}>
          Full screen
        </button>
      </nav>
      <p ref={live} className="pd-sr" aria-live="polite">
        Slide {i + 1} of {total}: {s.title}
      </p>
    </div>
  );
}
