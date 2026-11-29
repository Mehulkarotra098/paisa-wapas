import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseWholeRupees } from '../../../../shared/money';
import { ApiError, get, newKey, post } from '../../lib/api';
import { useCountUp, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, SimulationNote, fmtDate, inr } from '../../components/ui';
import { Receipt } from '../../components/receipt';
import { AILine } from '../../components/ailine';

interface Earning {
  id: string;
  platform: 'swiggy' | 'rapido';
  ref: string;
  date: string;
  amountPaise: number;
  state: 'ELIGIBLE' | 'REVERSED';
}
interface Release {
  id: string;
  amountPaise: number;
  feePaise: number;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED';
  receiptId?: string;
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
interface Spend {
  id: string;
  amountPaise: number;
  receiptId: string;
  balanceAfterPaise: number;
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
  spends: Spend[];
  destination: string;
}
interface QuoteOut {
  quote: { id: string; amountPaise: number; feePaise: number; windowVersion: number; availableAfterPaise: number; underReviewPaise: number; destination: string };
  retainedAfterPaise: number;
  remainingVerifiedAfterPaise: number;
  balanceAfterPaise: number;
}

const PLATFORM = { swiggy: 'Swiggy', rapido: 'Rapido' } as const;
const MECHANIC_PAISE = 150000;

export function RiderPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t, locale } = useI18n();
  const res = useResource(() => get<RiderView>(`/runs/${runId}/aajkikamai`), [runId]);
  useRunStream(runId, res.reload);
  const v = res.data;
  const [step, setStep] = useState<'home' | 'review' | 'result'>('home');
  const [custom, setCustom] = useState<string | null>(null);
  const [amountErr, setAmountErr] = useState<string | null>(null);
  const [q, setQ] = useState<QuoteOut | null>(null);
  const [rel, setRel] = useState<Release | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [showTrips, setShowTrips] = useState(false);
  const keyRef = useRef<string | null>(null);

  const shown = rel ?? v?.activeRelease ?? null;
  const headRef = useFocusHeading<HTMLHeadingElement>(`${runId}-${step}-${step === 'result' ? shown?.status : ''}`);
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
  const rev = v.reversed[0];
  const dispute = rev ? v.disputes.find((d) => d.earningId === rev.id) : undefined;
  const mechanicPaid = v.spends.find((x) => x.amountPaise === MECHANIC_PAISE);

  const quote = async (amountPaise: number) => {
    const out = await post<QuoteOut>(`/runs/${runId}/aajkikamai/quotes`, { amountPaise });
    keyRef.current = newKey('release');
    setQ(out);
    return out;
  };
  const confirm = async (qo: QuoteOut) => {
    const out = await post<{ release: Release }>(`/runs/${runId}/aajkikamai/releases/confirm`, {
      quoteId: qo.quote.id,
      windowVersion: qo.quote.windowVersion,
      idempotencyKey: keyRef.current,
      confirmation: 'approve',
    });
    setRel(out.release);
    setStep('result');
    void res.reload();
  };
  const handle = (e: unknown) => {
    const ae = e as ApiError;
    setErr(ae);
    if (ae.code === 'QUOTE_STALE' || ae.code === 'ABOVE_AVAILABLE') {
      setStep('home');
      void res.reload();
    }
  };
  /** One tap on "Release ₹X": the amount, fee, hold and destination are all on the button and the line under it. */
  const releaseMax = async () => {
    setErr(null);
    setBusy('max');
    try {
      await confirm(await quote(S.availablePaise));
    } catch (e) {
      handle(e);
    } finally {
      setBusy(null);
    }
  };
  const reviewCustom = async () => {
    setErr(null);
    const p = custom ? parseWholeRupees(custom) : null;
    if (p === null) return setAmountErr(t('ak.amountInvalid'));
    if (p > S.availablePaise) return setAmountErr(t('ak.amountTooHigh', { max: inr(S.availablePaise) }));
    setAmountErr(null);
    setBusy('custom');
    try {
      await quote(p);
      setStep('review');
    } catch (e) {
      handle(e);
    } finally {
      setBusy(null);
    }
  };
  const confirmReviewed = async () => {
    if (!q) return;
    setBusy('confirm');
    setErr(null);
    try {
      await confirm(q);
    } catch (e) {
      handle(e);
    } finally {
      setBusy(null);
    }
  };
  const payMechanic = async () => {
    setBusy('mechanic');
    setErr(null);
    try {
      await post(`/runs/${runId}/aajkikamai/spend`, { amountPaise: MECHANIC_PAISE, payee: 'mechanic', idempotencyKey: newKey('mechanic') });
      await res.reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };
  const done = () => {
    setRel(null);
    setQ(null);
    setCustom(null);
    setStep('home');
    void res.reload();
  };

  const holdCard = rev && (
    <div className="hold-card" role="status">
      <div className="spread">
        <strong>{t('ak.holdCardTitle', { amount: inr(rev.amountPaise), ref: rev.ref })}</strong>
        <Badge tone="warn">{t('status.held')}</Badge>
      </div>
      <p>{t('ak.holdBody', { amount: inr(rev.amountPaise), ref: rev.ref, date: fmtDate(rev.date, locale) })}</p>
      {dispute ? (
        <p className="small">
          <Icon name="checkCircle" size={14} /> {t('ak.disputeFiled', { ref: rev.ref, id: dispute.id })}
        </p>
      ) : null}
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
    </div>
  );

  return (
    <AppShell module="AajKiKamai" persona={t('ak.personaBalance', { balance: inr(v.rider.balancePaise) })}>
      <div className={`page page-narrow stack ${step !== 'result' ? 'has-action-bar' : ''}`}>
        {step === 'home' && (
          <>
            <PageHeading ref={headRef} eyebrow={t('ak.who')} sub={t('ak.when')}>
              {t('ak.title')}
            </PageHeading>
            <p className="verified-line">
              <Icon name="checkCircle" size={18} /> {t('ak.verifiedBy')}
            </p>
            {v.exceptions.map((x) => (
              <Notice key={x.id} tone="warn" title={t('ak.reconTitle')}>
                <p>{t('ak.reconBody', { amount: inr(x.overReleasedPaise) })}</p>
              </Notice>
            ))}

            <section className="panel stack" aria-labelledby="earned-h">
              <div className="stack-sm" style={{ gap: 2 }}>
                <h2 id="earned-h" className="label">
                  {t('ak.earnedSince')}
                </h2>
                <Money paise={S.grossPaise} className="hero-amount" strong />
              </div>
              <ul className="earn-list">
                {S.byPlatform.map((p) => (
                  <li key={p.platform}>
                    <div className="spread">
                      <span className="earn-name">
                        <Icon name="checkCircle" size={16} label={t('ak.verifiedTick')} /> {PLATFORM[p.platform]} <span className="muted small">· {t(p.platform === 'swiggy' ? 'ak.deliveries' : 'ak.rides', { n: p.count })}</span>
                      </span>
                      <Money paise={p.grossPaise} strong />
                    </div>
                    <div className="earn-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round((p.grossPaise / Math.max(1, S.grossPaise)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <dl className="kv">
                {S.underReviewPaise > 0 && (
                  <>
                    <dt style={{ color: 'var(--warn-fg)' }}>{t('ak.underReview')}</dt>
                    <dd style={{ color: 'var(--warn-fg)' }}>
                      −<Money paise={S.underReviewPaise} />
                    </dd>
                  </>
                )}
                <dt className="kv-total">{t('ak.verified')}</dt>
                <dd className="kv-total">
                  <Money paise={S.verifiedPaise} />
                </dd>
                {S.releasedPaise > 0 && (
                  <>
                    <dt>{t('ak.alreadyReleased')}</dt>
                    <dd>
                      −<Money paise={S.releasedPaise} />
                    </dd>
                  </>
                )}
              </dl>
              <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} aria-expanded={showTrips} aria-controls="trips" onClick={() => setShowTrips((x) => !x)}>
                {showTrips ? t('ak.hideTrips') : t('ak.showTrips', { n: v.earnings.length })}
              </button>
              {showTrips && (
                <div id="trips" style={{ maxHeight: 260, overflow: 'auto' }} tabIndex={0} aria-label={t('ak.tripsAria')}>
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
                            {PLATFORM[e.platform]} {e.ref} {e.state === 'REVERSED' && <Badge tone="warn">{t('status.held')}</Badge>}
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

            <div className="gap-card">
              <p className="gap-title">{t('ak.gapPayout', { when: v.window.nextSettlement })}</p>
              <dl className="kv">
                <dt>{t('ak.gapWallet')}</dt>
                <dd>
                  <Money paise={v.rider.balancePaise} />
                </dd>
                <dt>{t('ak.gapNeed')}</dt>
                <dd>
                  <Money paise={v.rider.needPaise} />
                </dd>
              </dl>
              <p className="small muted">{t('ak.gapNeedDetail')}</p>
            </div>

            {holdCard}
            <InlineError error={err} />

            {S.availablePaise > 0 ? (
              <>
                <div className="action-bar sticky-mobile">
                  <button type="button" className="btn btn-primary btn-block" onClick={releaseMax} disabled={busy !== null} aria-busy={busy === 'max'}>
                    {busy === 'max' && <span className="spinner" aria-hidden="true" />}
                    {t('ak.releaseAmount', { amount: inr(S.availablePaise) })}
                  </button>
                  <p className="small muted split-line">
                    {S.underReviewPaise > 0
                      ? t('ak.releaseSubHeld', { held: inr(S.underReviewPaise), stays: inr(S.retainedForSettlementPaise), dest: v.destination })
                      : t('ak.releaseSub', { stays: inr(S.retainedForSettlementPaise), dest: v.destination })}
                  </p>
                </div>
                {custom === null ? (
                  <div className="link-row">
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCustom('')}>
                      {t('ak.differentAmount')}
                    </button>
                  </div>
                ) : (
                  <section className="panel panel-tight stack-sm" aria-labelledby="amt-h">
                    <h2 id="amt-h" className="label">
                      {t('ak.howMuch')}
                    </h2>
                    <div className="field">
                      <label htmlFor="amt">{t('ak.amountLabel')}</label>
                      <input id="amt" className="input input-money" inputMode="numeric" autoComplete="off" value={custom} onChange={(e) => setCustom(e.target.value)} aria-invalid={amountErr ? true : undefined} aria-describedby="amt-hint amt-err" />
                      <span id="amt-hint" className="hint">
                        {t('ak.amountHint', { max: inr(S.availablePaise) })}
                      </span>
                      <span id="amt-err" className="field-error" aria-live="polite">
                        {amountErr}
                      </span>
                    </div>
                    {v.rider.needPaise <= S.availablePaise && (
                      <div>
                        <button type="button" className="chip-btn" onClick={() => setCustom(String(v.rider.needPaise / 100))}>
                          {t('ak.useNeed', { amount: inr(v.rider.needPaise) })}
                        </button>
                      </div>
                    )}
                    <button type="button" className="btn btn-secondary" onClick={reviewCustom} disabled={busy !== null}>
                      {t('ak.reviewCta')}
                    </button>
                  </section>
                )}
              </>
            ) : (
              <Notice tone="info" title={t('ak.nothingAvailable')}>
                <p>{t('ak.nothingAvailableBody', { settlement: v.window.nextSettlement })}</p>
              </Notice>
            )}
            <p className="small muted">{t('ak.manualLine')}</p>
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
              <button type="button" className="btn btn-primary btn-block" onClick={confirmReviewed} disabled={busy !== null}>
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
                  title={t('ak.releasedTitle', { amount: inr(shown.amountPaise) })}
                  receiptId={shown.receiptId}
                  amountPaise={shown.amountPaise}
                  heroPaise={counted}
                  to={shown.destination}
                  confirmedAt={shown.confirmedAt}
                  lines={[
                    { label: t('ak.fee'), paise: shown.feePaise },
                    { label: t('ak.balanceNow'), paise: shown.balanceAfterPaise ?? v.rider.balancePaise },
                  ]}
                  after={
                    <>
                      <AILine runId={runId} decision="ak-release" aiRef={shown.id} version={`${S.underReviewPaise}-${dispute?.id ?? ''}`} />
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
                    </>
                  }
                />
                {holdCard}
                {mechanicPaid ? (
                  <Notice tone="ok" title={t('ak.mechanicPaid')} live>
                    <p>{t('ak.mechanicPaidBody', { balance: inr(mechanicPaid.balanceAfterPaise), id: mechanicPaid.receiptId })}</p>
                  </Notice>
                ) : (
                  v.rider.balancePaise >= MECHANIC_PAISE && (
                    <button type="button" className="btn btn-primary" onClick={payMechanic} disabled={busy !== null}>
                      {busy === 'mechanic' && <span className="spinner" aria-hidden="true" />}
                      {t('ak.payMechanic', { amount: inr(MECHANIC_PAISE) })}
                    </button>
                  )
                )}
                <InlineError error={err} />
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
                    <p>{shown.status === 'FAILED' ? t('ak.failedBody') : t('ak.checkingBody', { amount: inr(shown.amountPaise) })}</p>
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
            <p className="small">{t('ak.whyMaths', { verified: inr(S.verifiedPaise), cap: inr(S.capPaise), outside: inr(S.outsideCapPaise) })}</p>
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
        <li>
          DEMO-ORDER-{n} · {t('ak.evOrder')}
        </li>
        <li>
          DEMO-DROP-PHOTO-{n} · {t('ak.evPhoto')}
        </li>
        <li>
          DEMO-TRIP-LOG-{n} · {t('ak.evTrip')}
        </li>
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
