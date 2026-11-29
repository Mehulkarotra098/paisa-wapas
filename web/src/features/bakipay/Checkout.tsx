import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import {
  AppShell,
  ErrorState,
  Icon,
  InlineError,
  Loading,
  Money,
  Notice,
  PageHeading,
  fmtDate,
  inr,
  isEmbedded,
} from '../../components/ui';
import { Receipt } from '../../components/receipt';
import { AILine } from '../../components/ailine';
import { Avatar, StatusChip, VerifiedTick } from '../../components/kit';
import { LiveQr } from '../../components/LiveQr';
import type { CashReport, Checkout, Payment, Quote } from './types';
import { CashCard, CashReportForm, NoticeList } from './cash';
import type { Key } from '../../locales/en';

type Choice = 'TODAY' | 'FULL' | 'PARTIAL';
type Loaded = Extract<Checkout, { personaRequired: false }>;
const statusRank = (s: Payment['status']) => (s === 'AWAITING_MERCHANT' ? 0 : s === 'PROCESSING' ? 1 : 2);

export function CheckoutPage() {
  const { checkoutRef = '' } = useParams();
  const { t, locale } = useI18n();
  const res = useResource(() => get<Checkout>(`/checkouts/${checkoutRef}`), [checkoutRef]);
  const co = res.data;
  useRunStream(co && !co.personaRequired ? co.runId : null, res.reload);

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
  const [cashOpen, setCashOpen] = useState(false);
  const [sentRef, setSentRef] = useState<string | null>(null);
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
          <PageHeading ref={headRef}>{t('baki.whoPays')}</PageHeading>
          <section className="pay-sheet gate-sheet">
            <div className="pay-merchant">
              <Avatar name={co.merchant.name} size={44} tone="navy" />
              <div className="pay-merchant-text">
                <span className="pay-merchant-name">
                  {co.merchant.name}
                  <VerifiedTick label={t('kit.verified')} />
                </span>
                <span className="pay-merchant-sub">{t('baki.billRef', { invoice: co.invoiceNo })}</span>
              </div>
            </div>
            <Notice tone="info" icon="lock" title={t('baki.gateTitle')}>
              <p>{t('baki.gateBody')}</p>
            </Notice>
            <button type="button" className="btn btn-primary btn-block btn-lg" onClick={choosePersona} disabled={busy !== null}>
              {busy === 'persona' && <span className="spinner" aria-hidden="true" />}
              {t('baki.continueAs', { name: co.personaOption.name })}
            </button>
          </section>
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
          {/* on the stage the scan card beside this panel already shows the live QR: one code on screen, not two */}
          {isEmbedded ? (
            <div className="scan-sheet scan-sheet-embedded" aria-hidden="true">
              <Icon name="qr" size={56} />
            </div>
          ) : (
            <div className="scan-sheet">
              <LiveQr checkoutRef={co.checkoutRef} size="lg" showCopy={false} />
            </div>
          )}
          <p className="small muted">{isEmbedded ? t('baki.scanHintEmbedded') : t('baki.scanHint')}</p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setScanned(true)}>
            <Icon name="qr" size={18} /> {t('console.simulateScan')}
          </button>
        </div>
      </AppShell>
    );
  }

  const L = co.ledger;
  const sug = co.suggestion;
  const waiting = co.cash.waiting;
  const lastCash = co.cash.lastConfirmed;
  // "was ₹1,150" only while the confirmed cash is the latest change to old dues
  const struck = lastCash && waiting.length === 0 && lastCash.oldAfterPaise === L.openOldPaise && lastCash.oldBeforePaise !== L.openOldPaise ? lastCash : null;
  const latestResolved = co.cash.reports[0] && ['CONFIRMED', 'DECLINED'].includes(co.cash.reports[0].status) && waiting.length === 0 ? co.cash.reports[0] : null;
  const openCash = () => {
    setNotice(null);
    setErr(null);
    setLater(false);
    setSentRef(null);
    setCashOpen(true);
  };
  const cashSent = (r: CashReport) => {
    setCashOpen(false);
    setSentRef(r.id);
    void res.reload();
  };
  const split = (amount: number) => ({ today: Math.min(amount, L.openCurrentPaise), old: Math.max(0, amount - L.openCurrentPaise) });
  const lastConfirmed = co.payments.find((x) => x.status === 'CONFIRMED');

  return (
    <AppShell module="BakiPay" persona={t('baki.persona', { name: co.customer.name })}>
      <div className={`page page-narrow stack ${step !== 'result' ? 'has-action-bar' : ''}`}>
        {step === 'bill' && (
          <>
            <PageHeading ref={headRef} eyebrow={t('baki.billRef', { invoice: co.invoiceNo })}>
              {t('baki.title')}
            </PageHeading>

            {lastConfirmed && lastConfirmed.receiptId && (
              <p className="proof-line" role="status">
                <Icon name="checkCircle" size={18} /> {t('baki.lastReceipt', { amount: inr(lastConfirmed.amountPaise), id: lastConfirmed.receiptId })}
              </p>
            )}
            <section className="pay-sheet bill-sheet" aria-labelledby="bal-h">
              <h2 id="bal-h" className="sr-only">
                {t('baki.balanceHeading')}
              </h2>
              <div className="pay-merchant">
                <Avatar name={co.merchant.name} size={44} tone="navy" />
                <div className="pay-merchant-text">
                  <span className="pay-merchant-name">
                    {co.merchant.name}
                    <VerifiedTick label={t('kit.verified')} />
                  </span>
                  <span className="pay-merchant-sub">{t('baki.payingAs', { name: co.customer.name })}</span>
                </div>
              </div>
              <div className="cash-balance pay-amount">
                <span className="pay-amount-label">{t('cash.dueNow')}</span>
                <Money paise={co.balance.dueNowPaise} className="cash-due pay-amount-value" strong />
                {co.balance.cashAwaitingPaise > 0 && (
                  <div className="pay-awaiting">
                    <StatusChip tone="warn" icon="clock">
                      {t('cash.awaiting')} · <Money paise={co.balance.cashAwaitingPaise} className="cash-awaiting-amount" />
                    </StatusChip>
                    <p className="small muted">{t('cash.leftIfConfirmed', { amount: co.balance.leftIfConfirmedPaise })}</p>
                  </div>
                )}
              </div>
              <div className="bill-lines">
                <div className="bill-line">
                  <span className="bill-line-label">
                    <span className="bill-dot bill-dot-today" aria-hidden="true" />
                    {t('baki.aaj')}
                  </span>
                  <Money paise={L.openCurrentPaise} strong />
                </div>
                <div className="bill-line">
                  <span className="bill-line-label">
                    <span className="bill-dot bill-dot-old" aria-hidden="true" />
                    {t('baki.baki')}
                  </span>
                  <span className="bill-line-amt">
                    {struck && (
                      <s className="money muted" aria-label={t('baki.wasAria', { amount: inr(struck.oldBeforePaise) })}>
                        {inr(struck.oldBeforePaise)}
                      </s>
                    )}
                    <Money paise={L.openOldPaise} strong />
                  </span>
                </div>
                {L.totalPaise > 0 && (
                  <div className="bill-bar" aria-hidden="true">
                    <span className="bill-bar-today" style={{ width: `${(L.openCurrentPaise / L.totalPaise) * 100}%` }} />
                    <span className="bill-bar-old" style={{ width: `${(L.openOldPaise / L.totalPaise) * 100}%` }} />
                  </div>
                )}
              </div>
              {L.old.length > 0 && (
                <div className="bill-items">
                  <button type="button" className="bill-items-btn" aria-expanded={showItems} aria-controls="old-items" onClick={() => setShowItems((v) => !v)}>
                    <Icon name="doc" size={16} />
                    {showItems ? t('baki.hideItems') : t('baki.showItems')}
                  </button>
                  {showItems && (
                    <table className="data bill-table" id="old-items">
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
                  {showItems && co.options.cash.available && !cashOpen && (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={openCash} style={{ paddingLeft: 0 }}>
                      {t('cash.ledgerLink')}
                    </button>
                  )}
                </div>
              )}
              <div className="pay-method">
                <span className="pay-method-icon" aria-hidden="true">
                  <Icon name="lock" size={18} />
                </span>
                <span className="pay-method-text">
                  <span className="pay-method-label">{t('baki.methodLabel')}</span>
                  <span className="pay-method-detail">{t('baki.methodDetail')}</span>
                </span>
              </div>
            </section>

            <div aria-live="polite" className="sr-only">
              {sentRef ? t('cash.sentLive', { ref: sentRef }) : ''}
            </div>
            {waiting.map((r) => (
              <CashCard key={r.id} r={r} side="customer" viewer={{ persona: `customer:${co.customer.id}` }} title={r.status === 'DISPUTED' ? t('cash.disputedTitle') : t('cash.reportedTitle')}>
                <p className="small">{r.status === 'DISPUTED' ? t('cash.disputedBody') : t('cash.waitingBody')}</p>
              </CashCard>
            ))}
            {latestResolved && (
              <CashCard
                r={latestResolved}
                side="customer"
                viewer={{ persona: `customer:${co.customer.id}` }}
                title={latestResolved.status === 'CONFIRMED' ? t('cash.confirmedTitle', { amount: latestResolved.amountPaise }) : t('cash.declinedTitle')}
              >
                <p className="small">{latestResolved.status === 'CONFIRMED' ? t('cash.confirmedBody') : t('cash.declinedBody')}</p>
              </CashCard>
            )}
            {co.notifications.length > 0 && (
              <section className="panel panel-tight stack-sm" aria-labelledby="upd-h">
                <h2 id="upd-h" className="small">
                  {t('cash.updates')}
                </h2>
                <NoticeList items={co.notifications.slice(0, 3)} />
              </section>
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
              !sug ? (
                co.options.cash.available && !cashOpen && (
                  <div className="link-row">
                    <button type="button" className="btn btn-quiet btn-sm" aria-controls="cash-panel" onClick={openCash}>
                      {t('cash.iPaidCash')}
                    </button>
                  </div>
                )
              ) : (
                <>
                  <AILine
                    runId={co.runId}
                    decision="baki-suggest"
                    aiRef={co.checkoutRef}
                    version={`${L.ledgerVersion}-${waiting.map((r) => r.id).join('.')}-${sug.amountPaise}`}
                    lang="hi-Latn"
                    gloss={t(`baki.sug.${sug.reasonCode}` as Key, {
                      name: co.customer.name,
                      amount: inr(sug.amountPaise),
                      total: inr(L.totalPaise),
                      old: inr(L.openOldPaise),
                      today: inr(L.openCurrentPaise),
                    })}
                  />

                  <div className="action-bar sticky-mobile">
                    <button type="button" className="btn btn-primary btn-block btn-lg" disabled={busy !== null} aria-busy={busy === 'suggested'} onClick={() => payNow('suggested', sug.choice, sug.choice === 'PARTIAL' ? sug.amountPaise : undefined)}>
                      {busy === 'suggested' ? <span className="spinner" aria-hidden="true" /> : null}
                      {t('baki.payAmount', { amount: inr(sug.amountPaise) })}
                    </button>
                    <p className="small muted split-line">
                      {split(sug.amountPaise).old > 0
                        ? t('baki.splitLine', { today: inr(split(sug.amountPaise).today), old: inr(split(sug.amountPaise).old), shop: co.merchant.name })
                        : t('baki.splitLineToday', { today: inr(split(sug.amountPaise).today), shop: co.merchant.name })}
                    </p>
                  </div>

                  <div className="link-row opt-row">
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
                    {co.options.cash.available && (
                      <button type="button" className="btn btn-quiet btn-sm" aria-expanded={cashOpen} aria-controls="cash-panel" onClick={() => (cashOpen ? setCashOpen(false) : openCash())}>
                        {t('cash.iPaidCash')}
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

            {cashOpen && (
              <div id="cash-panel">
                <CashReportForm
                  runId={co.runId}
                  target={{ checkoutRef: co.checkoutRef }}
                  shopName={co.merchant.name}
                  defaultAmount={co.customer.payerType === 'PARTS' ? '500' : ''}
                  onSent={cashSent}
                  onCancel={() => setCashOpen(false)}
                />
              </div>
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
            <section className="pay-sheet stack" aria-label={t('baki.reviewTitle')}>
              <div className="pay-merchant">
                <Avatar name={co.merchant.name} size={44} tone="navy" />
                <div className="pay-merchant-text">
                  <span className="pay-merchant-name">
                    {co.merchant.name}
                    <VerifiedTick label={t('kit.verified')} />
                  </span>
                  <span className="pay-merchant-sub">{t('baki.payingAs', { name: co.customer.name })}</span>
                </div>
              </div>
              <div className="pay-amount">
                <span className="pay-amount-label">{t('baki.youPay')}</span>
                <Money paise={quote.amountPaise} className="pay-amount-value" strong />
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
              <p className="small muted">{t('baki.testNote')}</p>
            </section>
            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block btn-lg" onClick={confirmReviewed} disabled={busy !== null}>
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
                <span className="soundbox-line-icon" aria-hidden="true">
                  <Icon name="speaker" size={16} />
                </span>
                {t('baki.soundboxLine', { amount: inr(p.amountPaise) })}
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
