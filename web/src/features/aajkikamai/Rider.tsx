import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Explanation, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, SimulationNote, fmtDate, inr } from '../../components/ui';
import { Receipt } from '../../components/receipt';

interface Earning {
  id: string;
  platform: 'swiggy' | 'rapido';
  ref: string;
  date: string;
  amountPaise: number;
  state: 'ELIGIBLE' | 'REVERSED';
  reversal?: { at: string; reason: string };
}
interface Release {
  id: string;
  amountPaise: number;
  feePaise: number;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED';
  receiptId?: string;
  failureCode?: string;
  createdAt: string;
  confirmedAt?: string;
  balanceAfterPaise?: number;
  destination: string;
}
interface Summary {
  grossPaise: number;
  verifiedPaise: number;
  underReviewPaise: number;
  capPaise: number;
  releasedPaise: number;
  reservedPaise: number;
  availablePaise: number;
  remainingVerifiedPaise: number;
  outsideCapPaise: number;
  retainedForSettlementPaise: number;
  byPlatform: { platform: 'swiggy' | 'rapido'; count: number; grossPaise: number; verifiedPaise: number; underReviewPaise: number }[];
}
interface RiderView {
  runId: string;
  variant: 'normal' | 'reversed';
  rider: { name: string; balancePaise: number; openingBalancePaise: number; needPaise: number };
  window: { id: string; version: number; label: string; nextSettlement: string };
  summary: Summary;
  earnings: Earning[];
  reversed: Earning[];
  releases: Release[];
  activeRelease: Release | null;
  disputes: { id: string; earningId: string; amountPaise: number; evidenceRefs: string[]; status: string; createdAt: string }[];
  exceptions: { id: string; overReleasedPaise: number; status: string; note: string }[];
  destination: string;
  feePaise: number;
  explanation: { path: string; reasonCode: string; params: Record<string, number | string>; evidenceIds: string[] };
}
interface QuoteOut {
  quote: { id: string; amountPaise: number; feePaise: number; windowVersion: number; availableAfterPaise: number; underReviewPaise: number; destination: string; earningCount: number };
  retainedAfterPaise: number;
  remainingVerifiedAfterPaise: number;
  balanceAfterPaise: number;
}

const PLATFORM = { swiggy: 'Swiggy', rapido: 'Rapido' } as const;

export function RiderPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t, locale } = useI18n();
  const res = useResource(() => get<RiderView>(`/runs/${runId}/aajkikamai`), [runId]);
  useRunStream(runId, res.reload);
  const v = res.data;
  const [step, setStep] = useState<'home' | 'review' | 'result'>('home');
  const [amount, setAmount] = useState('');
  const [amountErr, setAmountErr] = useState<string | null>(null);
  const [q, setQ] = useState<QuoteOut | null>(null);
  const [rel, setRel] = useState<Release | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [showTrips, setShowTrips] = useState(false);
  const keyRef = useRef<string | null>(null);

  useEffect(() => {
    if (v && amount === '' && v.summary.availablePaise > 0) setAmount(String(v.summary.availablePaise / 100));
  }, [v, amount]);
  const shown = rel ?? v?.activeRelease ?? null;
  const headRef = useFocusHeading<HTMLHeadingElement>(`${runId}-${step}-${step === 'result' ? shown?.status : ''}`);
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
              await post('/demo/session/persona', { runId, persona: 'rider:imran' });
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

  const review = async () => {
    setErr(null);
    const p = parseWholeRupees(amount);
    if (p === null) return setAmountErr(t('ak.amountInvalid'));
    if (p > S.availablePaise) return setAmountErr(t('ak.amountTooHigh', { max: inr(S.availablePaise) }));
    setAmountErr(null);
    setBusy(true);
    try {
      const out = await post<QuoteOut>(`/runs/${runId}/aajkikamai/quotes`, { amountPaise: p });
      keyRef.current = newKey('release');
      setQ(out);
      setStep('review');
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    if (!q) return;
    setBusy(true);
    setErr(null);
    try {
      const out = await post<{ release: Release }>(`/runs/${runId}/aajkikamai/releases/confirm`, {
        quoteId: q.quote.id,
        windowVersion: q.quote.windowVersion,
        idempotencyKey: keyRef.current,
        confirmation: 'approve',
      });
      setRel(out.release);
      setStep('result');
      void res.reload();
    } catch (e) {
      const ae = e as ApiError;
      setErr(ae);
      if (ae.code === 'QUOTE_STALE' || ae.code === 'ABOVE_AVAILABLE') {
        setStep('home');
        setAmount('');
        void res.reload();
      }
    } finally {
      setBusy(false);
    }
  };
  const done = () => {
    setRel(null);
    setQ(null);
    setAmount('');
    setStep('home');
    void res.reload();
  };

  const rev = v.reversed[0];
  const dispute = rev ? v.disputes.find((d) => d.earningId === rev.id) : undefined;

  return (
    <AppShell module="AajKiKamai" persona={t('ak.personaBalance', { balance: inr(v.rider.balancePaise) })}>
      <div className={`page page-narrow stack ${step !== 'result' ? 'has-action-bar' : ''}`}>
        {step === 'home' && (
          <>
            <PageHeading ref={headRef} eyebrow={t('ak.eyebrow', { window: v.window.label })}>
              {t('ak.title')}
            </PageHeading>
            {v.exceptions.map((x) => (
              <Notice key={x.id} tone="warn" title={t('ak.reconTitle')}>
                <p>{t('ak.reconBody', { amount: inr(x.overReleasedPaise) })}</p>
              </Notice>
            ))}
            <section className="panel stack" aria-labelledby="avail-h">
              <div className="stack-sm">
                <h2 id="avail-h" className="label">
                  {t('ak.available')}
                </h2>
                <Money paise={S.availablePaise} className="hero-amount" strong />
                <p className="small muted">{t('ak.availableHint')}</p>
              </div>
              <table className="data">
                <caption className="sr-only">{t('ak.breakdownCaption')}</caption>
                <tbody>
                  {S.byPlatform.map((p) => (
                    <tr key={p.platform}>
                      <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--text)', fontWeight: 500 }}>
                        {PLATFORM[p.platform]}
                        <span className="hint" style={{ display: 'block' }}>
                          {t(p.platform === 'swiggy' ? 'ak.deliveries' : 'ak.rides', { n: p.count })}
                        </span>
                      </th>
                      <td className="r">
                        <Money paise={p.grossPaise} />
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--text)' }}>
                      {t('ak.verified')}
                    </th>
                    <td className="r">
                      <Money paise={S.verifiedPaise} strong />
                    </td>
                  </tr>
                  {S.underReviewPaise > 0 && (
                    <tr>
                      <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--warn-fg)' }}>
                        {t('ak.underReview')}
                        <span className="hint" style={{ display: 'block' }}>
                          {v.reversed.map((e) => e.ref).join(', ')}
                        </span>
                      </th>
                      <td className="r">
                        <Money paise={S.underReviewPaise} />
                      </td>
                    </tr>
                  )}
                  {S.releasedPaise > 0 && (
                    <tr>
                      <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--text)', fontWeight: 500 }}>
                        {t('ak.alreadyReleased')}
                      </th>
                      <td className="r">
                        −<Money paise={S.releasedPaise} />
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--text)', fontWeight: 500 }}>
                      {t('ak.staysForSettlement')}
                      <span className="hint" style={{ display: 'block' }}>
                        {v.window.nextSettlement}
                      </span>
                    </th>
                    <td className="r">
                      <Money paise={S.retainedForSettlementPaise} />
                    </td>
                  </tr>
                </tbody>
              </table>
              <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} aria-expanded={showTrips} aria-controls="trips" onClick={() => setShowTrips((x) => !x)}>
                {showTrips ? t('ak.hideTrips') : t('ak.showTrips', { n: v.earnings.length })}
              </button>
              {showTrips && (
                <div id="trips" style={{ maxHeight: 280, overflow: 'auto' }} tabIndex={0} aria-label={t('ak.tripsAria')}>
                  <table className="data">
                    <caption className="sr-only">{t('ak.tripsAria')}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t('ak.colTrip')}</th>
                        <th scope="col">{t('ak.colDate')}</th>
                        <th scope="col" className="r">
                          {t('ak.colAmount')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.earnings.map((e) => (
                        <tr key={e.id}>
                          <td>
                            {PLATFORM[e.platform]} {e.ref} {e.state === 'REVERSED' && <Badge tone="warn">{t('status.underReview')}</Badge>}
                          </td>
                          <td className="num">{fmtDate(e.date, locale)}</td>
                          <td className="r">
                            <Money paise={e.amountPaise} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {rev && (
              <section className="panel stack-sm" aria-labelledby="hold-h" style={{ borderColor: 'var(--warn-line)', background: 'var(--warn-bg)' }}>
                <div className="spread">
                  <h2 id="hold-h" style={{ color: 'var(--warn-fg)' }}>
                    {t('ak.holdTitle', { amount: inr(rev.amountPaise) })}
                  </h2>
                  <Badge tone="warn">{dispute ? t('ak.disputeSent') : t('status.underReview')}</Badge>
                </div>
                <p>{t('ak.holdBody', { amount: inr(rev.amountPaise), ref: rev.ref, date: fmtDate(rev.date, locale) })}</p>
                <div className="row">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWhyOpen(true)}>
                    {t('ak.seeWhy')}
                  </button>
                  {!dispute && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDisputeOpen(true)}>
                      {t('ak.openDispute')}
                    </button>
                  )}
                </div>
                {dispute && <p className="small">{t('ak.disputeStatus', { id: dispute.id })}</p>}
              </section>
            )}

            <Explanation reasonCode={v.explanation.reasonCode} params={v.explanation.params} evidenceIds={v.explanation.evidenceIds} path={v.explanation.path} />

            {S.availablePaise > 0 ? (
              <section className="panel stack" aria-labelledby="amt-h">
                <h2 id="amt-h">{t('ak.howMuch')}</h2>
                <div className="field">
                  <label htmlFor="amt">{t('ak.amountLabel')}</label>
                  <input id="amt" className="input input-money" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={amountErr ? true : undefined} aria-describedby="amt-hint amt-err" />
                  <span id="amt-hint" className="hint">
                    {t('ak.amountHint', { max: inr(S.availablePaise) })}
                  </span>
                  <span id="amt-err" className="field-error" aria-live="polite">
                    {amountErr}
                  </span>
                </div>
                <div className="row">
                  <button type="button" className="chip-btn" onClick={() => setAmount(String(S.availablePaise / 100))}>
                    {t('ak.useMax', { max: inr(S.availablePaise) })}
                  </button>
                  {v.rider.needPaise <= S.availablePaise && (
                    <button type="button" className="chip-btn" onClick={() => setAmount(String(v.rider.needPaise / 100))}>
                      {t('ak.useNeed', { amount: inr(v.rider.needPaise) })}
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <Notice tone="info" title={t('ak.nothingAvailable')}>
                <p>{t('ak.nothingAvailableBody', { settlement: v.window.nextSettlement })}</p>
              </Notice>
            )}
            <InlineError error={err} />
            {S.availablePaise > 0 && (
              <div className="action-bar sticky-mobile">
                <button type="button" className="btn btn-primary btn-block" onClick={review} disabled={busy}>
                  {busy && <span className="spinner" aria-hidden="true" />}
                  {t('ak.reviewCta')}
                </button>
              </div>
            )}
            <p className="small muted">{t('ak.notALoan')}</p>
          </>
        )}

        {step === 'review' && q && (
          <>
            <PageHeading ref={headRef} eyebrow={t('ak.reviewEyebrow')}>
              {t('ak.reviewTitle')}
            </PageHeading>
            <section className="panel stack">
              <div className="spread">
                <span className="label">{t('ak.youReceive')}</span>
                <Money paise={q.quote.amountPaise} className="hero-amount" strong />
              </div>
              <dl className="kv">
                <dt>{t('ak.fee')}</dt>
                <dd>
                  <Money paise={q.quote.feePaise} /> <span className="hint">{t('ak.feeDemo')}</span>
                </dd>
                <dt>{t('ak.destination')}</dt>
                <dd>{q.quote.destination}</dd>
                <dt>{t('ak.balanceAfter')}</dt>
                <dd>
                  <Money paise={q.balanceAfterPaise} />
                </dd>
              </dl>
              <hr className="divider" />
              <h3 className="small muted">{t('ak.afterThis')}</h3>
              <dl className="kv">
                <dt>{t('ak.stillAvailable')}</dt>
                <dd>
                  <Money paise={q.quote.availableAfterPaise} />
                </dd>
                <dt>{t('ak.staysForSettlement')}</dt>
                <dd>
                  <Money paise={q.retainedAfterPaise} />
                </dd>
                <dt className="kv-total">{t('ak.remainingVerified')}</dt>
                <dd className="kv-total">
                  <Money paise={q.remainingVerifiedAfterPaise} />
                </dd>
                {q.quote.underReviewPaise > 0 && (
                  <>
                    <dt>{t('ak.underReviewSeparate')}</dt>
                    <dd>
                      <Money paise={q.quote.underReviewPaise} />
                    </dd>
                  </>
                )}
              </dl>
              <SimulationNote />
            </section>
            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block" onClick={confirm} disabled={busy}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
                <span>
                  {t('ak.confirmCta')} <span className="amount">{inr(q.quote.amountPaise)}</span>
                </span>
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setStep('home')} disabled={busy}>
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
                  title={t('ak.released')}
                  receiptId={shown.receiptId}
                  amountPaise={shown.amountPaise}
                  to={shown.destination}
                  confirmedAt={shown.confirmedAt}
                  lines={[
                    { label: t('ak.fee'), paise: shown.feePaise },
                    { label: t('ak.balanceNow'), paise: shown.balanceAfterPaise ?? v.rider.balancePaise },
                  ]}
                  after={
                    <dl className="kv">
                      <dt>{t('ak.stillAvailable')}</dt>
                      <dd>
                        <Money paise={S.availablePaise} />
                      </dd>
                      <dt>{t('ak.staysForSettlement')}</dt>
                      <dd>
                        <Money paise={S.retainedForSettlementPaise} />
                      </dd>
                      {S.underReviewPaise > 0 && (
                        <>
                          <dt>{t('ak.underReviewSeparate')}</dt>
                          <dd>
                            <Money paise={S.underReviewPaise} />
                          </dd>
                        </>
                      )}
                    </dl>
                  }
                />
                <button type="button" className="btn btn-secondary" onClick={done}>
                  {t('ak.backHome')}
                </button>
              </>
            ) : (
              <>
                <PageHeading ref={headRef}>{shown.status === 'FAILED' ? t('ak.failed') : t('ak.checking')}</PageHeading>
                <div>
                  <Notice tone={shown.status === 'FAILED' ? 'bad' : 'info'} icon={shown.status === 'FAILED' ? undefined : 'clock'}>
                    <div className="row" style={{ gap: 10 }}>
                      {shown.status === 'PROCESSING' && <span className="spinner" aria-hidden="true" />}
                      <p>{shown.status === 'FAILED' ? t('ak.failedBody') : t('ak.checkingBody', { amount: inr(shown.amountPaise) })}</p>
                    </div>
                  </Notice>
                </div>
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

      {rev && (
        <>
          <Sheet open={whyOpen} onClose={() => setWhyOpen(false)} title={t('ak.whyTitle')} id="why">
            <p>{t('ak.whyBody', { amount: inr(rev.amountPaise), ref: rev.ref })}</p>
            <dl className="kv">
              <dt>{t('ak.whySource')}</dt>
              <dd>Swiggy · {rev.ref}</dd>
              <dt>{t('ak.colDate')}</dt>
              <dd>{fmtDate(rev.date, locale)}</dd>
              <dt>{t('ak.colAmount')}</dt>
              <dd>
                <Money paise={rev.amountPaise} />
              </dd>
              <dt>{t('ak.whyOwner')}</dt>
              <dd>{t('ak.whyOwnerValue')}</dd>
            </dl>
            <p className="small muted">{t('ak.whyNoGuarantee')}</p>
          </Sheet>
          <DisputeSheet open={disputeOpen} onClose={() => setDisputeOpen(false)} runId={runId} earning={rev} onDone={() => void res.reload()} />
        </>
      )}
    </AppShell>
  );
}

function DisputeSheet({ open, onClose, runId, earning, onDone }: { open: boolean; onClose: () => void; runId: string; earning: Earning; onDone: () => void }) {
  const { t } = useI18n();
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const n = earning.ref.replace('#', '');
  return (
    <Sheet open={open} onClose={onClose} title={t('ak.disputeTitle', { ref: earning.ref })} id="akd">
      <p>{t('ak.disputeIntro')}</p>
      <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
        <li>DEMO-ORDER-{n} · {t('ak.evOrder')}</li>
        <li>DEMO-DROP-PHOTO-{n} · {t('ak.evPhoto')}</li>
        <li>DEMO-TRIP-LOG-{n} · {t('ak.evTrip')}</li>
      </ul>
      <p className="small muted">{t('ak.disputeNoLocation')}</p>
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{t('ak.disputeConsent')}</span>
      </label>
      <InlineError error={err} />
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await post(`/runs/${runId}/aajkikamai/disputes`, { earningId: earning.id, consent });
            onDone();
            onClose();
          } catch (e) {
            setErr(e as ApiError);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('ak.disputeSubmit')}
      </button>
    </Sheet>
  );
}
