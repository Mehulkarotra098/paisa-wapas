import type { ReactNode } from 'react';
import { Icon, Money, type IconName, type Tone } from './ui';

/*
 * Shared building blocks for the product screens (BakiPay customer + merchant, AajKiKamai rider, JOD).
 * Presentation only: amounts always arrive from the server in paise; nothing here computes money.
 */

/* ---------------- people ---------------- */
export function initialsOf(name: string) {
  return name
    .replace(/\(.*?\)/g, '')
    .split(/[\s·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

export function Avatar({ name, size = 40, tone = 'navy' }: { name: string; size?: number; tone?: 'navy' | 'gold' | 'soft' }) {
  return (
    <span className={`avatar avatar-${tone}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {initialsOf(name) || <Icon name="store" size={Math.round(size * 0.45)} />}
    </span>
  );
}

export function VerifiedTick({ label }: { label: string }) {
  return (
    <span className="verified" title={label}>
      <Icon name="badgeCheck" size={16} label={label} />
    </span>
  );
}

/* ---------------- status chip (icon + text, never colour alone) ---------------- */
const chipIcon: Record<Tone, IconName> = { ok: 'checkCircle', warn: 'clock', bad: 'xCircle', info: 'info', neutral: 'pause' };
export function StatusChip({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: IconName }) {
  return (
    <span className={`chip chip-${tone}`}>
      <Icon name={icon ?? chipIcon[tone]} size={14} />
      <span>{children}</span>
    </span>
  );
}

/* ---------------- payment sheet ---------------- */
export function PaymentSheet({
  merchant,
  merchantSub,
  verifiedLabel,
  amountLabel,
  amountPaise,
  amountNote,
  method,
  children,
}: {
  merchant: string;
  merchantSub?: ReactNode;
  verifiedLabel?: string;
  amountLabel: ReactNode;
  amountPaise: number;
  amountNote?: ReactNode;
  method?: { icon?: IconName; label: ReactNode; detail?: ReactNode };
  children?: ReactNode;
}) {
  return (
    <section className="pay-sheet">
      <div className="pay-merchant">
        <Avatar name={merchant} size={44} />
        <div className="pay-merchant-text">
          <span className="pay-merchant-name">
            {merchant}
            {verifiedLabel && <VerifiedTick label={verifiedLabel} />}
          </span>
          {merchantSub && <span className="pay-merchant-sub">{merchantSub}</span>}
        </div>
      </div>
      <div className="pay-amount">
        <span className="pay-amount-label">{amountLabel}</span>
        <Money paise={amountPaise} className="pay-amount-value" strong />
        {amountNote && <span className="pay-amount-note">{amountNote}</span>}
      </div>
      {method && (
        <div className="pay-method">
          <span className="pay-method-icon" aria-hidden="true">
            <Icon name={method.icon ?? 'lock'} size={18} />
          </span>
          <span className="pay-method-text">
            <span className="pay-method-label">{method.label}</span>
            {method.detail && <span className="pay-method-detail">{method.detail}</span>}
          </span>
        </div>
      )}
      {children}
    </section>
  );
}

/** The bottom pay bar: one big action with the exact amount, and a line saying where it goes. */
export function PayBar({ label, onPay, busy = false, disabled = false, note }: { label: ReactNode; onPay: () => void; busy?: boolean; disabled?: boolean; note?: ReactNode }) {
  return (
    <div className="pay-bar">
      <button type="button" className="btn btn-primary btn-block btn-lg" onClick={onPay} disabled={disabled || busy} aria-busy={busy || undefined}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {label}
      </button>
      {note && <p className="pay-bar-note">{note}</p>}
    </div>
  );
}

/* ---------------- numbers as pictures ---------------- */
function Spark({ values, kind }: { values: number[]; kind: 'bars' | 'line' }) {
  const max = Math.max(1, ...values);
  if (kind === 'bars') {
    const w = 100 / values.length;
    return (
      <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {values.map((v, i) => {
          const h = Math.max(2, (v / max) * 30);
          return <rect key={i} x={i * w + w * 0.18} y={32 - h} width={w * 0.64} height={h} rx={1.5} className={i === values.length - 1 ? 'spark-now' : undefined} />;
        })}
      </svg>
    );
  }
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${30 - (v / max) * 26}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polyline points={pts} fill="none" strokeWidth={2.2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function KpiTile({
  label,
  paise,
  value,
  foot,
  trend,
  trendKind = 'bars',
  tone = 'plain',
  split,
}: {
  label: ReactNode;
  paise?: number;
  value?: ReactNode;
  foot?: ReactNode;
  trend?: number[];
  trendKind?: 'bars' | 'line';
  tone?: 'plain' | 'primary' | 'gold';
  /** how the number is made up, drawn as one stacked bar with a legend */
  split?: { label: ReactNode; paise: number }[];
}) {
  return (
    <div className={`kpi-tile kpi kpi-tile-${tone}`}>
      <span className="kpi-tile-label">{label}</span>
      <span className="kpi-tile-value">{paise !== undefined ? <Money paise={paise} strong /> : value}</span>
      {trend && trend.length > 1 && <Spark values={trend} kind={trendKind} />}
      {split && split.length > 0 && <SplitBar parts={split} />}
      {foot && <span className="kpi-tile-foot">{foot}</span>}
    </div>
  );
}

function SplitBar({ parts }: { parts: { label: ReactNode; paise: number }[] }) {
  const total = parts.reduce((n, x) => n + x.paise, 0) || 1;
  return (
    <div className="splitbar">
      <div className="splitbar-track" aria-hidden="true">
        {parts.map((x, i) => (
          <span key={i} className={`splitbar-seg splitbar-seg-${i}`} style={{ width: `${(x.paise / total) * 100}%` }} />
        ))}
      </div>
      <ul className="splitbar-legend">
        {parts.map((x, i) => (
          <li key={i}>
            <span className={`splitbar-key splitbar-seg-${i}`} aria-hidden="true" />
            {x.label} <Money paise={x.paise} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A quiet row of facts: "Expected ₹2,340 · Received ₹1,480 · Outstanding ₹860". */
export function StatStrip({ items, label }: { items: { label: ReactNode; paise?: number; value?: ReactNode; emphasis?: boolean }[]; label: string }) {
  return (
    <dl className="stat-strip" aria-label={label}>
      {items.map((x, i) => (
        <div key={i} className={x.emphasis ? 'stat stat-emph' : 'stat'}>
          <dt>{x.label}</dt>
          <dd>{x.paise !== undefined ? <Money paise={x.paise} strong /> : x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A tappable person/payout row: avatar, name, sub-line, amount and a status chip. */
export function ListRow({
  name,
  sub,
  paise,
  status,
  onClick,
  expanded,
  controls,
  avatarTone = 'soft',
}: {
  name: string;
  sub?: ReactNode;
  paise?: number;
  status?: { tone: Tone; label: ReactNode; icon?: IconName };
  onClick?: () => void;
  expanded?: boolean;
  controls?: string;
  avatarTone?: 'navy' | 'gold' | 'soft';
}) {
  const body = (
    <>
      <Avatar name={name} size={38} tone={avatarTone} />
      <span className="list-row-main">
        <span className="list-row-name">{name}</span>
        {sub && <span className="list-row-sub">{sub}</span>}
      </span>
      <span className="list-row-end">
        {paise !== undefined && <Money paise={paise} strong />}
        {status && (
          <StatusChip tone={status.tone} icon={status.icon}>
            {status.label}
          </StatusChip>
        )}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="list-row list-row-btn" onClick={onClick} aria-expanded={expanded} aria-controls={controls}>
      {body}
      <span className="list-row-chev" aria-hidden="true">
        <Icon name="arrowRight" size={16} />
      </span>
    </button>
  ) : (
    <div className="list-row">{body}</div>
  );
}

/* ---------------- loading & empty ---------------- */
export function Skeleton({ variant = 'card', lines = 3, label }: { variant?: 'card' | 'rows' | 'text'; lines?: number; label: string }) {
  return (
    <div className={`skeleton skeleton-${variant}`} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="sk-line" style={{ width: variant === 'text' ? `${92 - i * 14}%` : undefined }} aria-hidden="true" />
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'doc', title, children }: { icon?: IconName; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}
