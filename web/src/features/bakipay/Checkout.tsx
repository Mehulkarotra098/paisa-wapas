import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import {
  AppShell,
  Badge,
  ErrorState,
  Icon,
  InlineError,
  Loading,
  Money,
  Notice,
  PageHeading,
  SimulationNote,
  fmtDate,
  inr,
  isEmbedded,
} from '../../components/ui';
import { Receipt } from '../../components/receipt';
import type { Checkout, Payment, Quote } from './types';
import type { Key } from '../../locales/en';

type Choice = 'TODAY' | 'FULL' | 'PARTIAL';
type Loaded = Extract<Checkout, { personaRequired: false }>;
const statusRank = (s: Payment['status']) => (s === 'AWAITING_MERCHANT' ? 0 : s === 'PROCESSING' ? 1 : 2);

export function CheckoutPage() {
  const { checkoutRef = '' } = useParams();
  const { t, locale } = useI18n();
  const res = useResource(() => get<Checkout>(`/checkouts/${checkoutRef}`), [checkoutRef]);
  const co = res.data;
  useRunStream(co?.runId, res.reload);

  const [scanned, setScanned] = useState(!isEmbedded);
  const [step, setStep] = useState<'bill' | 'review' | 'result'>('bill');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [showItems, setShowItems] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const [customErr, setCustomErr] = useState<string | null>(null);
  const [wrongOpen, setWrongOpen] = useState(false);
  const [later, setLater] = useState(false);
  const keyRef = useRef<string | null>(null);

  const active = co && !co.personaRequired ? co.activePayment : null;
  const shown = payment ?? active;
  const headRef = useFocusHeading<HTMLHeadingElement>(`${checkoutRef}-${scanned}-${step}-${co?.personaRequired}-${step === 'result' ? shown?.status : ''}`);

  useEffect(() => {
    if (active && step !== 'result') {
      setScanned(true);
      setStep('result');
    }
  }, [active, step]);

  // a processing payment is resolved through the safe status endpoint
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

  // live server state (merchant approval etc.); a status only moves forward
  useEffect(() => {
    if (!co || co.personaRequired || !payment) return;
    const fresh = co.payments.find((p) => p.id === payment.id);
    if (fresh && statusRank(fresh.status) > statusRank(payment.status)) setPayment(fresh);
  }, [co, payment]);

  const choosePersona = async () => {
    setBusy('persona');
    try {
      await post('/demo/session/persona', { checkoutRef });
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };

  const getQuote = useCallback(
    async (choice: Choice, amountPaise?: number) => {
      const out = await post<{ quote: Quote }>(`/runs/${co!.runId}/bakipay/quotes`, { checkoutRef, choice, amountPaise });
      keyRef.current = newKey('confirm');
      setQuote(out.quote);
      return out.quote;
    },
    [co, checkoutRef],
  );

  const confirmQuote = async (q: Quote) => {
    const out = await post<{ payment: Payment }>(`/runs/${co!.runId}/bakipay/payments/confirm`, {
      quoteId: q.id,
      quoteVersion: q.quoteVersion,
      idempotencyKey: keyRef.current,
      confirmation: 'approve',
    });
    setPayment(out.payment);
    setStep('result');
    void res.reload();
  };

  /** One tap on a button that names the exact amount, with the split shown beside it, is the customer's confirmation. */
  const payNow = async (name: string, choice: Choice, amountPaise?: number) => {
    setErr(null);
    setNotice(null);
    setLater(false);
    setBusy(name);
    try {
      const q = await getQuote(choice, amountPaise);
      await confirmQuote(q);
    } catch (e) {
      const ae = e as ApiError;
      if (ae.code === 'QUOTE_STALE') {
        setNotice(t('err.QUOTE_STALE'));
        void res.reload();
      } else setErr(ae);
    } finally {
      setBusy(null);
    }
  };

  const reviewCustom = async () => {
    const p = custom ? parseWholeRupees(custom) : null;
    if (p === null) return setCustomErr(t('baki.partialInvalid'));
    setCustomErr(null);
    setBusy('custom');
    setErr(null);
    try {
      await getQuote('PARTIAL', p);
      setStep('review');
    } catch (e) {
      const ae = e as ApiError;
      if (['PARTIAL_BELOW_TODAY', 'OVERPAYMENT', 'WHOLE_RUPEES_ONLY', 'AMOUNT_INVALID'].includes(ae.code)) setCustomErr(t(`err.${ae.code}` as Key));
      else setErr(ae);
    } finally {
      setBusy(null);
    }
  };

  const confirmReviewed = async () => {
    if (!quote) return;
    setBusy('confirm');
    setErr(null);
    try {
      await confirmQuote(quote);
    } catch (e) {
      const ae = e as ApiError;
      if (ae.code === 'QUOTE_STALE') {
        try {
          await getQuote(quote.choice, quote.choice === 'PARTIAL' ? quote.amountPaise : undefined);
          setNotice(t('err.QUOTE_STALE'));
          void res.reload();
        } catch (e2) {
          setErr(e2 as ApiError);
          setStep('bill');
        }
      } else setErr(ae);
    } finally {
      setBusy(null);
    }
  };

  const startOver = () => {
    setPayment(null);
    setQuote(null);
    setCustom(null);
    setStep('bill');
    void res.reload();
  };

  if (res.loading && !co) {
    return (
      <AppShell module="BakiPay">
        <div className="page page-narrow">
          <Loading label={t('baki.loadingLedger')} />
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

  /* shared or anonymous scan: shop and bill number only */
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
          <button type="button" className="btn btn-primary btn-block" onClick={choosePersona} disabled={busy !== null}>
            {t('baki.continueAs', { name: co.personaOption.name })}
          </button>
          <InlineError error={err} />
        </div>
      </AppShell>
    );
  }

  if (!scanned) {
    return (
      <AppShell module="BakiPay" persona={t('baki.persona', { name: co.customer.name })}>
        <div className="page page-narrow stack" style={{ alignItems: 'center', textAlign: 'center' }}>
          <PageHeading ref={headRef} eyebrow={co.merchant.name}>
            {t('baki.scanTitle')}
          </PageHeading>
          <ScanQr value={co.checkoutRef} />
          <p className="small muted">{t('baki.scanHint')}</p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setScanned(true)}>
            <Icon name="qr" size={18} /> {t('console.simulateScan')}
          </button>
        </div>
      </AppShell>
    );
  }

  const L = co.ledger;
  const sug = co.suggestion;
  const lastCorrection = co.corrections[co.corrections.length - 1];
  const rejected = co.lastDispute && co.lastDispute.status === 'REJECTED' ? co.lastDispute : null;
  const split = (amount: number) => ({ today: Math.min(amount, L.openCurrentPaise), old: Math.max(0, amount - L.openCurrentPaise) });
  const lastConfirmed = co.payments.find((x) => x.status === 'CONFIRMED');

  return (
    <AppShell module="BakiPay" persona={t('baki.persona', { name: co.customer.name })}>
      <div className={`page page-narrow stack ${step !== 'result' ? 'has-action-bar' : ''}`}>
        {step === 'bill' && (
          <>
            <PageHeading ref={headRef} eyebrow={co.merchant.name} sub={t('baki.billRef', { invoice: co.invoiceNo })}>
              {t('baki.title')}
            </PageHeading>

            {lastConfirmed && lastConfirmed.receiptId && (
              <p className="soundbox-line" role="status">
                <Icon name="checkCircle" size={18} /> {t('baki.lastReceipt', { amount: inr(lastConfirmed.amountPaise), id: lastConfirmed.receiptId })}
              </p>
            )}
            <section className="panel stack" aria-labelledby="bal-h">
              <h2 id="bal-h" className="sr-only">
                {t('baki.balanceHeading')}
              </h2>
              <div className="spread">
                <span className="label">{t('baki.aaj')}</span>
                <Money paise={L.openCurrentPaise} className="choice-amount" strong />
              </div>
              <div className="spread" style={{ alignItems: 'flex-end' }}>
                <span className="label">{t('baki.baki')}</span>
                <span className="stack-sm" style={{ alignItems: 'flex-end', gap: 0 }}>
                  {lastCorrection && !co.dispute && (
                    <s className="money muted" aria-label={t('baki.wasAria', { amount: inr(lastCorrection.oldBeforePaise) })}>
                      {inr(lastCorrection.oldBeforePaise)}
                    </s>
                  )}
                  <Money paise={L.openOldPaise} className="hero-amount" strong />
                </span>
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
                          <th scope="col">{t('baki.colDate')}</th>
                          <th scope="col">{t('baki.colItem')}</th>
                          <th scope="col" className="r">
                            {t('baki.colOpen')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {L.old.map((i) => (
                          <tr key={i.id}>
                            <td className="num">{fmtDate(i.date, locale)}</td>
                            <td>{i.label}</td>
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

            {co.dispute && (
              <div className="hold-card" role="status">
                <div className="spread">
                  <strong>{t('baki.holdTitle', { amount: inr(co.dispute.amountPaise) })}</strong>
                  <Badge tone="warn">{t('status.held')}</Badge>
                </div>
                <p>{t('baki.holdBody', { name: co.customer.name, date: co.dispute.claimedDate || t('baki.someDay'), note: co.dispute.note })}</p>
                <p className="small">{t('baki.holdNext', { today: inr(L.openCurrentPaise), after: inr(co.dispute.oldBeforePaise - co.dispute.amountPaise) })}</p>
              </div>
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
            {notice && (
              <div role="alert">
                <Notice tone="warn" title={notice}>
                  <p>{t('baki.staleBody')}</p>
                </Notice>
              </div>
            )}

            {L.totalPaise === 0 ? (
              <Notice tone="ok" title={t('baki.allClear')}>
                <p>{t('baki.allClearBody')}</p>
              </Notice>
            ) : (
              sug && (
                <>
                  <div className="ai-line">
                    <span className="ai-avatar" aria-hidden="true">
                      <Icon name="info" size={16} />
                    </span>
                    <div className="stack-sm" style={{ gap: 4 }}>
                      <p>
                        {t(`baki.sug.${sug.reasonCode}` as Key, {
                          name: co.customer.name,
                          amount: inr(sug.amountPaise),
                          total: inr(L.totalPaise),
                          old: inr(L.openOldPaise),
                          today: inr(L.openCurrentPaise),
                        })}
                      </p>
                      <span className="hint">{t('baki.sugTag')}</span>
                    </div>
                  </div>

                  <div className="action-bar sticky-mobile">
                    <button type="button" className="btn btn-primary btn-block" disabled={busy !== null} aria-busy={busy === 'suggested'} onClick={() => payNow('suggested', sug.choice, sug.choice === 'PARTIAL' ? sug.amountPaise : undefined)}>
                      {busy === 'suggested' ? <span className="spinner" aria-hidden="true" /> : null}
                      {t('baki.payAmount', { amount: inr(sug.amountPaise) })}
                    </button>
                    <p className="small muted split-line">
                      {split(sug.amountPaise).old > 0
                        ? t('baki.splitLine', { today: inr(split(sug.amountPaise).today), old: inr(split(sug.amountPaise).old), shop: co.merchant.name })
                        : t('baki.splitLineToday', { today: inr(split(sug.amountPaise).today), shop: co.merchant.name })}
                    </p>
                  </div>

                  <div className="link-row">
                    {sug.choice !== 'TODAY' && co.options.today.available && (
                      <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => payNow('today', 'TODAY')}>
                        {t('baki.payTodayOnly', { amount: inr(L.openCurrentPaise) })}
                      </button>
                    )}
                    {sug.choice !== 'FULL' && co.options.full.available && (
                      <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => payNow('full', 'FULL')}>
                        {t('baki.payFull', { amount: inr(L.totalPaise) })}
                      </button>
                    )}
                    {co.options.partial.available && custom === null && (
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCustom('')}>
                        {t('baki.optPartial')}
                      </button>
                    )}
                    {!co.dispute && L.openOldPaise > 0 && (
                      <button type="button" className="btn btn-quiet btn-sm" aria-expanded={wrongOpen} aria-controls="wrong-panel" onClick={() => setWrongOpen((v) => !v)}>
                        {t('baki.thisIsWrong')}
                      </button>
                    )}
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => {
                        setNotice(null);
                        setErr(null);
                        setLater(true);
                      }}
                    >
                      {t('baki.later')}
                    </button>
                  </div>
                </>
              )
            )}

            {later && (
              <Notice tone="info" title={t('baki.laterTitle')}>
                <p>{t('baki.laterBody')}</p>
              </Notice>
            )}

            {custom !== null && (
              <div className="panel panel-tight stack-sm">
                <div className="field">
                  <label htmlFor="partial">{t('baki.partialLabel')}</label>
                  <input id="partial" className="input input-money" inputMode="numeric" autoComplete="off" value={custom} onChange={(e) => setCustom(e.target.value)} aria-invalid={customErr ? true : undefined} aria-describedby="partial-hint partial-err" />
                  <span id="partial-hint" className="hint">
                    {t('baki.partialHint', { today: inr(L.openCurrentPaise) })}
                  </span>
                  <span id="partial-err" className="field-error" aria-live="polite">
                    {customErr}
                  </span>
                </div>
                <button type="button" className="btn btn-secondary" onClick={reviewCustom} disabled={busy !== null}>
                  {t('baki.reviewCta')}
                </button>
              </div>
            )}

            {wrongOpen && !co.dispute && (
              <WrongPanel
                co={co}
                onDone={() => {
                  setWrongOpen(false);
                  void res.reload();
                }}
              />
            )}
            <InlineError error={err} />
          </>
        )}

        {step === 'review' && quote && (
          <>
            <PageHeading ref={headRef} eyebrow={co.merchant.name}>
              {t('baki.reviewTitle')}
            </PageHeading>
            {notice && (
              <div role="alert">
                <Notice tone="warn" title={notice}>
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
              <button type="button" className="btn btn-primary btn-block" onClick={confirmReviewed} disabled={busy !== null}>
                {busy === 'confirm' ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
                <span>{t('baki.payAmount', { amount: inr(quote.amountPaise) })}</span>
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setStep('bill')} disabled={busy !== null}>
                {t('common.back')}
              </button>
            </div>
          </>
        )}

        {step === 'result' && shown && <ResultView co={co} p={shown} headRef={headRef} onStartOver={startOver} />}
      </div>
    </AppShell>
  );
}

function ScanQr({ value }: { value: string }) {
  const { t } = useI18n();
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(value, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#002E6E', light: '#FFFFFF' } })
      .then(setSvg)
      .catch(() => setSvg(''));
  }, [value]);
  return <div className="qr-big" role="img" aria-label={t('console.qrAria')} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function WrongPanel({ co, onDone }: { co: Loaded; onDone: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState(co.customer.payerType === 'PARTS' ? '500' : '');
  const [otherDay, setOtherDay] = useState<string | null>(null);
  const [notSure, setNotSure] = useState(false);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (date: string, note: string) => {
    const p = parseWholeRupees(amount);
    if (p === null) return setFieldErr(t('baki.partialInvalid'));
    setFieldErr(null);
    setBusy(true);
    setErr(null);
    try {
      await post(`/runs/${co.runId}/bakipay/disputes`, { checkoutRef: co.checkoutRef, amountPaise: p, claimedDate: date, note });
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section id="wrong-panel" className="panel stack-sm" aria-labelledby="wrong-h">
      <h2 id="wrong-h">{t('baki.wrongTitle')}</h2>
      <div className="field">
        <label htmlFor="cash-amt">{t('baki.cashAmount')}</label>
        <input id="cash-amt" className="input input-money" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={fieldErr ? true : undefined} aria-describedby="cash-err" />
        <span id="cash-err" className="field-error" aria-live="polite">
          {fieldErr}
        </span>
      </div>
      <p className="label">{t('baki.wrongWhen', { amount: amount ? `₹${amount}` : '' })}</p>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="chip-btn" disabled={busy} onClick={() => send(t('baki.chipTuesday'), t('baki.chipCashNote'))}>
          {t('baki.chipTuesdayCash')}
        </button>
        <button type="button" className="chip-btn" disabled={busy} onClick={() => setOtherDay('')}>
          {t('baki.chipAnotherDay')}
        </button>
        <button type="button" className="chip-btn" disabled={busy} onClick={() => setNotSure(true)}>
          {t('baki.chipNotSure')}
        </button>
      </div>
      {otherDay !== null && (
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="cash-date">{t('baki.cashDate')}</label>
            <input id="cash-date" className="input" value={otherDay} onChange={(e) => setOtherDay(e.target.value)} />
          </div>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => send(otherDay, t('baki.chipCashNote'))}>
            {t('baki.cashSubmit')}
          </button>
        </div>
      )}
      {notSure && (
        <Notice tone="info">
          <p>{t('baki.notSureBody', { today: inr(co.ledger.openCurrentPaise) })}</p>
        </Notice>
      )}
      <p className="small muted">{t('baki.cashWhatHappens')}</p>
      <InlineError error={err} />
    </section>
  );
}

function ResultView({ co, p, headRef, onStartOver }: { co: Loaded; p: Payment; headRef: React.Ref<HTMLHeadingElement>; onStartOver: () => void }) {
  const { t, locale } = useI18n();
  if (p.status === 'CONFIRMED' && p.receiptId) {
    return (
      <>
        <Receipt
          headingRef={headRef}
          title={t('baki.received', { amount: inr(p.amountPaise) })}
          receiptId={p.receiptId}
          amountPaise={p.amountPaise}
          to={co.merchant.name}
          from={t('baki.demoPayer', { name: co.customer.name })}
          confirmedAt={p.confirmedAt}
          lines={p.items.map((i) => ({ label: i.kind === 'CURRENT' ? t('baki.todaysBill') : `${i.label} · ${fmtDate(i.date, locale)}`, paise: i.amountPaise }))}
          after={
            <>
              <dl className="kv">
                <dt className="kv-total">{t('baki.bakiNow')}</dt>
                <dd className="kv-total">
                  <Money paise={co.ledger.openOldPaise} />
                </dd>
                <dt>{t('baki.todayNowShort')}</dt>
                <dd>
                  <Money paise={co.ledger.openCurrentPaise} />
                </dd>
              </dl>
              <p className="soundbox-line">
                <Icon name="speaker" size={18} /> {t('baki.soundboxLine', { amount: inr(p.amountPaise) })}
              </p>
            </>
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
