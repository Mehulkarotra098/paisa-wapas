import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { useCountUp, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, fmtDate, fmtTime, inr } from '../../components/ui';
import type { MerchantView, Payment } from './types';
import type { Key } from '../../locales/en';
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
  const { t, locale } = useI18n();
  const res = useResource(() => get<MerchantView>(`/runs/${runId}/bakipay/merchant`), [runId]);
  const collected = useCountUp(res.data?.summary.collectedTodayPaise ?? 0);
  useRunStream(runId, res.reload);
  const headRef = useFocusHeading<HTMLHeadingElement>(runId);
  const [sound, setSound] = useState(false);
  const [announce, setAnnounce] = useState<string | null>(null);
  const lastCount = useRef<number | null>(null);
  const [rejecting, setRejecting] = useState<{ kind: 'dispute' | 'payment'; id: string } | null>(null);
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

  const openDisputes = m.disputes.filter((d) => d.status === 'OPEN');
  return (
    <AppShell module="BakiPay" persona={t('merchant.persona')}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={t('merchant.eyebrow')} sub={t('merchant.sub')}>
          {m.merchant.name}
        </PageHeading>

        <div aria-live="polite" className="stack-sm">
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
              <span className="small muted">{t('merchant.balance')}</span>
              <Money paise={m.merchant.balancePaise} />
              <span className="small muted">{t('common.simulatedShort')}</span>
            </div>
          </div>
          {m.summary.correctionsPaise > 0 && <p className="small muted">{t('merchant.correctionsNote', { amount: inr(m.summary.correctionsPaise) })}</p>}
          <label className="check small" style={{ marginTop: 4 }}>
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
            <span>{t('merchant.soundToggle')}</span>
          </label>
        </section>

        <InlineError error={err} />

        <div className="layout-main-rail">
          <div className="stack">
            <section className="panel stack-sm" aria-labelledby="cust-h">
              <div className="panel-title">
                <h2 id="cust-h">{t('merchant.pending')}</h2>
                <span className="small muted">{t('merchant.pendingSort')}</span>
              </div>
              <table className="data stackable">
                <caption className="sr-only">{t('merchant.pending')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('merchant.colCustomer')}</th>
                    <th scope="col" className="r">
                      {t('merchant.colBaki')}
                    </th>
                    <th scope="col">{t('merchant.colPayer')}</th>
                    <th scope="col">{t('merchant.colLastPaid')}</th>
                  </tr>
                </thead>
                <tbody>
                  {m.customers.map((c) => (
                    <tr key={c.id}>
                      <td className="cell-head" data-label={t('merchant.colCustomer')}>
                        {c.name}
                        {c.openCurrentPaise > 0 && (
                          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                            {t('merchant.todayOpen', { amount: inr(c.openCurrentPaise) })}
                          </span>
                        )}
                      </td>
                      <td className="r" data-label={t('merchant.colBaki')}>
                        <Money paise={c.openOldPaise} strong />
                        {c.disputed && (
                          <span style={{ display: 'block' }}>
                            <Badge tone="warn">{t('status.held')}</Badge>
                          </span>
                        )}
                      </td>
                      <td data-label={t('merchant.colPayer')}>
                        <Badge tone={c.payerType === 'FULL' ? 'ok' : c.payerType === 'PARTS' ? 'warn' : 'bad'} icon={c.payerType === 'FULL' ? 'checkCircle' : c.payerType === 'PARTS' ? 'pause' : 'xCircle'}>
                          {t(`merchant.payer.${c.payerType}` as Key)}
                        </Badge>
                      </td>
                      <td className="num" data-label={t('merchant.colLastPaid')}>
                        {fmtDate(c.lastPaid, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small muted">{t('merchant.thresholdNote', { threshold: inr(m.thresholdPaise) })}</p>
            </section>

            <section className="panel stack" aria-labelledby="queue-h">
              <div className="panel-title">
                <h2 id="queue-h">{t('merchant.needsReview')}</h2>
                <Badge tone={openDisputes.length + m.approvals.length ? 'warn' : 'ok'}>{t('merchant.openN', { n: openDisputes.length + m.approvals.length })}</Badge>
              </div>
              {openDisputes.length + m.approvals.length === 0 && <p className="muted">{t('merchant.nothingToReview')}</p>}
              {openDisputes.map((d) => (
                <article key={d.id} className="panel panel-tight stack-sm" aria-label={t('merchant.cashClaimFrom', { name: d.customerName ?? '' })}>
                  <div className="spread">
                    <h3>{t('merchant.cashClaimFrom', { name: d.customerName ?? '' })}</h3>
                    <Badge tone="warn">{t('status.underReview')}</Badge>
                  </div>
                  <p>{t('merchant.cashClaimBody', { amount: inr(d.amountPaise), date: d.claimedDate || t('merchant.noDate') })}</p>
                  {d.note && <p className="small muted">“{d.note}”</p>}
                  <AILine runId={runId} decision="baki-dispute" aiRef={d.id} lang="hi-Latn" />
                  <dl className="kv">
                    <dt>{t('merchant.oldBefore')}</dt>
                    <dd>
                      <Money paise={d.oldBeforePaise} />
                    </dd>
                    <dt>{t('merchant.oldAfterIfConfirmed')}</dt>
                    <dd>
                      <Money paise={d.oldAfterIfConfirmedPaise ?? d.oldBeforePaise - d.amountPaise} />
                    </dd>
                  </dl>
                  <p className="small muted">{t('merchant.cashNotCollection')}</p>
                  <div className="row">
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => act(d.id, () => post(`/runs/${runId}/bakipay/disputes/${d.id}/review`, { decision: 'confirm' }))}>
                      {t('merchant.yesReceived', { amount: inr(d.amountPaise) })}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busy !== null}
                      onClick={() => act(d.id, () => post(`/runs/${runId}/bakipay/disputes/${d.id}/review`, { decision: 'reject', reason: t('merchant.notReceivedReason') }))}
                    >
                      {t('merchant.notReceived')}
                    </button>
                  </div>
                </article>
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
            {m.corrections.length > 0 && (
              <section className="panel panel-evidence stack-sm" aria-labelledby="corr-h">
                <h2 id="corr-h">{t('merchant.corrections')}</h2>
                {m.corrections.map((c) => (
                  <p key={c.id} className="small">
                    <strong>{c.customerName}</strong> · {t('merchant.correctionLine', { amount: inr(c.amountPaise), before: inr(c.oldBeforePaise), after: inr(c.oldAfterPaise) })}
                  </p>
                ))}
                <p className="small muted">{t('merchant.correctionsAudit')}</p>
              </section>
            )}
            {m.disputes.filter((d) => d.status === 'REJECTED').map((d) => (
              <Notice key={d.id} tone="warn" title={t('merchant.rejectedClaim', { name: d.customerName ?? '' })}>
                <p className="small">{d.reason}</p>
              </Notice>
            ))}
          </aside>
        </div>
      </div>
      <RejectSheet
        target={rejecting}
        onClose={() => setRejecting(null)}
        onSubmit={async (reason) => {
          if (!rejecting) return;
          const path = rejecting.kind === 'dispute' ? `/runs/${runId}/bakipay/disputes/${rejecting.id}/review` : `/runs/${runId}/bakipay/payments/${rejecting.id}/merchant-review`;
          await post(path, { decision: rejecting.kind === 'dispute' ? 'reject' : 'reject', reason });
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

function RejectSheet({ target, onClose, onSubmit }: { target: { kind: string; id: string } | null; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  return (
    <Sheet open={target !== null} onClose={onClose} title={t('merchant.rejectTitle')} id="reject">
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
          <label htmlFor="reason">{t('merchant.rejectReason')}</label>
          <textarea id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={140} aria-invalid={fieldErr ? true : undefined} aria-describedby="reason-err" />
          <span id="reason-err" className="field-error" aria-live="polite">
            {fieldErr}
          </span>
        </div>
        <p className="small muted">{t('merchant.rejectHint')}</p>
        <InlineError error={err} />
        <button type="submit" className="btn btn-danger btn-block">
          <Icon name="x" size={18} /> {t('merchant.rejectSubmit')}
        </button>
      </form>
    </Sheet>
  );
}
