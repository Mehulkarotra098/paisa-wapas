import { forwardRef, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatINR, spokenINR } from '../../../shared/money';
import { useI18n, type Locale } from '../lib/i18n';
import type { ApiError } from '../lib/api';
import type { Key } from '../locales/en';

/* ---------------- icons (inline, decorative unless labelled) ---------------- */
const paths: Record<string, ReactNode> = {
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.7 2.7L16.2 9.5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5l9.5 16.5h-19z" />
      <path d="M12 10v4.2M12 17.2v.3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.8v.2" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  xCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  pause: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9v6M14 9v6" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M9.5 12h6M9.5 15.5h6" />
    </>
  ),
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  sparkle: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" />,
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  qr: (
    <>
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" />
      <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  store: (
    <>
      <path d="M4 9.5V20h16V9.5" />
      <path d="M3 9.5L5 4h14l2 5.5c0 1.4-1.1 2.5-2.5 2.5S16 10.9 16 9.5c0 1.4-1.1 2.5-2.5 2.5S11 10.9 11 9.5c0 1.4-1.1 2.5-2.5 2.5S6 10.9 6 9.5c0 1.4-1.1 2.5-2.5 2.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  bike: (
    <>
      <circle cx="6" cy="16.5" r="3.5" />
      <circle cx="18" cy="16.5" r="3.5" />
      <path d="M6 16.5l3.5-7h5l3.5 7M9.5 9.5L8 6.5H5.5M14.5 9.5l-2 7" />
    </>
  ),
  bank: (
    <>
      <path d="M3.5 9.5L12 4.5l8.5 5" />
      <path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 20h17" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5l7.5 3v5.2c0 4.4-3.1 7.6-7.5 8.8-4.4-1.2-7.5-4.4-7.5-8.8V6.5z" />
      <path d="M8.8 12.2l2.3 2.3 4.2-4.4" />
    </>
  ),
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4.2h-4.2" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  badgeCheck: (
    <>
      <path d="M12 2.8l2.3 1.7 2.8-.2.9 2.7 2.3 1.6-.9 2.7.9 2.7-2.3 1.6-.9 2.7-2.8-.2L12 21.2l-2.3-1.7-2.8.2-.9-2.7-2.3-1.6.9-2.7-.9-2.7 2.3-1.6.9-2.7 2.8.2z" />
      <path d="M8.6 12.2l2.3 2.3 4.5-4.6" />
    </>
  ),
};
export type IconName = keyof typeof paths;
export function Icon({ name, label, size = 20 }: { name: IconName; label?: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="11" fill="#C9A227" />
      <path d="M13 12.5h14M13 17.5h14M17.5 12.5c4.8 0 7 2.1 7 5s-2.2 5-7 5h-3l8.5 7" fill="none" stroke="#001A40" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M31.5 26.5a12 12 0 0 1-4 4.6" fill="none" stroke="#001A40" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M26 33l1.6-2.1-2.5-.7" fill="none" stroke="#001A40" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ---------------- money ---------------- */
export function Money({ paise, className = '', strong = false }: { paise: number; className?: string; strong?: boolean }) {
  const text = formatINR(paise);
  const Tag = strong ? 'strong' : 'span';
  return (
    <Tag className={`money ${className}`}>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{spokenINR(paise)}</span>
    </Tag>
  );
}
export const inr = formatINR;

/* ---------------- status ---------------- */
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
const toneIcon: Record<Tone, IconName> = { ok: 'checkCircle', warn: 'pause', bad: 'xCircle', info: 'info', neutral: 'clock' };
export function Badge({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: IconName }) {
  return (
    <span className={`badge badge-${tone}`}>
      <Icon name={icon ?? toneIcon[tone]} size={14} />
      {children}
    </span>
  );
}

export function Notice({ tone, title, children, live = false, icon }: { tone: Tone; title?: ReactNode; children?: ReactNode; live?: boolean; icon?: IconName }) {
  const ic: IconName = icon ?? (tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'alert' : tone === 'bad' ? 'xCircle' : 'info');
  return (
    <div className={`notice notice-${tone === 'neutral' ? 'info' : tone}`} role={live ? 'status' : undefined}>
      <Icon name={ic} size={22} />
      <div className="notice-body">
        {title && <strong>{title}</strong>}
        {children}
      </div>
    </div>
  );
}

/** Rules checked · Explanation (template) · Awaiting your review */
export function Explanation({ reasonCode, params, path = 'template', evidenceIds = [], awaiting = false }: { reasonCode: string; params: Record<string, number | string>; path?: string; evidenceIds?: string[]; awaiting?: boolean }) {
  const { t, has } = useI18n();
  const key = `explain.${reasonCode}`;
  const text = has(key) ? t(key, params) : '';
  if (!text) return null;
  return (
    <div className="panel panel-tight panel-evidence explain">
      <p>{text}</p>
      <div className="explain-tags">
        <Badge tone="ok" icon="check">
          {t('explain.rulesChecked')}
        </Badge>
        <Badge tone="info" icon="doc">
          {path === 'template' ? t('explain.pathTemplate') : t('explain.pathLive')}
        </Badge>
        {awaiting && <Badge tone="warn">{t('explain.awaiting')}</Badge>}
      </div>
      {evidenceIds.length > 0 && (
        <p className="small muted">
          {t('explain.evidence')} <span className="num">{evidenceIds.slice(0, 4).join(', ')}</span>
          {evidenceIds.length > 4 ? ` +${evidenceIds.length - 4}` : ''}
        </p>
      )}
    </div>
  );
}

/* ---------------- dialog (native, focus trapped, Escape closes, focus returns) ---------------- */
export function Sheet({ open, onClose, title, children, id }: { open: boolean; onClose: () => void; title: string; children: ReactNode; id: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement;
      d.showModal();
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClosed = () => {
      onClose();
      returnTo.current?.focus?.();
    };
    d.addEventListener('close', onClosed);
    return () => d.removeEventListener('close', onClosed);
  }, [onClose]);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={`${id}-title`}>
      {open && (
        <div className="sheet-inner">
          <div className="sheet-head">
            <h2 id={`${id}-title`} tabIndex={-1} data-autofocus>
              {title}
            </h2>
            <button type="button" className="icon-btn" onClick={() => ref.current?.close()} aria-label={t('common.close')}>
              <Icon name="x" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/* ---------------- states ---------------- */
export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="row muted" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}

export function errorText(t: (k: Key, p?: Record<string, unknown>) => string, has: (k: string) => k is Key, e: ApiError) {
  const key = `err.${e.code}`;
  return has(key) ? t(key) : e.message;
}

export function ErrorState({ error, onRetry, homeLink = true }: { error: ApiError; onRetry?: () => void; homeLink?: boolean }) {
  const { t, has } = useI18n();
  return (
    <div className="stack" role="alert">
      <Notice tone="bad" title={t('common.problem')}>
        <p>{errorText(t, has, error)}</p>
      </Notice>
      <div className="row">
        {onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            {t('common.tryAgain')}
          </button>
        )}
        {homeLink && (
          <Link to="/" className="btn btn-quiet btn-sm">
            {t('common.backHome')}
          </Link>
        )}
      </div>
    </div>
  );
}

export function InlineError({ error }: { error: ApiError | null }) {
  const { t, has } = useI18n();
  if (!error) return null;
  return (
    <div role="alert">
      <Notice tone={error.code === 'QUOTE_STALE' || error.code === 'DRAFT_STALE' || error.code === 'CASE_STALE' ? 'warn' : 'bad'}>
        <p>{errorText(t, has, error)}</p>
      </Notice>
    </div>
  );
}

/* ---------------- shell ---------------- */
export function LangSwitch() {
  const { locale, setLocale, t } = useI18n();
  const opt = (l: Locale, label: string) => (
    <button type="button" aria-pressed={locale === l} onClick={() => setLocale(l)} lang={l === 'en' ? 'en' : 'hi-Latn'}>
      {label}
    </button>
  );
  return (
    <div className="lang-switch" role="group" aria-label={t('common.language')}>
      {opt('en', 'EN')}
      {opt('hi', 'Hinglish')}
    </div>
  );
}

/** The one honesty marker, like a payments dashboard in test mode: a small badge in the app bar. */
export function TestModeBadge() {
  const { t } = useI18n();
  return (
    <span className="test-badge" title={t('shell.testModeLong')}>
      <span className="test-dot" aria-hidden="true" />
      <span className="test-short">{t('shell.testMode')}</span>
      <span className="test-long">{t('shell.testModeLong').replace(t('shell.testMode'), '')}</span>
    </span>
  );
}

/** True when this page is shown inside a stage frame (phone frame or merchant panel). */
export const isEmbedded = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

export function AppShell({ module, persona, children, stage = false, right }: { module?: string; persona?: string; children: ReactNode; stage?: boolean; right?: ReactNode }) {
  const { t } = useI18n();
  if (isEmbedded) {
    // compact in-app bar: the stage around it already shows the brand, language switch and demo label
    return (
      <>
        <header className="appbar">
          <BrandMark size={28} />
          <span style={{ minWidth: 0 }}>
            <span className="appbar-title">{module ?? 'Paisa Wapas'}</span>
            {persona && <span className="appbar-sub">{persona}</span>}
          </span>
        </header>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
      </>
    );
  }
  return (
    <>
      <a href="#main" className="skip-link">
        {t('common.skip')}
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <BrandMark />
            <span style={{ minWidth: 0 }}>
              <span className="brand-name">
                Paisa Wapas{module ? <span className="brand-module"> · {module}</span> : null}
              </span>
              {persona && <span className="brand-sub">{persona}</span>}
            </span>
          </Link>
          <TestModeBadge />
          <span className="topbar-spacer" />
          {right}
          <LangSwitch />
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      {stage && <SiteFooter />}
    </>
  );
}

export function SiteFooter() {
  const { t } = useI18n();
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <BrandMark size={28} />
          <p>
            <strong>Paisa Wapas</strong>
            <span>{t('shell.footer')}</span>
          </p>
        </div>
        <p className="footer-honest">{t('shell.footerSynthetic')}</p>
        <nav className="footer-links" aria-label={t('landing.footerNav')}>
          <Link to="/">{t('landing.home')}</Link>
          <Link to="/demo/roadmap">{t('landing.roadmap')}</Link>
          <Link to="/demo">{t('landing.presenter')}</Link>
        </nav>
      </div>
    </footer>
  );
}

export const PageHeading = forwardRef<HTMLHeadingElement, { children: ReactNode; eyebrow?: ReactNode; sub?: ReactNode }>(function PageHeading({ children, eyebrow, sub }, ref) {
  return (
    <div className="page-head">
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h1 ref={ref} tabIndex={-1}>
        {children}
      </h1>
      {sub && <p className="muted">{sub}</p>}
    </div>
  );
});

export function SimulationNote() {
  const { t } = useI18n();
  return (
    <p className="small muted row" style={{ gap: 6 }}>
      <Icon name="lock" size={16} />
      {t('common.simulation')}
    </p>
  );
}

export function fmtDate(iso: string, locale: Locale) {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString(locale === 'en' ? 'en-IN' : 'en-IN', { day: 'numeric', month: 'short' });
}
export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
export function fmtDuration(ms: number | null) {
  if (ms === null) return '—';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}
