import { Fragment, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useCountUp, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, inr, type IconName, type Tone } from '../../components/ui';
import { Avatar, ListRow, PaymentSheet, StatStrip, StatusChip } from '../../components/kit';
import { Receipt } from '../../components/receipt';
import { AILine } from '../../components/ailine';
import type { Key } from '../../locales/en';
import '../../styles/ak.css';

type Display = 'CREDITED' | 'SENT' | 'OVERDUE' | 'EXPECTED' | 'UNCONFIRMED';
type NextAction = 'NONE' | 'WAIT_CREDIT' | 'CHECK_STATUS' | 'OPEN_SETTINGS' | 'WAIT_WINDOW';
interface PayoutRow {
  id: string;
  platform: string;
  platformName: string;
  accountRef: string;
  deliveries: number;
  payoutRef: string;
  expectedPaise: number;
  originalPaise: number;
  earlyReleasedPaise: number;
  window: { label: string; source: 'PLATFORM' | 'DEFAULT' };
  destination: {
    status: 'VERIFIED' | 'MISSING' | 'CHANGE_PENDING';
    masked: string | null;
    pendingMasked: string | null;
    confirmedBy: string;
  };
  display: Display;
  attention: boolean;
  nextAction: NextAction;
  settingsPath: string;
  transferRef: string | null;
  creditEvidence: 'BANK_RECORD_MATCHED' | 'PLATFORM_CREDIT_CONFIRMATION' | null;
  lastCheck: { at: string; result: string; note: string } | null;
  lastUpdate: { at: string; kind: string; note: string };
  trips: { id: string; at: string; area: string; ref: string; amountPaise: number }[];
  tripsTotalPaise: number;
}
interface Release {
  id: string;
  amountPaise: number;
  feePaise: number;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED';
  receiptId?: string;
  confirmedAt?: string;
  destination: string;
  platformName: string;
  platformTomorrowAfterPaise?: number;
  totalTomorrowAfterPaise?: number;
}
interface RiderView {
  runId: string;
  scenario: 'morning' | 'tonight';
  clock: { now: string; label: string };
  rider: { name: string; deliveriesToday: number; balancePaise: number };
  summary: {
    expectedPaise: number;
    confirmedPaise: number;
    outstandingPaise: number;
    sentAwaitingPaise: number;
    originalExpectedPaise: number;
    earlyReleasedPaise: number;
    attention: {
      payoutId: string;
      platform: string;
      display: Display;
      amountPaise: number;
    }[];
  };
  payouts: PayoutRow[];
  groups: {
    key: string;
    masked: string | null;
    payoutIds: string[];
    platformNames: string[];
    allPlatforms: boolean;
  }[];
  bankLines: {
    id: string;
    at: string;
    masked: string;
    purpose: 'EARNINGS' | 'LOAN' | 'OTHER';
    amountPaise: number;
    narration: string;
    ref: string;
    reason: string;
    classification: 'EARNINGS_MATCHED' | 'NOT_EARNINGS_LOAN' | 'UNMATCHED';
    matchedPlatformName: string | null;
  }[];
  history: {
    date: string;
    totalPaise: number;
    masked: string;
    items: { id: string; platformName: string; amountPaise: number; transferRef: string; payoutRef: string; deliveries: number; creditedAt: string }[];
  }[];
  earlyRelease: null | {
    platform: string;
    platformName: string;
    payoutId: string;
    maxPaise: number;
    expectedPaise: number;
    destination: string;
    others: { platform: string; platformName: string; expectedPaise: number }[];
  };
  releases: Release[];
  activeRelease: Release | null;
}
interface QuoteOut {
  quote: {
    id: string;
    platformName: string;
    payoutVersion: number;
    amountPaise: number;
    feePaise: number;
    destination: string;
    platformTomorrowBeforePaise: number;
    platformTomorrowAfterPaise: number;
    totalTomorrowBeforePaise: number;
    totalTomorrowAfterPaise: number;
  };
  others: { platform: string; platformName: string; expectedPaise: number }[];
}

/* status → chip: icon + words always; colour only repeats what the words say */
const STATUS: Record<Display, { tone: Tone; icon: IconName }> = {
  CREDITED: { tone: 'ok', icon: 'checkCircle' },
  SENT: { tone: 'info', icon: 'external' },
  OVERDUE: { tone: 'warn', icon: 'alert' },
  EXPECTED: { tone: 'neutral', icon: 'clock' },
  UNCONFIRMED: { tone: 'warn', icon: 'alert' },
};

const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });

/** Counts up from zero the first time, then glides between server values. Calm (instant) under reduced motion. */
function CountMoney({ paise, className }: { paise: number; className?: string }) {
  const [target, setTarget] = useState(0);
  useEffect(() => setTarget(paise), [paise]);
  const v = useCountUp(target, 700);
  return <Money paise={v} className={className} strong />;
}

export function RiderPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const res = useResource(() => get<RiderView>(`/runs/${runId}/aajkikamai`), [runId]);
  useRunStream(runId, res.reload);
  const v = res.data;
  const [step, setStep] = useState<'home' | 'review' | 'result'>('home');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [settingsFor, setSettingsFor] = useState<PayoutRow | null>(null);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [amountErr, setAmountErr] = useState<string | null>(null);
  const [q, setQ] = useState<QuoteOut | null>(null);
  const [rel, setRel] = useState<Release | null>(null);
  const keyRef = useRef<string | null>(null);
  const opened = useRef<Set<string>>(new Set());

  const shown = rel ?? v?.activeRelease ?? null;
  const headRef = useFocusHeading<HTMLHeadingElement>(`${runId}-${v ? 'ready' : 'loading'}-${step}-${step === 'result' ? shown?.status : ''}`);
  const counted = useCountUp(shown?.status === 'CONFIRMED' ? shown.amountPaise : 0);
  useEffect(() => {
    if (v?.activeRelease && step === 'home') setStep('result');
  }, [v, step]);
  useEffect(() => {
    if (!shown || shown.status !== 'PROCESSING') return;
    const timer = setInterval(async () => {
      try {
        const out = await get<{ release: Release }>(`/runs/${runId}/aajkikamai/releases/${shown.id}`);
        setRel(out.release);
        if (out.release.status !== 'PROCESSING') void res.reload();
      } catch {
        /* retry next tick */
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [shown, runId, res]);

  if (res.error?.code === 'FORBIDDEN') {
    return (
      <AppShell module="AajKiKamai" persona={t('ak.persona')}>
        <div className="page page-narrow stack">
          <PageHeading ref={headRef}>{t('ak.title')}</PageHeading>
          <Notice tone="info" title={t('ak.gateTitle')}>
            <p>{t('ak.gateBody')}</p>
          </Notice>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              await post('/demo/session/persona', {
                runId,
                persona: 'rider:imran',
              });
              void res.reload();
            }}
          >
            {t('ak.gateCta')}
          </button>
        </div>
      </AppShell>
    );
  }
  if (!v) {
    return (
      <AppShell module="AajKiKamai" persona={t('ak.persona')}>
        <div className="page page-narrow">{res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : <Loading />}</div>
      </AppShell>
    );
  }

  const S = v.summary;
  const tonight = v.scenario === 'tonight';
  const byId = Object.fromEntries(v.payouts.map((p) => [p.id, p]));
  const confirmedRelease = v.releases.find((r) => r.status === 'CONFIRMED');

  const toggle = (row: PayoutRow) => {
    const next = !open[row.id];
    setOpen((o) => ({ ...o, [row.id]: next }));
    if (next && !opened.current.has(row.id)) {
      opened.current.add(row.id);
      // records the first look at an outstanding row (the measured stopping point); never blocks the UI
      void post(`/runs/${runId}/aajkikamai/payouts/${row.id}/open`).catch(() => undefined);
    }
  };
  const checkStatus = async (row: PayoutRow) => {
    setBusy(`check-${row.id}`);
    setErr(null);
    try {
      await post(`/runs/${runId}/aajkikamai/payouts/${row.id}/check`);
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };
  const refreshDest = async (row: PayoutRow) => {
    setBusy(`refresh-${row.id}`);
    setErr(null);
    try {
      const out = await post<{ payout: PayoutRow }>(`/runs/${runId}/aajkikamai/payouts/${row.id}/refresh-destination`);
      setRefreshMsg(
        out.payout.destination.status === 'VERIFIED'
          ? t('ak.refreshDone', {
              name: row.platformName,
              account: out.payout.destination.masked ?? '',
            })
          : t('ak.refreshStill', { name: row.platformName }),
      );
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };

  const reviewRelease = async (paise: number | null) => {
    setErr(null);
    if (!v.earlyRelease) return;
    if (paise === null) return setAmountErr(t('ak.amountInvalid'));
    if (paise > v.earlyRelease.maxPaise) return setAmountErr(t('ak.amountTooHigh', { max: inr(v.earlyRelease.maxPaise) }));
    setAmountErr(null);
    setBusy('quote');
    try {
      const out = await post<QuoteOut>(`/runs/${runId}/aajkikamai/quotes`, {
        platform: v.earlyRelease.platform,
        amountPaise: paise,
      });
      keyRef.current = newKey('release');
      setQ(out);
      setStep('review');
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };
  const confirmRelease = async () => {
    if (!q) return;
    setBusy('confirm');
    setErr(null);
    try {
      const out = await post<{ release: Release }>(`/runs/${runId}/aajkikamai/releases/confirm`, {
        quoteId: q.quote.id,
        payoutVersion: q.quote.payoutVersion,
        idempotencyKey: keyRef.current,
        confirmation: 'approve',
      });
      setRel(out.release);
      setStep('result');
      void res.reload();
    } catch (e) {
      const ae = e as ApiError;
      setErr(ae);
      if (ae.code === 'QUOTE_STALE' || ae.code === 'ABOVE_AVAILABLE' || ae.code === 'EARLY_RELEASE_UNAVAILABLE') {
        setStep('home');
        void res.reload();
      }
    } finally {
      setBusy(null);
    }
  };
  const done = () => {
    setRel(null);
    setQ(null);
    setAmount('');
    setStep('home');
    void res.reload();
  };

  /* ---------- summary: the first thing on a phone ---------- */
  const verifiedGroups = v.groups.filter((g) => g.masked);
  const unconfirmed = v.groups.find((g) => !g.masked);
  const attention = S.attention.map((a) => byId[a.payoutId]).filter(Boolean);
  const stats = tonight
    ? [
        {
          label: t('ak.sumDueTomorrow'),
          value: (
            <span className="ak-stat-val">
              <CountMoney paise={S.expectedPaise} className="ak-sum-amount" />
              {S.earlyReleasedPaise > 0 && <span className="ak-sum-was">{t('ak.sumWas', { amount: inr(S.originalExpectedPaise) })}</span>}
            </span>
          ),
          emphasis: true,
        },
        ...(S.earlyReleasedPaise > 0 ? [{ label: t('ak.sumReleased'), value: <CountMoney paise={S.earlyReleasedPaise} className="ak-sum-amount" /> }] : []),
      ]
    : [
        { label: t('ak.sumExpected'), value: <CountMoney paise={S.expectedPaise} className="ak-sum-amount" /> },
        { label: t('ak.sumConfirmed'), value: <CountMoney paise={S.confirmedPaise} className="ak-sum-amount" />, emphasis: true },
        { label: t('ak.sumOutstanding'), value: <CountMoney paise={S.outstandingPaise} className="ak-sum-amount" /> },
      ];
  // the bar only draws server numbers as proportions; its words carry no extra amounts
  const barTotal = Math.max(1, S.expectedPaise);
  const pct = (paise: number) => `${Math.max(0, Math.min(100, (paise / barTotal) * 100))}%`;
  const summary = (
    <section className="ak-hero" aria-label={t('ak.summaryAria')}>
      <StatStrip label={t('ak.summaryAria')} items={stats} />
      {!tonight && (
        <div className="ak-bar" role="img" aria-label={t('ak.barAria', { received: inr(S.confirmedPaise), expected: inr(S.expectedPaise) })}>
          <div className="ak-bar-track">
            <span className="ak-bar-seg ak-bar-in" style={{ width: pct(S.confirmedPaise) }} />
            <span className="ak-bar-seg ak-bar-sent" style={{ width: pct(S.sentAwaitingPaise) }} />
          </div>
          <ul className="ak-bar-legend" aria-hidden="true">
            <li>
              <span className="ak-key ak-key-in" />
              {t('ak.barReceived')}
            </li>
            <li>
              <span className="ak-key ak-key-sent" />
              {t('ak.barSent')}
            </li>
            <li>
              <span className="ak-key ak-key-out" />
              {t('ak.barNotSent')}
            </li>
          </ul>
        </div>
      )}
      <ul className="ak-dest-lines">
        {verifiedGroups.map((g) => (
          <li key={g.key}>
            <Icon name="badgeCheck" size={18} />
            <span>
              {g.allPlatforms
                ? t('ak.destAll', {
                    n: g.platformNames.length,
                    account: g.masked,
                  })
                : t('ak.destSome', {
                    names: g.platformNames.join(', '),
                    account: g.masked,
                  })}
            </span>
          </li>
        ))}
        {unconfirmed && (
          <li className="ak-dest-warn">
            <Icon name="alert" size={18} />
            <span>
              {t('ak.destUnconfirmed', {
                names: unconfirmed.platformNames.join(', '),
              })}
            </span>
          </li>
        )}
      </ul>
      <p className={`ak-attn ${attention.length ? 'has-attn' : ''}`} role="status">
        <Icon name={attention.length ? 'alert' : 'checkCircle'} size={18} />
        <span>
          {attention.length === 1
            ? t('ak.attentionOne', {
                name: attention[0].platformName,
                amount: inr(attention[0].expectedPaise),
              })
            : attention.length > 1
              ? t('ak.attentionMany', { n: attention.length })
              : t('ak.noAttention')}
        </span>
      </p>
    </section>
  );

  /* ---------- rows ---------- */
  const rowDetail = (row: PayoutRow) => (
    <div className="ak-detail" id={`akd-${row.id}`}>
      <dl className="ak-kv">
        <dt>{t('ak.dWindow')}</dt>
        <dd>
          {row.window.source === 'PLATFORM'
            ? t('ak.dWindowPlatform', {
                window: row.window.label,
                name: row.platformName,
              })
            : t('ak.dWindowDefault', {
                window: row.window.label,
                name: row.platformName,
              })}
        </dd>
        <dt>{t('ak.dDestination')}</dt>
        <dd>
          {row.destination.status === 'VERIFIED'
            ? t('ak.dDestVerified', {
                account: row.destination.masked,
                name: row.platformName,
              })
            : row.destination.status === 'MISSING'
              ? t('ak.dDestMissing', { name: row.platformName })
              : t('ak.dDestPending', {
                  to: row.destination.pendingMasked,
                  name: row.platformName,
                })}
        </dd>
        <dt>{t('ak.dLastUpdate')}</dt>
        <dd>
          <span className="num">{istTime(row.lastUpdate.at)}</span> · {row.lastUpdate.note}
        </dd>
        <dt>{t('ak.dTransferRef')}</dt>
        <dd className="ak-mono">{row.transferRef ?? t('ak.dTransferNone')}</dd>
        <dt>{t('ak.dPayoutRef')}</dt>
        <dd className="ak-mono">{row.payoutRef}</dd>
        {row.creditEvidence && (
          <>
            <dt>{t('ak.dEvidence')}</dt>
            <dd>{t(`ak.ev.${row.creditEvidence}` as Key)}</dd>
          </>
        )}
      </dl>
      <TripList row={row} />
      <div className={`ak-next ${row.attention ? 'is-attn' : ''}`}>
        <span className="ak-next-label">{t('ak.dNext')}</span>
        <p>
          {row.nextAction === 'WAIT_WINDOW'
            ? t('ak.next.WAIT_WINDOW', { window: row.window.label })
            : row.nextAction === 'OPEN_SETTINGS'
              ? t('ak.next.OPEN_SETTINGS', { path: row.settingsPath })
              : t(`ak.next.${row.nextAction}` as Key)}
        </p>
        {row.lastCheck && (
          <p className="ak-check-note">
            {t('ak.lastCheck', {
              name: row.platformName,
              note: row.lastCheck.note,
            })}
          </p>
        )}
        {row.nextAction === 'CHECK_STATUS' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => checkStatus(row)} disabled={busy !== null} aria-busy={busy === `check-${row.id}`}>
            <Icon name="refresh" size={16} />
            <span>{busy === `check-${row.id}` ? t('ak.checkingNow') : t('ak.checkStatus')}</span>
          </button>
        )}
        {row.nextAction === 'OPEN_SETTINGS' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => (setRefreshMsg(null), setSettingsFor(row))}>
            <Icon name="sliders" size={16} />
            <span>{t('ak.openSettings', { name: row.platformName })}</span>
          </button>
        )}
      </div>
    </div>
  );
  const rowItem = (row: PayoutRow) => {
    const isOpen = !!open[row.id];
    const st = STATUS[row.display];
    const label = row.display === 'EXPECTED' ? t('ak.st.EXPECTED', { window: row.window.label }) : t(`ak.st.${row.display}` as Key);
    return (
      <li key={row.id} className={`ak-row ${row.attention ? 'is-attn' : ''} ${isOpen ? 'is-open' : ''}`}>
        <ListRow
          name={row.platformName}
          sub={
            <>
              {t('ak.rowDeliveries', { n: row.deliveries })}
              {row.earlyReleasedPaise > 0 && <span className="ak-sum-was"> {t('ak.sumWas', { amount: inr(row.originalPaise) })}</span>}
            </>
          }
          paise={row.expectedPaise}
          status={{ tone: st.tone, icon: st.icon, label }}
          onClick={() => toggle(row)}
          expanded={isOpen}
          controls={`akd-${row.id}`}
          avatarTone={row.attention ? 'gold' : 'soft'}
        />
        {isOpen && rowDetail(row)}
      </li>
    );
  };
  const rows = (
    <section className="ak-section" aria-labelledby="ak-rows-h">
      <div className="ak-section-head">
        <h2 id="ak-rows-h" className="ak-h2">
          {t('ak.rowsTitle')}
        </h2>
        <p className="small muted">{t('ak.rowsHint')}</p>
      </div>
      {v.groups.map((g) => (
        <div key={g.key} className={`ak-group ${g.masked ? '' : 'is-unconfirmed'}`}>
          <h3 className="ak-group-h">
            <span className="ak-group-icon" aria-hidden="true">
              <Icon name={g.masked ? 'bank' : 'alert'} size={18} />
            </span>
            <span className="ak-group-text">
              <span className="ak-group-acct">{g.masked ?? t('ak.groupUnconfirmed')}</span>
              <span className="ak-group-sub">
                {g.masked
                  ? t('ak.groupConfirmedBy', {
                      names: g.platformNames.join(', '),
                    })
                  : t('ak.groupUnconfirmedSub')}
              </span>
            </span>
          </h3>
          <ul className="ak-rows">{g.payoutIds.map((id) => rowItem(byId[id]))}</ul>
        </div>
      ))}
    </section>
  );

  /* ---------- optional early release ---------- */
  const offer = v.earlyRelease;
  const tonightCard = offer && (
    <section className="ak-tonight" aria-labelledby="ak-tonight-h">
      <div className="ak-tonight-head">
        <span className="ak-tonight-icon" aria-hidden="true">
          <Icon name="clock" size={20} />
        </span>
        <div>
          <span className="ak-optional">{t('ak.tonightOptional')}</span>
          <h2 id="ak-tonight-h" className="ak-h2">
            {t('ak.tonightTitle')}
          </h2>
        </div>
      </div>
      <p>
        {t('ak.tonightBody', {
          name: offer.platformName,
          expected: inr(offer.expectedPaise),
          max: inr(offer.maxPaise),
        })}
      </p>
      <p className="small muted">
        {t('ak.tonightOthers', {
          others: offer.others.map((o) => o.platformName).join(' and '),
        })}
      </p>
      <div className="field">
        <label htmlFor="ak-amt">{t('ak.amountLabel')}</label>
        <input
          id="ak-amt"
          className="input input-money"
          inputMode="numeric"
          autoComplete="off"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={amountErr ? true : undefined}
          aria-describedby="ak-amt-hint ak-amt-err"
        />
        <span id="ak-amt-hint" className="hint">
          {t('ak.amountHint', { max: inr(offer.maxPaise) })}
        </span>
        <span id="ak-amt-err" className="field-error" aria-live="polite">
          {amountErr}
        </span>
      </div>
      <div className="row ak-quick">
        {[100000, offer.maxPaise]
          .filter((x, i, a) => x <= offer.maxPaise && a.indexOf(x) === i)
          .map((x) => (
            <button key={x} type="button" className="chip-btn" aria-pressed={amount === String(x / 100)} onClick={() => setAmount(String(x / 100))}>
              {inr(x)}
            </button>
          ))}
      </div>
      <button
        type="button"
        className="btn btn-primary btn-block"
        onClick={() => reviewRelease(amount ? parseWholeRupees(amount) : null)}
        disabled={busy !== null}
        aria-busy={busy === 'quote'}
      >
        {t('ak.reviewCta')}
      </button>
    </section>
  );

  /* ---------- deliveries behind the payouts (a picture, no new numbers) ---------- */
  const maxDeliv = Math.max(1, ...v.payouts.map((p) => p.deliveries));
  const deliveries = v.payouts.length > 0 && (
    <section className="ak-card ak-deliv" aria-labelledby="ak-deliv-h">
      <h2 id="ak-deliv-h" className="ak-h2">
        {t('ak.delivTitle')}
      </h2>
      <p className="small muted">{t('ak.delivSub', { n: v.rider.deliveriesToday })}</p>
      <ul className="ak-deliv-list">
        {v.payouts.map((p) => (
          <li key={p.id}>
            <span className="ak-deliv-top">
              <span className="ak-deliv-name">
                <Avatar name={p.platformName} size={28} tone="soft" />
                <strong>{p.platformName}</strong>
                <span className="small muted">{t('ak.delivLine', { n: p.deliveries })}</span>
              </span>
              <Money paise={p.tripsTotalPaise} strong />
            </span>
            <span className="ak-deliv-bar" aria-hidden="true">
              <span style={{ width: `${(p.deliveries / maxDeliv) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );

  const bankLines = v.bankLines.length > 0 && (
    <section className="ak-card ak-bank" aria-labelledby="ak-bank-h">
      <h2 id="ak-bank-h" className="ak-h2">
        {t('ak.bankTitle')}
      </h2>
      <ul className="ak-bank-list">
        {v.bankLines.map((c) => {
          const isCounted = c.classification === 'EARNINGS_MATCHED';
          return (
            <li key={c.id} className={isCounted ? 'is-counted' : 'is-not'}>
              <span className="ak-bank-top">
                <span className="ak-bank-acct">
                  <Icon name="bank" size={16} />
                  <span>
                    {c.masked} · <span className="num">{istTime(c.at)}</span>
                  </span>
                </span>
                <Money paise={c.amountPaise} strong />
              </span>
              <span className="ak-mono small ak-bank-narr">{c.narration}</span>
              <StatusChip tone={isCounted ? 'ok' : 'neutral'} icon={isCounted ? 'checkCircle' : 'xCircle'}>
                {isCounted
                  ? t('ak.bankCounted', { name: c.matchedPlatformName ?? '' })
                  : c.classification === 'NOT_EARNINGS_LOAN'
                    ? t('ak.bankLoan')
                    : t('ak.bankNoRef')}
              </StatusChip>
            </li>
          );
        })}
      </ul>
      <p className="small muted">{t('ak.matchRule')}</p>
    </section>
  );

  const history = v.history.length > 0 && (
    <section className="ak-card ak-history" aria-labelledby="ak-hist-h">
      <h2 id="ak-hist-h" className="ak-h2">
        {t('ak.historyTitle')}
      </h2>
      <ul className="ak-hist-list">
        {v.history.map((d) => (
          <li key={d.date}>
            <span className="ak-hist-top">
              <strong>{dayLabel(d.date)}</strong>
              <Money paise={d.totalPaise} strong />
            </span>
            <span className="small muted">{d.items.map((i) => `${i.platformName} ${inr(i.amountPaise)}`).join(' · ')}</span>
            <StatusChip tone="ok" icon="checkCircle">
              {t('ak.historyCredited', { account: d.masked })}
            </StatusChip>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <AppShell module="AajKiKamai" persona={v.rider.balancePaise > 0 ? t('ak.personaLanded', { amount: inr(v.rider.balancePaise) }) : t('ak.persona')}>
      <div className={`page ak ${step === 'home' ? 'ak-wide' : 'page-narrow'} stack ${step === 'review' ? 'has-action-bar' : ''}`}>
        {step === 'home' && (
          <>
            <PageHeading
              ref={headRef}
              eyebrow={tonight ? t('ak.eyebrowTonight', { n: v.rider.deliveriesToday }) : t('ak.eyebrowMorning', { n: v.rider.deliveriesToday })}
              sub={t('ak.clock', { label: v.clock.label })}
            >
              {tonight ? t('ak.titleTonight') : t('ak.titleMorning')}
            </PageHeading>
            <div className="ak-layout">
              <div className="ak-main">
                {summary}
                {!tonight && <AILine runId={runId} decision="ak-release" version={`${S.confirmedPaise}-${S.attention.map((a) => a.display).join('')}-${v.groups.length}`} />}
                {tonight && confirmedRelease && (
                  <Notice
                    tone="ok"
                    title={t('ak.releasedTitle', {
                      amount: inr(confirmedRelease.amountPaise),
                    })}
                  >
                    <p>
                      {t('ak.tomorrowFrom', {
                        name: confirmedRelease.platformName,
                      })}
                      : {inr(confirmedRelease.platformTomorrowAfterPaise ?? 0)} · {t('ak.totalTomorrow')}: {inr(confirmedRelease.totalTomorrowAfterPaise ?? 0)}
                    </p>
                  </Notice>
                )}
                <InlineError error={err} />
                {tonightCard}
                {rows}
              </div>
              <aside className="ak-side" aria-label={t('ak.accountsTitle')}>
                {bankLines}
                {deliveries}
                {history}
                <p className="small muted">{t('ak.verifiedBy')}</p>
                <p className="small muted">{t('ak.manualLine')}</p>
              </aside>
            </div>
          </>
        )}

        {step === 'review' && q && (
          <>
            <PageHeading ref={headRef} eyebrow={t('ak.reviewEyebrow')}>
              {t('ak.reviewTitle')}
            </PageHeading>
            <PaymentSheet
              merchant={q.quote.platformName}
              merchantSub={t('ak.reviewFrom', { name: q.quote.platformName })}
              amountLabel={t('ak.releasedNow')}
              amountPaise={q.quote.amountPaise}
              method={{ icon: 'bank', label: q.quote.destination, detail: t('ak.reviewMethod') }}
            >
              <dl className="kv">
                <dt>{t('ak.fee')}</dt>
                <dd>
                  <Money paise={q.quote.feePaise} />
                </dd>
                <dt>{t('ak.destination')}</dt>
                <dd>{q.quote.destination}</dd>
              </dl>
              <hr className="divider" />
              <dl className="kv ak-tomorrow">
                <dt>{t('ak.tomorrowFrom', { name: q.quote.platformName })}</dt>
                <dd>
                  <s className="muted">{inr(q.quote.platformTomorrowBeforePaise)}</s> → <Money paise={q.quote.platformTomorrowAfterPaise} strong />
                </dd>
                {q.others.map((o) => (
                  <Fragment key={o.platform}>
                    <dt>{t('ak.tomorrowFrom', { name: o.platformName })}</dt>
                    <dd>
                      <Money paise={o.expectedPaise} /> <span className="hint">{t('ak.unchanged')}</span>
                    </dd>
                  </Fragment>
                ))}
                <dt className="kv-total">{t('ak.totalTomorrow')}</dt>
                <dd className="kv-total">
                  <s className="muted">{inr(q.quote.totalTomorrowBeforePaise)}</s> → <Money paise={q.quote.totalTomorrowAfterPaise} strong />
                </dd>
              </dl>
              <p className="small muted">{t('ak.afterConfirm')}</p>
            </PaymentSheet>
            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block" onClick={confirmRelease} disabled={busy !== null}>
                {busy === 'confirm' ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
                <span>{t('ak.releaseAmount', { amount: inr(q.quote.amountPaise) })}</span>
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setStep('home')} disabled={busy !== null}>
                {t('common.back')}
              </button>
            </div>
          </>
        )}

        {step === 'result' && shown && (
          <>
            {shown.status === 'CONFIRMED' && shown.receiptId ? (
              <>
                <Receipt
                  headingRef={headRef}
                  title={t('ak.releasedTitle', {
                    amount: inr(shown.amountPaise),
                  })}
                  receiptId={shown.receiptId}
                  amountPaise={shown.amountPaise}
                  heroPaise={counted}
                  to={shown.destination}
                  confirmedAt={shown.confirmedAt}
                  lines={[
                    { label: t('ak.fee'), paise: shown.feePaise },
                    {
                      label: t('ak.tomorrowFrom', { name: shown.platformName }),
                      paise: shown.platformTomorrowAfterPaise ?? 0,
                    },
                    {
                      label: t('ak.totalTomorrow'),
                      paise: shown.totalTomorrowAfterPaise ?? 0,
                    },
                  ]}
                  after={
                    <>
                      <AILine runId={runId} decision="ak-release" aiRef={shown.id} version={shown.receiptId} />
                      <p className="small muted">{t('ak.notALoan')}</p>
                    </>
                  }
                />
                <button type="button" className="btn btn-secondary" onClick={done}>
                  {t('ak.backHome')}
                </button>
              </>
            ) : (
              <>
                <PageHeading ref={headRef}>{shown.status === 'FAILED' ? t('ak.failed') : t('ak.checking')}</PageHeading>
                <Notice tone={shown.status === 'FAILED' ? 'bad' : 'info'} icon={shown.status === 'FAILED' ? undefined : 'clock'}>
                  <div className="row" style={{ gap: 10 }}>
                    {shown.status === 'PROCESSING' && <span className="spinner" aria-hidden="true" />}
                    <p>
                      {shown.status === 'FAILED'
                        ? t('ak.failedBody')
                        : t('ak.checkingBody', {
                            amount: inr(shown.amountPaise),
                          })}
                    </p>
                  </div>
                </Notice>
                {shown.status === 'FAILED' && (
                  <button type="button" className="btn btn-primary" onClick={done}>
                    {t('ak.tryAgain')}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>

      {settingsFor && (
        <Sheet open={!!settingsFor} onClose={() => setSettingsFor(null)} title={t('ak.settingsTitle', { name: settingsFor.platformName })} id="ak-settings">
          <p>{t('ak.settingsBody', { path: settingsFor.settingsPath })}</p>
          <p className="small muted">{t('ak.settingsAfter')}</p>
          {refreshMsg && (
            <p className="ak-check-note" role="status">
              {refreshMsg}
            </p>
          )}
          <button type="button" className="btn btn-secondary btn-block" onClick={() => refreshDest(settingsFor)} disabled={busy !== null}>
            {busy === `refresh-${settingsFor.id}` ? t('ak.checkingNow') : t('ak.refreshDest', { name: settingsFor.platformName })}
          </button>
        </Sheet>
      )}
    </AppShell>
  );
}

const dayLabel = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** The deliveries a payout pays for. The server sends the list and its total. */
function TripList({ row }: { row: PayoutRow }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = `aktrips-${row.id}`;
  return (
    <div className="ak-trips">
      <button type="button" className="btn btn-quiet btn-sm ak-trips-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((x) => !x)}>
        {open ? t('ak.tripsHide') : t('ak.tripsShow', { n: row.trips.length, amount: inr(row.tripsTotalPaise) })}
      </button>
      {open && (
        <div id={id} className="ak-trips-wrap" tabIndex={0} aria-label={t('ak.tripsCaption', { name: row.platformName })}>
          <table className="ak-trips-table">
            <caption className="sr-only">{t('ak.tripsCaption', { name: row.platformName })}</caption>
            <thead>
              <tr>
                <th scope="col">{t('ak.tripTime')}</th>
                <th scope="col">{t('ak.tripArea')}</th>
                <th scope="col">{t('ak.tripRef')}</th>
                <th scope="col" className="r">
                  {t('ak.tripAmount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {row.trips.map((d) => (
                <tr key={d.id}>
                  <td className="num">{new Date(d.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}</td>
                  <td>{d.area}</td>
                  <td className="ak-mono">{d.ref}</td>
                  <td className="r">
                    <Money paise={d.amountPaise} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  {t('ak.tripTotal')}
                </th>
                <td className="r">
                  <Money paise={row.tripsTotalPaise} strong />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
