import { useState, type ReactNode } from 'react';
import { parseWholeRupees } from '../../../../shared/money';
import { toISTLocal } from '../../../../shared/time';
import { ApiError, newKey, post } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Icon, InlineError, Money, fmtDate, inr, type IconName } from '../../components/ui';
import { Avatar } from '../../components/kit';
import type { Key } from '../../locales/en';
import type { CashPreview, CashReport, CashStatus, ShopNotice } from './types';
import '../../styles/cash.css';

/** Tuesday 24 Nov 2026, 6:40 pm IST: Sunita's handover in the morning scene (a quick pick, still editable). */
export const TUESDAY_HANDOVER = '2026-11-24T18:40';

const chipClass: Record<CashStatus, string> = { PENDING: 'cash-chip-pending', DISPUTED: 'cash-chip-disputed', CONFIRMED: 'cash-chip-confirmed', DECLINED: 'cash-chip-declined' };
const chipIcon: Record<CashStatus, IconName> = { PENDING: 'clock', DISPUTED: 'alert', CONFIRMED: 'checkCircle', DECLINED: 'xCircle' };

/** Status in words with an icon; the colour only repeats what the words say. */
export function CashChip({ status, side }: { status: CashStatus; side: 'customer' | 'shop' }) {
  const { t } = useI18n();
  const key = side === 'shop' && (status === 'PENDING' || status === 'DISPUTED') ? `cash.statusShop.${status}` : `cash.status.${status}`;
  return (
    <span className={`cash-chip ${chipClass[status]}`}>
      <Icon name={chipIcon[status]} size={15} />
      {t(key as Key)}
    </span>
  );
}

export function roleWord(t: (k: Key) => string, role: string) {
  return t(`cash.role.${role}` as Key);
}

/** One cash report, the same facts on both sides: amount, reference, handover / reported / decided times in IST, who, and where it goes. */
export function CashFacts({ r, viewer }: { r: CashReport; viewer?: { persona: string } }) {
  const { t, locale } = useI18n();
  const who = (name: string, persona: string, role: string) => (viewer?.persona === persona ? t('cash.youSuffix', { name }) : `${name} (${roleWord(t, role)})`);
  const last = r.decisions[r.decisions.length - 1];
  return (
    <dl className="cash-meta">
      <dt>{r.status === 'CONFIRMED' ? t('cash.receiptRef') : t('cash.ref')}</dt>
      <dd>
        <span className="cash-ref">{r.receiptId ?? r.id}</span>
      </dd>
      <dt>{t('cash.handedOver')}</dt>
      <dd>
        {r.handoverLabel}
        {r.handoverSource === 'SERVER_TIME' && <span className="hint" style={{ display: 'block' }}>{t('cash.serverTime')}</span>}
      </dd>
      <dt>{t('cash.reported')}</dt>
      <dd>{t('cash.atBy', { time: r.submittedLabel, name: who(r.submittedBy.name, r.submittedBy.persona, r.submittedBy.role) })}</dd>
      {last && r.decidedLabel && (
        <>
          <dt>{t(`cash.decidedAs.${last.decision}` as Key)}</dt>
          <dd>{t('cash.atBy', { time: r.decidedLabel, name: `${last.by.name}` })}</dd>
        </>
      )}
      {r.lastReason && (
        <>
          <dt>{t('cash.reason')}</dt>
          <dd>“{r.lastReason}”</dd>
        </>
      )}
      <dt>{t('cash.appliesTo')}</dt>
      <dd>
        <ul className="cash-lines">
          {r.items.map((i) => (
            <li key={i.itemId}>
              <span>{i.kind === 'CURRENT' ? t('baki.todaysBill') : `${i.label} · ${fmtDate(i.date, locale)}`}</span>
              <Money paise={i.amountPaise} />
            </li>
          ))}
        </ul>
      </dd>
    </dl>
  );
}

export function CashCard({ r, side, viewer, title, children, headingLevel = 2 }: { r: CashReport; side: 'customer' | 'shop'; viewer?: { persona: string }; title: ReactNode; children?: ReactNode; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <article className="cash-card" data-status={r.status} aria-label={typeof title === 'string' ? title : undefined}>
      <div className="cash-card-head">
        <Avatar name={r.customerName} size={38} tone={r.status === 'CONFIRMED' ? 'gold' : 'soft'} />
        <H>{title}</H>
        <CashChip status={r.status} side={side} />
      </div>
      <Money paise={r.amountPaise} className="cash-amount" strong />
      <CashFacts r={r} viewer={viewer} />
      {children}
    </article>
  );
}

const noticeIcon: Record<ShopNotice['kind'], IconName> = {
  CASH_REPORTED: 'info',
  CASH_RECORDED_BY_STAFF: 'info',
  CASH_REMINDER: 'clock',
  CASH_CONFIRMED: 'checkCircle',
  CASH_DISPUTED: 'alert',
  CASH_DECLINED: 'xCircle',
};
export function NoticeList({ items, empty }: { items: ShopNotice[]; empty?: string }) {
  const { t } = useI18n();
  if (!items.length) return empty ? <p className="small muted">{empty}</p> : null;
  return (
    <ul className="cash-inbox">
      {items.map((n) => (
        <li key={n.id}>
          <Icon name={noticeIcon[n.kind]} size={18} />
          <span>
            {t(`cash.notice.${n.kind}` as Key, { name: n.customerName, amount: inr(n.amountPaise), by: n.by ?? '', n: (n.reminderIndex ?? 0) + 1 })}{' '}
            <span className="cash-ref">{n.reportId}</span>
          </span>
          <time dateTime={n.at}>{n.atLabel}</time>
        </li>
      ))}
    </ul>
  );
}

/**
 * Report cash: amount, handover time (server time, or an earlier IST date and time), optional note,
 * then a review of exactly how it will be applied before anything is sent. Used by the customer and the cashier.
 */
export function CashReportForm({
  runId,
  target,
  shopName,
  defaultAmount = '',
  onSent,
  onCancel,
  onMatch,
  submitLabel,
  idPrefix = 'cash',
}: {
  runId: string;
  target: { checkoutRef: string } | { customerId: string; as: 'cashier' };
  shopName: string;
  defaultAmount?: string;
  onSent: (r: CashReport) => void;
  onCancel?: () => void;
  onMatch?: (r: CashReport) => ReactNode;
  submitLabel?: (p: CashPreview) => string;
  idPrefix?: string;
}) {
  const { t, locale } = useI18n();
  const [amount, setAmount] = useState(defaultAmount);
  const [when, setWhen] = useState<'now' | 'earlier'>('now');
  const [earlier, setEarlier] = useState('');
  const [note, setNote] = useState('');
  const [fieldErr, setFieldErr] = useState<{ amount?: string; when?: string }>({});
  const [preview, setPreview] = useState<CashPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [key, setKey] = useState(() => newKey('cash'));
  const id = (s: string) => `${idPrefix}-${s}`;

  const body = (p: number) => ({ ...target, amountPaise: p, handoverAt: when === 'earlier' ? earlier : null, note: note.trim() || undefined });
  const review = async () => {
    const p = parseWholeRupees(amount);
    const fe: typeof fieldErr = {};
    if (p === null) fe.amount = t('baki.partialInvalid');
    if (when === 'earlier' && !earlier) fe.when = t('cash.whenMissing');
    setFieldErr(fe);
    if (p === null || fe.when) return;
    setBusy(true);
    setErr(null);
    try {
      setPreview(await post<CashPreview>(`/runs/${runId}/bakipay/cash-reports/preview`, body(p)));
      setKey(newKey('cash'));
    } catch (e) {
      const ae = e as ApiError;
      if (['CASH_TOO_LARGE', 'AMOUNT_INVALID', 'WHOLE_RUPEES_ONLY', 'NOTHING_OPEN_THEN'].includes(ae.code)) setFieldErr({ amount: ae.message });
      else if (ae.code.startsWith('HANDOVER_')) setFieldErr({ when: ae.message });
      else setErr(ae);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!preview) return;
    setBusy(true);
    setErr(null);
    try {
      const out = await post<{ report: CashReport }>(`/runs/${runId}/bakipay/cash-reports`, { ...body(preview.amountPaise), idempotencyKey: key });
      onSent(out.report);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };

  if (preview) {
    const match = preview.matchingReport;
    return (
      <section className="panel stack" aria-labelledby={id('review-h')}>
        <h2 id={id('review-h')}>{match ? t('cashier.matchTitle', { name: match.customerName }) : t('cash.reviewTitle')}</h2>
        {match && onMatch ? (
          onMatch(match)
        ) : (
          <>
            <div className="spread">
              <span className="label">{t('cash.amountShort')}</span>
              <Money paise={preview.amountPaise} className="cash-amount" strong />
            </div>
            <dl className="cash-meta">
              <dt>{t('cash.handedOver')}</dt>
              <dd>
                {preview.handoverLabel}
                {preview.handoverSource === 'SERVER_TIME' && <span className="hint" style={{ display: 'block' }}>{t('cash.serverTimeOnSend')}</span>}
              </dd>
              <dt>{t('cash.reportedBy')}</dt>
              <dd>{preview.submittedBy.role === 'customer' ? t('cash.youSuffix', { name: preview.submittedBy.name }) : `${preview.submittedBy.name} · ${t('cash.forCustomer', { name: preview.customer.name })}`}</dd>
              <dt>{t('cash.appliesTo')}</dt>
              <dd>
                <ul className="cash-lines">
                  {preview.items.map((i) => (
                    <li key={i.itemId}>
                      <span>{i.kind === 'CURRENT' ? t('baki.todaysBill') : `${i.label} · ${fmtDate(i.date, locale)}`}</span>
                      <Money paise={i.amountPaise} />
                    </li>
                  ))}
                </ul>
              </dd>
              <dt>{t('cash.dueNow')}</dt>
              <dd>
                <Money paise={preview.balance.dueNowPaise} />
              </dd>
              <dt>{t('cash.afterConfirm')}</dt>
              <dd>
                <Money paise={preview.leftIfConfirmedPaise} strong />
              </dd>
            </dl>
            <p className="small muted">{t('cash.nothingUntil')}</p>
            <InlineError error={err} />
            <div className="cash-actions">
              <button type="button" className="btn btn-primary" onClick={send} disabled={busy} aria-busy={busy}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={18} />}
                <span>{submitLabel ? submitLabel(preview) : t('cash.send', { amount: inr(preview.amountPaise), shop: shopName })}</span>
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setPreview(null)} disabled={busy}>
                {t('cash.edit')}
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="panel stack" aria-labelledby={id('h')}>
      <div>
        <h2 id={id('h')}>{t('cash.formTitle')}</h2>
        <p className="small muted">{t('cash.formIntro')}</p>
      </div>
      <div className="field">
        <label htmlFor={id('amount')}>{t('cash.amount')}</label>
        <input id={id('amount')} className="input input-money" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={fieldErr.amount ? true : undefined} aria-describedby={id('amount-err')} />
        <span id={id('amount-err')} className="field-error" aria-live="polite">
          {fieldErr.amount}
        </span>
      </div>
      <fieldset className="cash-when">
        <legend>{t('cash.when')}</legend>
        <label className="cash-radio">
          <input type="radio" name={id('when')} checked={when === 'now'} onChange={() => setWhen('now')} />
          <span>
            <strong>{t('cash.whenNow')}</strong>
            <span className="hint" style={{ display: 'block' }}>
              {t('cash.whenNowHint')}
            </span>
          </span>
        </label>
        <label className="cash-radio">
          <input type="radio" name={id('when')} checked={when === 'earlier'} onChange={() => setWhen('earlier')} />
          <span>
            <strong>{t('cash.whenEarlier')}</strong>
            <span className="hint" style={{ display: 'block' }}>
              {t('cash.whenEarlierHint')}
            </span>
          </span>
        </label>
        {when === 'earlier' && (
          <div className="stack-sm">
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="chip-btn" onClick={() => setEarlier(TUESDAY_HANDOVER)}>
                {t('cash.chipTuesday')}
              </button>
            </div>
            <div className="field">
              <label htmlFor={id('earlier')}>{t('cash.whenEarlierLabel')}</label>
              <input
                id={id('earlier')}
                type="datetime-local"
                className="input"
                value={earlier}
                max={toISTLocal(new Date().toISOString())}
                onChange={(e) => setEarlier(e.target.value)}
                aria-invalid={fieldErr.when ? true : undefined}
                aria-describedby={id('when-err')}
              />
            </div>
          </div>
        )}
        <span id={id('when-err')} className="field-error" aria-live="polite">
          {fieldErr.when}
        </span>
      </fieldset>
      <div className="field">
        <label htmlFor={id('note')}>{t('cash.note')}</label>
        <input id={id('note')} className="input" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <InlineError error={err} />
      <div className="cash-actions">
        <button type="button" className="btn btn-primary" onClick={review} disabled={busy} aria-busy={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          {t('cash.review')}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {t('cash.cancel')}
          </button>
        )}
      </div>
    </section>
  );
}

/** Confirm / dispute / decline buttons for the shop side, with idempotency keys and a required reason. */
export function ShopDecision({
  runId,
  r,
  as,
  onDone,
  onAskReason,
}: {
  runId: string;
  r: CashReport;
  as: 'merchant' | 'cashier';
  onDone: () => void;
  onAskReason?: (kind: 'dispute' | 'decline', r: CashReport) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [key] = useState(() => newKey('dec'));
  const confirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      await post(`/runs/${runId}/bakipay/cash-reports/${r.id}/decision`, { decision: 'confirm', as, idempotencyKey: key });
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack-sm">
      <div className="cash-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} aria-busy={busy} onClick={confirm}>
          <Icon name="check" size={16} /> {t('cash.confirmCta', { amount: inr(r.amountPaise) })}
        </button>
        {as === 'merchant' && onAskReason && r.status === 'PENDING' && (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => onAskReason('dispute', r)}>
            {t('cash.disputeCta')}
          </button>
        )}
        {as === 'merchant' && onAskReason && r.status === 'DISPUTED' && (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => onAskReason('decline', r)}>
            {t('cash.declineCta')}
          </button>
        )}
      </div>
      <InlineError error={err} />
    </div>
  );
}
