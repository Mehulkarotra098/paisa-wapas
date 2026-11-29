import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useCountUp, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, fmtTime, inr } from '../../components/ui';
import type { CashReport, MerchantView, Payment } from './types';
import { CashCard, NoticeList, ShopDecision } from './cash';
import { CustomerBook } from './CustomerBook';
import { AILine } from '../../components/ailine';
import { spokenINR } from '../../../../shared/money';

function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ac = new Ctx();
    const now = ac.currentTime;
    [880, 1318.5].forEach((f, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, now + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.5);
      o.connect(g).connect(ac.destination);
      o.start(now + i * 0.16);
      o.stop(now + i * 0.16 + 0.55);
    });
  } catch {
    /* audio unavailable: the visible announcement still shows */
  }
}

export function MerchantPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const res = useResource(() => get<MerchantView>(`/runs/${runId}/bakipay/merchant`), [runId]);
  const collected = useCountUp(res.data?.summary.collectedTodayPaise ?? 0);
  useRunStream(runId, res.reload);
  const headRef = useFocusHeading<HTMLHeadingElement>(runId);
  const [sound, setSound] = useState(false);
  const [announce, setAnnounce] = useState<string | null>(null);
  const lastCount = useRef<number | null>(null);
  const [rejecting, setRejecting] = useState<{ kind: 'payment' | 'dispute' | 'decline'; id: string } | null>(null);
  const [cashAnnounce, setCashAnnounce] = useState<string | null>(null);
  const seenCash = useRef<Set<string> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const m = res.data;

  useEffect(() => {
    if (!m) return;
    const n = m.summary.receiptCount;
    if (lastCount.current !== null && n > lastCount.current) {
      const latest = m.receipts[0];
      const msg = t('merchant.announce', { amount: inr(latest.amountPaise) });
      setAnnounce(msg);
      if (sound) {
        playChime();
        try {
          const u = new SpeechSynthesisUtterance(`${spokenINR(latest.amountPaise)} received`);
          u.lang = 'en-IN';
          window.speechSynthesis?.speak(u);
        } catch {
          /* speech unavailable */
        }
      }
    }
    lastCount.current = n;
  }, [m, sound, t]);

  useEffect(() => {
    if (!m) return;
    const ids = m.cashQueue.map((r) => r.id);
    if (seenCash.current) {
      const fresh = m.cashQueue.filter((r) => r.status === 'PENDING' && !seenCash.current!.has(r.id));
      const latest = fresh[fresh.length - 1];
      if (latest) {
        setCashAnnounce(t('cash.newReport', { name: latest.customerName, amount: inr(latest.amountPaise), time: latest.handoverLabel }));
        if (sound) playChime();
      }
    }
    seenCash.current = new Set([...(seenCash.current ?? []), ...ids]);
  }, [m, sound, t]);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr(null);
    try {
      await fn();
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };

  if (res.error?.code === 'FORBIDDEN') {
    return (
      <AppShell module="BakiPay" persona={t('merchant.persona')}>
        <div className="page page-narrow stack">
          <PageHeading ref={headRef}>{t('merchant.title')}</PageHeading>
          <Notice tone="info" title={t('merchant.gateTitle')}>
            <p>{t('merchant.gateBody')}</p>
          </Notice>
          <button type="button" className="btn btn-primary" onClick={() => act('gate', () => post('/demo/session/persona', { runId, persona: 'merchant:sharma' }))}>
            {t('merchant.gateCta')}
          </button>
          <InlineError error={err} />
        </div>
      </AppShell>
    );
  }
  if (!m) {
    return (
      <AppShell module="BakiPay" persona={t('merchant.persona')}>
        <div className="page">{res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : <Loading />}</div>
      </AppShell>
    );
  }

  const queueCount = m.cashQueue.length + m.approvals.length;
  return (
    <AppShell module="BakiPay" persona={t('merchant.persona')}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={t('merchant.eyebrow')} sub={t('merchant.sub')}>
          {m.merchant.name}
        </PageHeading>

        <div aria-live="polite" className="stack-sm">
          {cashAnnounce && (
            <p className="cash-new">
              <Icon name="info" size={20} /> {cashAnnounce}
            </p>
          )}
          {announce && (
            <Notice tone="ok" icon="speaker" title={t('merchant.soundboxLine', { text: announce })}>
              <p className="small">{sound ? t('merchant.announceSound') : t('merchant.announceText')}</p>
            </Notice>
          )}
        </div>

        <section aria-labelledby="kpi-h" className="stack-sm">
          <h2 id="kpi-h" className="sr-only">
            {t('merchant.todayHeading')}
          </h2>
          <div className="kpis">
            <div className="kpi kpi-primary">
              <span className="small muted">{t('merchant.collected')}</span>
              <Money paise={collected} className="kpi-hero" />
              <span className="small muted">{t('merchant.receiptsN', { n: m.summary.receiptCount })}</span>
            </div>
            <div className="kpi">
              <span className="small muted">{t('merchant.oldRecovered')}</span>
              <Money paise={m.summary.oldDuesRecoveredPaise} />
            </div>
            <div className="kpi">
              <span className="small muted">{t('merchant.todayPaid')}</span>
              <Money paise={m.summary.todaysPurchasesPaidPaise} />
            </div>
            <div className="kpi">
              <span className="small muted">{t('cash.kpiAwaiting')}</span>
              <Money paise={m.summary.cashAwaitingPaise} />
              <span className="small muted">{t('cash.kpiAwaitingN', { n: m.summary.cashAwaitingCount })}</span>
            </div>
            <div className="kpi">
              <span className="small muted">{t('cash.kpiConfirmed')}</span>
              <Money paise={m.summary.cashConfirmedPaise} />
            </div>
            <div className="kpi">
              <span className="small muted">{t('merchant.balance')}</span>
              <Money paise={m.merchant.balancePaise} />
              <span className="small muted">{t('baki.testShort')}</span>
            </div>
          </div>
          {(m.summary.cashConfirmedPaise > 0 || m.summary.cashAwaitingPaise > 0) && <p className="small muted">{t('cash.kpiNote')}</p>}
          <label className="check small" style={{ marginTop: 4 }}>
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
            <span>{t('merchant.soundToggle')}</span>
          </label>
        </section>

        <InlineError error={err} />

        <div className="layout-main-rail">
          <div className="stack">
            <section className="panel stack" aria-labelledby="queue-h">
              <div className="panel-title">
                <h2 id="queue-h">{t('merchant.needsReview')}</h2>
                <Badge tone={queueCount ? 'warn' : 'ok'}>{t('merchant.openN', { n: queueCount })}</Badge>
              </div>
              {queueCount === 0 && <p className="muted">{t('merchant.nothingToReview')}</p>}
              {m.cashQueue.map((r) => (
                <CashCard key={r.id} r={r} side="shop" headingLevel={3} title={r.submittedBy.role === 'cashier' ? t('cash.recordedTitle', { name: r.customerName }) : t('cash.queueTitle', { name: r.customerName })}>
                  {r.note && <p className="small muted">“{r.note}”</p>}
                  <dl className="cash-meta">
                    <dt>{t('cash.oldNow')}</dt>
                    <dd>
                      <Money paise={r.oldBeforePaise} />
                    </dd>
                    <dt>{t('cash.oldIfConfirmed')}</dt>
                    <dd>
                      <Money paise={r.oldBeforePaise - (r.allocations.find((a) => a.kind === 'OLD_DUES')?.amountPaise ?? 0)} strong />
                    </dd>
                  </dl>
                  <p className="small muted">
                    <Icon name="clock" size={14} />{' '}
                    {r.nextReminderLabel
                      ? r.remindersSent
                        ? t('cash.remindersSome', { n: r.remindersSent, next: r.nextReminderLabel })
                        : t('cash.remindersNone', { next: r.nextReminderLabel })
                      : t('cash.remindersStopped', { n: r.remindersSent })}
                  </p>
                  <AILine runId={runId} decision="baki-dispute" aiRef={r.id} lang="hi-Latn" />
                  <ShopDecision runId={runId} r={r} as="merchant" onDone={() => void res.reload()} onAskReason={(kind, x: CashReport) => setRejecting({ kind, id: x.id })} />
                </CashCard>
              ))}
              {m.approvals.map((p) => (
                <article key={p.id} className="panel panel-tight stack-sm" aria-label={t('merchant.approvalFrom', { name: p.customerName })}>
                  <div className="spread">
                    <h3>{t('merchant.approvalFrom', { name: p.customerName })}</h3>
                    <Badge tone="info" icon="clock">
                      {t('status.awaitingYou')}
                    </Badge>
                  </div>
                  <p>{t('merchant.approvalBody', { amount: inr(p.amountPaise), threshold: inr(m.thresholdPaise) })}</p>
                  <AllocationList p={p} />
                  {p.expiresAt && <p className="small muted">{t('merchant.quoteExpires', { time: fmtTime(p.expiresAt) })}</p>}
                  <div className="row">
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => act(p.id, () => post(`/runs/${runId}/bakipay/payments/${p.id}/merchant-review`, { decision: 'approve' }))}>
                      {t('merchant.approveExact', { amount: inr(p.amountPaise) })}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy !== null} onClick={() => setRejecting({ kind: 'payment', id: p.id })}>
                      {t('merchant.reject')}
                    </button>
                  </div>
                </article>
              ))}
            </section>

            <CustomerBook
              runId={runId}
              refreshKey={`${m.summary.receiptCount}-${m.summary.cashConfirmedPaise}-${m.summary.cashAwaitingPaise}-${m.cashQueue.map((r) => r.status).join('')}`}
              footer={t('merchant.thresholdNote', { threshold: inr(m.thresholdPaise) })}
            />

            <section className="panel stack" aria-labelledby="rc-h">
              <h2 id="rc-h">{t('merchant.receipts')}</h2>
              {m.receipts.length === 0 ? (
                <p className="muted">{t('merchant.noReceipts')}</p>
              ) : (
                <table className="data stackable">
                  <caption className="sr-only">{t('merchant.receipts')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('merchant.colReceipt')}</th>
                      <th scope="col">{t('merchant.colCustomer')}</th>
                      <th scope="col" className="r">
                        {t('merchant.colToday')}
                      </th>
                      <th scope="col" className="r">
                        {t('merchant.colOld')}
                      </th>
                      <th scope="col" className="r">
                        {t('merchant.colTotal')}
                      </th>
                      <th scope="col">{t('merchant.colStatus')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.receipts.map((p) => (
                      <tr key={p.id}>
                        <td className="cell-head receipt-id" data-label={t('merchant.colReceipt')}>
                          {p.receiptId}
                          <span className="hint" style={{ display: 'block' }}>
                            {p.confirmedAt ? fmtTime(p.confirmedAt) : ''}
                          </span>
                        </td>
                        <td data-label={t('merchant.colCustomer')}>{p.customerName}</td>
                        <td className="r" data-label={t('merchant.colToday')}>
                          <Money paise={p.allocations.find((a) => a.kind === 'CURRENT_BILL')?.amountPaise ?? 0} />
                        </td>
                        <td className="r" data-label={t('merchant.colOld')}>
                          <Money paise={p.allocations.find((a) => a.kind === 'OLD_DUES')?.amountPaise ?? 0} />
                        </td>
                        <td className="r" data-label={t('merchant.colTotal')}>
                          <Money paise={p.amountPaise} strong />
                        </td>
                        <td data-label={t('merchant.colStatus')}>
                          <Badge tone="ok">{t('status.confirmed')}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {m.otherPayments.length > 0 && (
                <div className="stack-sm">
                  <h3 className="small muted">{t('merchant.otherAttempts')}</h3>
                  {m.otherPayments.map((p) => (
                    <div key={p.id} className="spread small">
                      <span>
                        {p.customerName} · <Money paise={p.amountPaise} />
                      </span>
                      <PaymentBadge p={p} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="stack rail-sticky" aria-label={t('merchant.sideAria')}>
            <section className="panel stack-sm" aria-labelledby="inbox-h">
              <h2 id="inbox-h">{t('cash.inbox')}</h2>
              {m.clock.offsetMs > 0 && <p className="small muted">{t('cash.clockAhead', { now: m.clock.nowLabel })}</p>}
              <NoticeList items={m.notifications} empty={t('cash.inboxEmpty')} />
            </section>
            {m.cashHistory.length > 0 && (
              <section className="panel panel-evidence stack-sm" aria-labelledby="cash-hist-h">
                <h2 id="cash-hist-h">{t('cash.history')}</h2>
                {m.cashHistory.map((r) => (
                  <CashCard key={r.id} r={r} side="shop" headingLevel={3} title={t('cash.queueTitle', { name: r.customerName })} />
                ))}
              </section>
            )}
          </aside>
        </div>
      </div>
      <RejectSheet
        target={rejecting}
        onClose={() => setRejecting(null)}
        onSubmit={async (reason) => {
          if (!rejecting) return;
          if (rejecting.kind === 'payment') await post(`/runs/${runId}/bakipay/payments/${rejecting.id}/merchant-review`, { decision: 'reject', reason });
          else await post(`/runs/${runId}/bakipay/cash-reports/${rejecting.id}/decision`, { decision: rejecting.kind, reason, as: 'merchant', idempotencyKey: newKey('dec') });
          await res.reload();
        }}
      />
    </AppShell>
  );
}

function AllocationList({ p }: { p: Payment }) {
  const { t } = useI18n();
  return (
    <dl className="kv small">
      {p.allocations.map((a) => (
        <span key={a.kind} style={{ display: 'contents' }}>
          <dt>{a.kind === 'CURRENT_BILL' ? t('baki.todaysBill') : t('baki.oldDues')}</dt>
          <dd>
            <Money paise={a.amountPaise} />
          </dd>
        </span>
      ))}
    </dl>
  );
}

function PaymentBadge({ p }: { p: Payment }) {
  const { t } = useI18n();
  if (p.status === 'PROCESSING') return <Badge tone="info" icon="clock">{t('status.processing')}</Badge>;
  if (p.status === 'FAILED') return <Badge tone="bad">{t('status.failed')}</Badge>;
  if (p.status === 'REJECTED') return <Badge tone="warn">{t('status.rejected')}</Badge>;
  if (p.status === 'EXPIRED') return <Badge tone="neutral">{t('status.expired')}</Badge>;
  return <Badge tone="warn">{t('status.underReview')}</Badge>;
}

function RejectSheet({ target, onClose, onSubmit }: { target: { kind: 'payment' | 'dispute' | 'decline'; id: string } | null; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  return (
    <Sheet open={target !== null} onClose={onClose} title={target?.kind === 'dispute' ? t('cash.disputeTitle') : target?.kind === 'decline' ? t('cash.declineTitle') : t('merchant.rejectTitle')} id="reject">
      <form
        className="stack"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!reason.trim()) {
            setFieldErr(t('err.REASON_REQUIRED'));
            return;
          }
          try {
            await onSubmit(reason.trim());
            setReason('');
            onClose();
          } catch (e2) {
            setErr(e2 as ApiError);
          }
        }}
      >
        <div className="field">
          <label htmlFor="reason">{target?.kind === 'payment' || !target ? t('merchant.rejectReason') : t('cash.reasonLabel')}</label>
          <textarea id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={140} aria-invalid={fieldErr ? true : undefined} aria-describedby="reason-err" />
          <span id="reason-err" className="field-error" aria-live="polite">
            {fieldErr}
          </span>
        </div>
        <p className="small muted">{target?.kind === 'dispute' ? t('cash.disputeHint') : target?.kind === 'decline' ? t('cash.declineHint') : t('merchant.rejectHint')}</p>
        <InlineError error={err} />
        <button type="submit" className="btn btn-danger btn-block">
          <Icon name="x" size={18} /> {target?.kind === 'dispute' ? t('cash.disputeCta') : target?.kind === 'decline' ? t('cash.declineCta') : t('merchant.rejectSubmit')}
        </button>
      </form>
    </Sheet>
  );
}
