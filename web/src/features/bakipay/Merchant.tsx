import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useCountUp, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, fmtTime, inr, isEmbedded } from '../../components/ui';
import { Avatar, KpiTile, StatusChip, VerifiedTick } from '../../components/kit';
import { Soundbox } from '../../components/Soundbox';
import type { CashReport, MerchantView, Payment } from './types';
import { CashCard, NoticeList, ShopDecision } from './cash';
import { CustomerBook } from './CustomerBook';
import { AILine } from '../../components/ailine';

function topIsNarrow() {
  try {
    return (window.top ?? window).matchMedia('(max-width: 640px)').matches;
  } catch {
    return false;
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
  const [rejecting, setRejecting] = useState<{ kind: 'payment' | 'dispute' | 'decline'; id: string } | null>(null);
  const [cashAnnounce, setCashAnnounce] = useState<string | null>(null);
  const seenCash = useRef<Set<string> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const m = res.data;
  // inside the stage on a laptop or tablet the stage's scan card speaks; on a phone-width stage this screen speaks itself
  const stageSpeaks = isEmbedded && !topIsNarrow();

  useEffect(() => {
    if (!m) return;
    const ids = m.cashQueue.map((r) => r.id);
    if (seenCash.current) {
      const fresh = m.cashQueue.filter((r) => r.status === 'PENDING' && !seenCash.current!.has(r.id));
      const latest = fresh[fresh.length - 1];
      if (latest) {
        setCashAnnounce(t('cash.newReport', { name: latest.customerName, amount: inr(latest.amountPaise), time: latest.handoverLabel }));
      }
    }
    seenCash.current = new Set([...(seenCash.current ?? []), ...ids]);
  }, [m, t]);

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
        <header className="store-head">
          <Avatar name={m.merchant.name} size={56} tone="navy" />
          <div className="store-head-text">
            <span className="eyebrow">{t('merchant.eyebrow')}</span>
            <div className="store-head-name">
              <PageHeading ref={headRef}>{m.merchant.name}</PageHeading>
              <VerifiedTick label={t('kit.verified')} />
            </div>
            <p className="muted small">{t('merchant.sub')}</p>
          </div>
          <div className="store-head-sound">
            {/* inside the stage frame the stage's own speaker talks, so this one only shows the caption */}
            <Soundbox compact quiet={stageSpeaks} ready={!!m} amountPaise={m.receipts[0]?.amountPaise ?? null} eventId={m.receipts[0]?.receiptId ?? null} />
          </div>
        </header>

        <div aria-live="polite" className="stack-sm">
          {cashAnnounce && (
            <p className="cash-new">
              <Icon name="info" size={20} /> {cashAnnounce}
            </p>
          )}
        </div>

        <section aria-labelledby="kpi-h" className="stack-sm">
          <h2 id="kpi-h" className="sr-only">
            {t('merchant.todayHeading')}
          </h2>
          <div className="kpi-grid">
            <KpiTile
              tone="primary"
              label={t('merchant.collected')}
              paise={collected}
              split={[
                { label: t('merchant.colToday'), paise: m.summary.todaysPurchasesPaidPaise },
                { label: t('merchant.colOld'), paise: m.summary.oldDuesRecoveredPaise },
              ]}
              foot={t('merchant.receiptsN', { n: m.summary.receiptCount })}
            />
            <KpiTile tone="gold" label={t('merchant.oldRecovered')} paise={m.summary.oldDuesRecoveredPaise} />
            <KpiTile label={t('merchant.todayPaid')} paise={m.summary.todaysPurchasesPaidPaise} />
            <KpiTile label={t('cash.kpiAwaiting')} paise={m.summary.cashAwaitingPaise} foot={t('cash.kpiAwaitingN', { n: m.summary.cashAwaitingCount })} />
            <KpiTile label={t('cash.kpiConfirmed')} paise={m.summary.cashConfirmedPaise} foot={`${t('merchant.balance')} ${inr(m.merchant.balancePaise)} · ${t('baki.testShort')}`} />
          </div>
          {(m.summary.cashConfirmedPaise > 0 || m.summary.cashAwaitingPaise > 0) && <p className="small muted">{t('cash.kpiNote')}</p>}
        </section>

        <InlineError error={err} />

        <div className="layout-main-rail">
          <div className="stack">
            <section className="panel stack" aria-labelledby="queue-h">
              <div className="panel-title">
                <h2 id="queue-h">{t('merchant.needsReview')}</h2>
                <StatusChip tone={queueCount ? 'warn' : 'ok'}>{t('merchant.openN', { n: queueCount })}</StatusChip>
              </div>
              {queueCount === 0 && <p className="muted">{t('merchant.nothingToReview')}</p>}
              {m.cashQueue.map((r) => (
                <CashCard key={r.id} r={r} side="shop" headingLevel={3} title={r.submittedBy.role === 'cashier' ? t('cash.recordedTitle', { name: r.customerName }) : t('cash.queueTitle', { name: r.customerName })}>
                  {r.note && <p className="small muted">“{r.note}”</p>}
                  <div className="cash-before-after">
                    <div>
                      <span>{t('cash.oldNow')}</span>
                      <Money paise={r.oldBeforePaise} strong />
                    </div>
                    <Icon name="arrowRight" size={18} />
                    <div className="is-after">
                      <span>{t('cash.oldIfConfirmed')}</span>
                      <Money paise={r.oldBeforePaise - (r.allocations.find((a) => a.kind === 'OLD_DUES')?.amountPaise ?? 0)} strong />
                    </div>
                  </div>
                  <p className="small muted cash-remind">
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
                <article key={p.id} className="cash-card approval-card stack-sm" aria-label={t('merchant.approvalFrom', { name: p.customerName })}>
                  <div className="cash-card-head">
                    <Avatar name={p.customerName} size={38} tone="soft" />
                    <h3>{t('merchant.approvalFrom', { name: p.customerName })}</h3>
                    <StatusChip tone="info" icon="clock">
                      {t('status.awaitingYou')}
                    </StatusChip>
                  </div>
                  <Money paise={p.amountPaise} className="cash-amount" strong />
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
                <ul className="rc-list" aria-label={t('merchant.receipts')}>
                  {m.receipts.map((p) => {
                    const today = p.allocations.find((a) => a.kind === 'CURRENT_BILL')?.amountPaise ?? 0;
                    const old = p.allocations.find((a) => a.kind === 'OLD_DUES')?.amountPaise ?? 0;
                    return (
                      <li key={p.id} className="rc-row">
                        <Avatar name={p.customerName} size={40} tone="soft" />
                        <span className="rc-main">
                          <span className="rc-name">{p.customerName}</span>
                          <span className="rc-meta">
                            <span className="receipt-id">{p.receiptId}</span>
                            {p.confirmedAt ? ` · ${fmtTime(p.confirmedAt)}` : ''}
                          </span>
                          <span className="rc-split">
                            {t('merchant.colToday')} <Money paise={today} /> · {t('merchant.colOld')} <Money paise={old} />
                          </span>
                        </span>
                        <span className="rc-end">
                          <Money paise={p.amountPaise} strong />
                          <StatusChip tone="ok">{t('status.confirmed')}</StatusChip>
                        </span>
                      </li>
                    );
                  })}
                </ul>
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
