import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import {
  AppShell,
  Badge,
  ErrorState,
  Explanation,
  Icon,
  InlineError,
  Loading,
  Money,
  Notice,
  PageHeading,
  Sheet,
  SimulationNote,
  fmtDate,
  inr,
} from '../../components/ui';
import { Receipt } from '../../components/receipt';
import type { Checkout, Payment, Quote } from './types';

type Choice = 'TODAY' | 'FULL' | 'PARTIAL';
const statusRank = (s: Payment['status']) => (s === 'AWAITING_MERCHANT' ? 0 : s === 'PROCESSING' ? 1 : 2);

export function CheckoutPage() {
  const { checkoutRef = '' } = useParams();
  const { t, locale } = useI18n();
  const res = useResource(() => get<Checkout>(`/checkouts/${checkoutRef}`), [checkoutRef]);
  const co = res.data;
  useRunStream(co?.runId, res.reload);

  const [step, setStep] = useState<'choose' | 'review' | 'result'>('choose');
  const [choice, setChoice] = useState<Choice>('TODAY');
  const [partial, setPartial] = useState('');
  const [partialErr, setPartialErr] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteNote, setQuoteNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [showItems, setShowItems] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const keyRef = useRef<string | null>(null);
  // resume a processing / awaiting payment after refresh
  const active = co && !co.personaRequired ? co.activePayment : null;
  const shown = payment ?? active;
  // focus follows the page step and every change of the payment's status
  const headRef = useFocusHeading<HTMLHeadingElement>(`${checkoutRef}-${step}-${co?.personaRequired}-${step === 'result' ? shown?.status : ''}`);
  useEffect(() => {
    if (active && step === 'choose') setStep('result');
  }, [active, step]);

  // poll a processing payment through the safe status endpoint
  useEffect(() => {
    if (!co || !shown || shown.status !== 'PROCESSING') return;
    const timer = setInterval(async () => {
      try {
        const out = await get<{ payment: Payment }>(`/runs/${co.runId}/bakipay/payments/${shown.id}`);
        setPayment((cur) => (!cur || statusRank(out.payment.status) >= statusRank(cur.status) ? out.payment : cur));
        if (out.payment.status !== 'PROCESSING') void res.reload();
      } catch {
        /* keep the checking state; the next tick retries */
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [co, shown, res]);

  // keep payment in sync with live server state (merchant approval etc.); a status only moves forward,
  // so an older server snapshot can never overwrite a newer confirmed result
  useEffect(() => {
    if (!co || co.personaRequired || !payment) return;
    const fresh = co.payments.find((p) => p.id === payment.id);
    if (fresh && statusRank(fresh.status) > statusRank(payment.status)) setPayment(fresh);
  }, [co, payment]);

  const choosePersona = async () => {
    setBusy(true);
    try {
      await post('/demo/session/persona', { checkoutRef });
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };

  const requestQuote = useCallback(
    async (c: Choice, amountPaise?: number) => {
      if (!co) return null;
      const out = await post<{ quote: Quote }>(`/runs/${co.runId}/bakipay/quotes`, { checkoutRef, choice: c, amountPaise });
      keyRef.current = newKey('confirm');
      setQuote(out.quote);
      return out.quote;
    },
    [co, checkoutRef],
  );

  const review = async () => {
    setErr(null);
    setQuoteNote(null);
    let amount: number | undefined;
    if (choice === 'PARTIAL') {
      const p = parseWholeRupees(partial);
      if (p === null) {
        setPartialErr(t('baki.partialInvalid'));
        return;
      }
      amount = p;
    }
    setPartialErr(null);
    setBusy(true);
    try {
      await requestQuote(choice, amount);
      setStep('review');
    } catch (e) {
      const ae = e as ApiError;
      if (choice === 'PARTIAL' && ['PARTIAL_BELOW_TODAY', 'OVERPAYMENT', 'WHOLE_RUPEES_ONLY', 'AMOUNT_INVALID'].includes(ae.code)) setPartialErr(t(`err.${ae.code}` as never));
      else setErr(ae);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!co || !quote) return;
    setErr(null);
    setBusy(true);
    try {
      const out = await post<{ payment: Payment }>(`/runs/${co.runId}/bakipay/payments/confirm`, {
        quoteId: quote.id,
        quoteVersion: quote.quoteVersion,
        idempotencyKey: keyRef.current,
        confirmation: 'approve',
      });
      setPayment(out.payment);
      setStep('result');
      void res.reload();
    } catch (e) {
      const ae = e as ApiError;
      if (ae.code === 'QUOTE_STALE') {
        // fresh quote, fresh consent
        try {
          await requestQuote(quote.choice, quote.choice === 'PARTIAL' ? quote.amountPaise : undefined);
          setQuoteNote(t('err.QUOTE_STALE'));
          void res.reload();
        } catch (e2) {
          setErr(e2 as ApiError);
          setStep('choose');
        }
      } else if (ae.code === 'NETWORK') {
        setErr(ae); // same key is kept, so pressing confirm again is a safe retry
      } else {
        setErr(ae);
      }
    } finally {
      setBusy(false);
    }
  };

  const startOver = () => {
    setPayment(null);
    setQuote(null);
    setStep('choose');
    setChoice('TODAY');
    setPartial('');
    void res.reload();
  };

  if (res.loading && !co) {
    return (
      <AppShell module="BakiPay">
        <div className="page page-narrow">
          <Loading />
        </div>
      </AppShell>
    );
  }
  if (res.error || !co) {
    return (
      <AppShell module="BakiPay">
        <div className="page page-narrow">
          <PageHeading ref={headRef}>{t('baki.title')}</PageHeading>
          {res.error && <ErrorState error={res.error} onRetry={res.reload} />}
        </div>
      </AppShell>
    );
  }

  /* ---------- persona gate: a shared scan shows the shop and bill number only ---------- */
  if (co.personaRequired) {
    return (
      <AppShell module="BakiPay" persona={t('baki.personaUnknown')}>
        <div className="page page-narrow stack">
          <PageHeading ref={headRef} eyebrow={co.merchant.name} sub={t('baki.billRef', { invoice: co.invoiceNo })}>
            {t('baki.whoPays')}
          </PageHeading>
          <Notice tone="info" title={t('baki.gateTitle')}>
            <p>{t('baki.gateBody')}</p>
          </Notice>
          <button type="button" className="btn btn-primary btn-block" onClick={choosePersona} disabled={busy}>
            {t('baki.continueAs', { name: co.personaOption.name })}
          </button>
          <InlineError error={err} />
        </div>
      </AppShell>
    );
  }

  const L = co.ledger;
  const lastCorrection = co.corrections[co.corrections.length - 1];
  const rejected = co.lastDispute && co.lastDispute.status === 'REJECTED' ? co.lastDispute : null;

  return (
    <AppShell module="BakiPay" persona={t('baki.persona', { name: co.customer.name })}>
      <div className={`page page-narrow stack ${step !== 'result' ? 'has-action-bar' : ''}`}>
        {step === 'choose' && (
          <>
            <PageHeading ref={headRef} eyebrow={co.merchant.name} sub={t('baki.billRef', { invoice: co.invoiceNo })}>
              {t('baki.title')}
            </PageHeading>

            {co.dispute && (
              <Notice tone="warn" title={t('baki.disputeOpenTitle')} live>
                <p>{t('baki.disputeOpenBody', { amount: inr(co.dispute.amountPaise), date: co.dispute.claimedDate })}</p>
                <dl className="kv small">
                  <dt>{t('baki.oldNow')}</dt>
                  <dd>
                    <Money paise={co.dispute.oldBeforePaise} />
                  </dd>
                  <dt>{t('baki.oldIfConfirmed')}</dt>
                  <dd>
                    <Money paise={co.dispute.oldBeforePaise - co.dispute.amountPaise} />
                  </dd>
                </dl>
                <p>{t('baki.disputeTodayStill', { today: inr(L.openCurrentPaise) })}</p>
              </Notice>
            )}
            {!co.dispute && lastCorrection && (
              <Notice tone="ok" title={t('baki.correctionDoneTitle')} live>
                <p>{t('baki.correctionDoneBody', { amount: inr(lastCorrection.amountPaise), before: inr(lastCorrection.oldBeforePaise), after: inr(lastCorrection.oldAfterPaise) })}</p>
              </Notice>
            )}
            {!co.dispute && rejected && !lastCorrection && (
              <Notice tone="warn" title={t('baki.claimRejectedTitle')} live>
                <p>{t('baki.claimRejectedBody', { reason: rejected.reason ?? '', old: inr(L.openOldPaise) })}</p>
              </Notice>
            )}

            <section className="panel stack" aria-labelledby="bal-h">
              <h2 id="bal-h" className="sr-only">
                {t('baki.balanceHeading')}
              </h2>
              <div className="spread">
                <span className="label">{t('baki.todaysBill')}</span>
                <Money paise={L.openCurrentPaise} className="hero-amount" strong />
              </div>
              <div className="spread">
                <span>
                  <span className="label">{t('baki.oldDues')}</span>
                  <span className="hint" style={{ display: 'block' }}>
                    {t('baki.oldDuesHint', { n: L.old.filter((i) => i.openPaise > 0).length })}
                  </span>
                </span>
                <Money paise={L.openOldPaise} className="choice-amount" strong />
              </div>
              {L.old.length > 0 && (
                <div>
                  <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showItems} aria-controls="old-items" onClick={() => setShowItems((v) => !v)} style={{ paddingLeft: 0 }}>
                    {showItems ? t('baki.hideItems') : t('baki.showItems')}
                  </button>
                  {showItems && (
                    <table className="data" id="old-items">
                      <caption className="sr-only">{t('baki.itemsCaption')}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{t('baki.colItem')}</th>
                          <th scope="col">{t('baki.colDate')}</th>
                          <th scope="col" className="r">
                            {t('baki.colOpen')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {L.old.map((i) => (
                          <tr key={i.id}>
                            <td>{i.label}</td>
                            <td className="num">{fmtDate(i.date, locale)}</td>
                            <td className="r">
                              <Money paise={i.openPaise} />
                              {i.openPaise !== i.amountPaise && (
                                <span className="hint" style={{ display: 'block' }}>
                                  {t('baki.ofOriginal', { amount: inr(i.amountPaise) })}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>

            <Explanation reasonCode={co.explanation.reasonCode} params={co.explanation.params} evidenceIds={co.explanation.evidenceIds} path={co.explanation.path} />

            {L.totalPaise === 0 ? (
              <Notice tone="ok" title={t('baki.allClear')}>
                <p>{t('baki.allClearBody')}</p>
              </Notice>
            ) : (
              <fieldset>
                <legend>{t('baki.chooseLegend')}</legend>
                {co.options.today.available && (
                  <label className="choice">
                    <input type="radio" name="pay" value="TODAY" checked={choice === 'TODAY'} onChange={() => setChoice('TODAY')} />
                    <span className="choice-title">{t('baki.optToday')}</span>
                    <Money paise={co.options.today.amountPaise} className="choice-amount" />
                    <span className="choice-detail">{t('baki.optTodayDetail', { old: inr(L.openOldPaise) })}</span>
                  </label>
                )}
                <label className="choice">
                  <input type="radio" name="pay" value="FULL" checked={choice === 'FULL'} disabled={!co.options.full.available} onChange={() => setChoice('FULL')} />
                  <span className="choice-title">
                    {t('baki.optFull')} {co.options.full.available && <Badge tone="info" icon="info">{t('baki.suggested')}</Badge>}
                  </span>
                  <Money paise={co.options.full.amountPaise} className="choice-amount" />
                  <span className="choice-detail">
                    {co.options.full.available
                      ? t('baki.optFullDetail', { today: inr(L.openCurrentPaise), old: inr(L.openOldPaise) })
                      : t('baki.optLocked')}
                    {co.options.full.available && co.options.full.requiresMerchantApproval && <> {t('baki.needsShopApproval', { threshold: inr(co.thresholdPaise) })}</>}
                  </span>
                </label>
                <label className="choice">
                  <input type="radio" name="pay" value="PARTIAL" checked={choice === 'PARTIAL'} disabled={!co.options.partial.available} onChange={() => setChoice('PARTIAL')} />
                  <span className="choice-title">{t('baki.optPartial')}</span>
                  <span />
                  <span className="choice-detail">
                    {co.options.partial.available ? t('baki.optPartialDetail', { min: inr(co.options.partial.minPaise), max: inr(co.options.partial.maxPaise) }) : t('baki.optLocked')}
                  </span>
                </label>
                {choice === 'PARTIAL' && (
                  <div className="field" style={{ marginTop: 12 }}>
                    <label htmlFor="partial">{t('baki.partialLabel')}</label>
                    <input
                      id="partial"
                      className="input input-money"
                      inputMode="numeric"
                      autoComplete="off"
                      value={partial}
                      onChange={(e) => setPartial(e.target.value)}
                      aria-invalid={partialErr ? true : undefined}
                      aria-describedby="partial-hint partial-err"
                      placeholder="₹"
                    />
                    <span id="partial-hint" className="hint">
                      {t('baki.partialHint', { today: inr(L.openCurrentPaise) })}
                    </span>
                    <span id="partial-err" className="field-error" aria-live="polite">
                      {partialErr}
                    </span>
                  </div>
                )}
              </fieldset>
            )}

            <InlineError error={err} />
            {L.totalPaise > 0 && (
              <div className="action-bar sticky-mobile">
                <button type="button" className="btn btn-primary btn-block" onClick={review} disabled={busy} aria-busy={busy}>
                  {busy ? <span className="spinner" aria-hidden="true" /> : null}
                  {t('baki.reviewCta')}
                </button>
              </div>
            )}
            {!co.dispute && L.openOldPaise > 0 && (
              <button type="button" className="btn btn-quiet" onClick={() => setDisputeOpen(true)} style={{ alignSelf: 'flex-start' }}>
                {t('baki.cashClaimCta')}
              </button>
            )}
          </>
        )}

        {step === 'review' && quote && (
          <>
            <PageHeading ref={headRef} eyebrow={co.merchant.name}>
              {t('baki.reviewTitle')}
            </PageHeading>
            {quoteNote && (
              <div role="alert">
                <Notice tone="warn" title={quoteNote}>
                  <p>{t('baki.staleBody')}</p>
                </Notice>
              </div>
            )}
            <section className="panel stack" aria-label={t('baki.reviewTitle')}>
              <div className="spread">
                <span className="label">{t('baki.youPay')}</span>
                <Money paise={quote.amountPaise} className="hero-amount" strong />
              </div>
              <dl className="kv">
                <dt>{t('baki.to')}</dt>
                <dd>{co.merchant.name}</dd>
                <dt>{t('baki.from')}</dt>
                <dd>{t('baki.demoPayer', { name: co.customer.name })}</dd>
              </dl>
              <table className="data">
                <caption className="sr-only">{t('baki.allocationCaption')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('baki.goesTo')}</th>
                    <th scope="col" className="r">
                      {t('baki.colAmount')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quote.items.map((i) => (
                    <tr key={i.itemId}>
                      <td>
                        {i.kind === 'CURRENT' ? t('baki.todaysBill') : `${i.label} · ${fmtDate(i.date, locale)}`}
                        <span className="hint" style={{ display: 'block' }}>
                          {i.kind === 'CURRENT' ? t('baki.kindToday') : t('baki.kindOld')}
                        </span>
                      </td>
                      <td className="r">
                        <Money paise={i.amountPaise} />
                      </td>
                    </tr>
                  ))}
                  <tr className="total">
                    <td>{t('baki.total')}</td>
                    <td className="r">
                      <Money paise={quote.amountPaise} />
                    </td>
                  </tr>
                </tbody>
              </table>
              <dl className="kv">
                <dt>{t('baki.afterOld')}</dt>
                <dd>
                  <Money paise={quote.remainingOldPaise} />
                </dd>
              </dl>
              {quote.requiresMerchantApproval && (
                <Notice tone="info" title={t('baki.approvalNeededTitle')}>
                  <p>{t('baki.approvalNeededBody', { threshold: inr(co.thresholdPaise) })}</p>
                </Notice>
              )}
              <SimulationNote />
            </section>
            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block" onClick={confirm} disabled={busy} aria-busy={busy}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
                <span>
                  {t('baki.confirmCta')} <span className="amount">{inr(quote.amountPaise)}</span>
                </span>
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setStep('choose')} disabled={busy}>
                {t('common.back')}
              </button>
            </div>
          </>
        )}

        {step === 'result' && shown && (
          <ResultView co={co} p={shown} headRef={headRef} onStartOver={startOver} />
        )}
      </div>

      <DisputeSheet open={disputeOpen} onClose={() => setDisputeOpen(false)} co={co} onDone={() => void res.reload()} />
    </AppShell>
  );
}

function ResultView({ co, p, headRef, onStartOver }: { co: Extract<Checkout, { personaRequired: false }>; p: Payment; headRef: React.Ref<HTMLHeadingElement>; onStartOver: () => void }) {
  const { t, locale } = useI18n();
  if (p.status === 'CONFIRMED' && p.receiptId) {
    return (
      <>
        <Receipt
          headingRef={headRef}
          title={t('baki.paymentRecorded')}
          receiptId={p.receiptId}
          amountPaise={p.amountPaise}
          to={co.merchant.name}
          from={t('baki.demoPayer', { name: co.customer.name })}
          confirmedAt={p.confirmedAt}
          lines={p.items.map((i) => ({ label: i.kind === 'CURRENT' ? t('baki.todaysBill') : `${i.label} · ${fmtDate(i.date, locale)}`, paise: i.amountPaise }))}
          after={
            <dl className="kv">
              <dt className="kv-total">{t('baki.oldNowShort')}</dt>
              <dd className="kv-total">
                <Money paise={co.ledger.openOldPaise} />
              </dd>
              <dt>{t('baki.todayNowShort')}</dt>
              <dd>
                <Money paise={co.ledger.openCurrentPaise} />
              </dd>
            </dl>
          }
        />
        <p className="small muted">{t('baki.sameReceipt')}</p>
        <button type="button" className="btn btn-secondary" onClick={onStartOver}>
          {t('baki.backToBill')}
        </button>
      </>
    );
  }
  const map: Record<string, { tone: 'info' | 'warn' | 'bad'; title: string; body: string }> = {
    PROCESSING: { tone: 'info', title: t('baki.checking'), body: t('baki.checkingBody') },
    AWAITING_MERCHANT: { tone: 'info', title: t('baki.awaitingShop', { amount: inr(p.amountPaise) }), body: t('baki.awaitingShopBody') },
    FAILED: { tone: 'bad', title: t('baki.failed'), body: t('baki.failedBody') },
    REJECTED: { tone: 'warn', title: t('baki.rejected'), body: t('baki.rejectedBody', { reason: p.merchantDecision?.reason ?? '' }) },
    EXPIRED: { tone: 'warn', title: t('baki.expired'), body: t('baki.expiredBody') },
    NEEDS_REVIEW: { tone: 'warn', title: t('baki.needsReview'), body: t('baki.needsReviewBody') },
  };
  const m = map[p.status] ?? map.PROCESSING;
  return (
    <>
      <PageHeading ref={headRef} eyebrow={co.merchant.name}>
        {m.title}
      </PageHeading>
      <Notice tone={m.tone} icon={p.status === 'PROCESSING' || p.status === 'AWAITING_MERCHANT' ? 'clock' : undefined}>
        <div className="row" style={{ gap: 10 }}>
          {(p.status === 'PROCESSING' || p.status === 'AWAITING_MERCHANT') && <span className="spinner" aria-hidden="true" />}
          <p>{m.body}</p>
        </div>
      </Notice>
      <section className="panel">
        <dl className="kv">
          <dt>{t('baki.colAmount')}</dt>
          <dd>
            <Money paise={p.amountPaise} />
          </dd>
          <dt>{t('baki.paymentRef')}</dt>
          <dd className="receipt-id">{p.id}</dd>
        </dl>
      </section>
      {['FAILED', 'REJECTED', 'EXPIRED'].includes(p.status) && (
        <button type="button" className="btn btn-primary" onClick={onStartOver}>
          {t('baki.startAgain')}
        </button>
      )}
    </>
  );
}

function DisputeSheet({ open, onClose, co, onDone }: { open: boolean; onClose: () => void; co: Extract<Checkout, { personaRequired: false }>; onDone: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseWholeRupees(amount);
    if (p === null) {
      setFieldErr(t('baki.partialInvalid'));
      return;
    }
    setFieldErr(null);
    setBusy(true);
    setErr(null);
    try {
      await post(`/runs/${co.runId}/bakipay/disputes`, { checkoutRef: co.checkoutRef, amountPaise: p, claimedDate: date, note });
      onDone();
      onClose();
    } catch (e2) {
      setErr(e2 as ApiError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('baki.cashTitle')} id="cash">
      <form className="stack" onSubmit={submit} noValidate>
        <p className="muted">{t('baki.cashIntro')}</p>
        {co.customer.id === 'sunita' && (
          <div>
            <button
              type="button"
              className="chip-btn"
              onClick={() => {
                setAmount('500');
                setDate('Tue 24 Nov');
                setNote(t('baki.cashExampleNote'));
              }}
            >
              {t('baki.cashExample')}
            </button>
          </div>
        )}
        <div className="field">
          <label htmlFor="cash-amt">{t('baki.cashAmount')}</label>
          <input id="cash-amt" className="input input-money" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={fieldErr ? true : undefined} aria-describedby="cash-err" />
          <span id="cash-err" className="field-error" aria-live="polite">
            {fieldErr}
          </span>
        </div>
        <div className="field">
          <label htmlFor="cash-date">{t('baki.cashDate')}</label>
          <input id="cash-date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="cash-note">{t('baki.cashNote')}</label>
          <textarea id="cash-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} />
        </div>
        <Notice tone="info">
          <p>{t('baki.cashWhatHappens')}</p>
        </Notice>
        <InlineError error={err} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {t('baki.cashSubmit')}
        </button>
      </form>
    </Sheet>
  );
}
