import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

export const LIVE_URL = 'https://paisa-wapas.vercel.app';
export const REPO_URL = 'https://github.com/Mehulkarotra098/paisa-wapas';

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const inr = new Intl.NumberFormat('en-IN');

/** Counts up from 0 when the slide mounts. Reduced motion: a short, calm count (not removed). */
export function Num({ value, prefix = '₹', suffix = '', decimals = 0, delay = 0 }: { value: number; prefix?: string; suffix?: string; decimals?: number; delay?: number }) {
  const [v, setV] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    const dur = reduceMotion() ? 450 : 1100;
    let start = 0;
    const t0 = window.setTimeout(() => {
      const step = (ts: number) => {
        if (!start) start = ts;
        const k = Math.min(1, Math.max(0, (ts - start) / dur));
        const eased = 1 - Math.pow(1 - k, 3);
        setV(value * eased);
        if (k < 1) raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    }, delay);
    return () => {
      window.clearTimeout(t0);
      cancelAnimationFrame(raf.current);
    };
  }, [value, delay]);
  const shown = decimals ? v.toFixed(decimals) : inr.format(Math.round(v));
  return (
    <span className="pd-num" aria-label={`${prefix}${decimals ? value.toFixed(decimals) : inr.format(value)}${suffix}`}>
      <span aria-hidden="true">
        {prefix}
        {shown}
        {suffix}
      </span>
    </span>
  );
}

export function Qr({ url, label, size = 132 }: { url: string; label: string; size?: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#061633', light: '#FFFFFF' } })
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [url]);
  return (
    <figure className="pd-qr" style={{ width: size }}>
      <div className="pd-qr-code" role="img" aria-label={`QR code: ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption>
        {label.split('|').map((l) => (
          <span key={l}>{l}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Status mark that reads without colour: a shape plus words. */
export function Status({ kind, children }: { kind: 'done' | 'sent' | 'check' | 'hold' | 'no'; children: React.ReactNode }) {
  const glyph = {
    done: <path d="M3.5 8.5l3 3 6-7" />,
    sent: <path d="M2.5 8h9M8.5 4.5L12 8l-3.5 3.5" />,
    check: (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M8 5v3.5M8 10.6v.2" />
      </>
    ),
    hold: (
      <>
        <rect x="4" y="3.5" width="2.6" height="9" rx="0.6" />
        <rect x="9.4" y="3.5" width="2.6" height="9" rx="0.6" />
      </>
    ),
    no: <path d="M4 4l8 8M12 4l-8 8" />,
  }[kind];
  return (
    <span className={`pd-status pd-status-${kind}`}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {glyph}
      </svg>
      {children}
    </span>
  );
}

/** Small entrance wrapper: children rise in with a per-item delay (ms). */
export function In({ d = 0, as: Tag = 'div', className = '', children }: { d?: number; as?: 'div' | 'li' | 'p' | 'h2' | 'section'; className?: string; children: React.ReactNode }) {
  return (
    <Tag className={`pd-in ${className}`} style={{ ['--d' as string]: `${d}ms` }}>
      {children}
    </Tag>
  );
}
