import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

export function useResource<T>(load: (() => Promise<T>) | null, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const reload = useCallback(async () => {
    const fn = loadRef.current;
    if (!fn) return;
    const mine = ++seq.current;
    try {
      const out = await fn();
      if (mine === seq.current) {
        setData(out);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof ApiError ? e : new ApiError('UNKNOWN', 0, String(e)));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setLoading(true);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading, reload, setData };
}

/**
 * Server-sent change events for a run; falls back to polling if the stream drops.
 * On the public link the server has no long-lived streams (204), so pages poll: every 1.5 s while the tab
 * is visible (a phone payment shows up on the merchant screen quickly), paused while it is hidden, and
 * refreshed at once when the tab comes back.
 */
const POLL_MS = 1500;
export function useRunStream(runId: string | null | undefined, onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!runId) return;
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let polling = false;
    const tick = () => {
      if (document.visibilityState !== 'hidden') cb.current();
    };
    const startPoll = () => {
      polling = true;
      if (!poll) poll = setInterval(tick, POLL_MS);
    };
    const stopPoll = () => {
      polling = false;
      if (poll) {
        clearInterval(poll);
        poll = null;
      }
    };
    const onVisible = () => {
      if (polling && document.visibilityState === 'visible') cb.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    try {
      es = new EventSource(`/api/runs/${runId}/stream`);
      es.addEventListener('change', () => cb.current());
      es.onerror = () => startPoll();
      es.onopen = () => stopPoll();
    } catch {
      startPoll();
    }
    return () => {
      es?.close();
      stopPoll();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [runId]);
}

/** Moves focus to the page/step heading when `key` changes (route changes and step changes). */
export function useFocusHeading<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: false });
  }, [key]);
  return ref;
}

export function safeStorage() {
  return {
    get(k: string): string | null {
      try {
        return window.localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set(k: string, v: string) {
      try {
        window.localStorage.setItem(k, v);
      } catch {
        /* storage unavailable: keep working without it */
      }
    },
  };
}

/** Money count-up (600 ms, ease-out). With reduced motion the new value shows at once. */
export function useCountUp(target: number, ms = 600) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || from.current === target) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      // rAF timestamps can be slightly earlier than performance.now(): clamp so the value never undershoots
      const k = Math.max(0, Math.min(1, (now - start) / ms));
      const eased = 1 - Math.pow(1 - k, 3);
      setValue(Math.max(0, Math.round((a + (target - a) * eased) / 100) * 100));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}
