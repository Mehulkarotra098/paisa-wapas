import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, inr, type Tone } from '../../components/ui';
import type { Key } from '../../locales/en';
import { AILine } from '../../components/ailine';

type Payer = 'swiggy' | 'zomato' | 'rapido';
interface Row {
  id: string;
  payer: Payer;
  payerRef: string;
  field: 'GROSS' | 'TDS';
  amountPaise: number;
  location: string;
  excerpt: string;
}
interface SourceDoc {
  id: string;
  key: 'swiggy' | 'zomato' | 'rapido' | 'ais' | '26as';
  kind: string;
  title: string;
  version: number;
  period: string;
  rows: Row[];
  tdsNote?: string;
}
interface MatchRow {
  payer: Payer;
  statementGrossPaise: number;
  aisGrossPaise: number | null;
  grossStatus: 'MATCHED' | 'AMOUNT_DIFFERENCE' | 'MISSING';
  statementTdsPaise: number;
  creditTdsPaise: number;
  tdsStatus: 'MATCHED' | 'AMOUNT_DIFFERENCE' | 'MISSING';
  evidenceIds: string[];
  reasonCodes: string[];
}
interface Draft {
  version: number;
  caseVersion: number;
  ruleVersion: string;
  createdAt: string;
  form: string;
  grossPaise: number;
  statementGrossPaise: number;
  incentivePaise: number;
  presumptiveIncomePaise: number;
  illustrativeTaxPaise: number;
  statementTdsPaise: number;
  matchedCreditsPaise: number;
  unmatchedCreditsPaise: number;
  estimatedRefundPaise: number;
  assumptions: string[];
  tasks: string[];
  sourceRowIds: string[];
}
interface TaxCase {
  id: string;
  fy: string;
  version: number;
  status: string;
  labels: { fy: string; ay: string };
  profile: { residency: string; otherIncome: string; receipts: string };
  sampleSet: string;
  imported: boolean;
  rowsConfirmed: boolean;
  incentiveChoice: 'SEPARATE' | 'INCLUDED' | 'UNSURE' | null;
  ackUnmatched: boolean;
  draft: Draft | null;
  draftCurrent: Draft | null;
  approval?: { draftVersion: number; caseVersion: number; at: string };
  handoffOpenedAt?: string;
  submission: { ack: string; at: string; draftVersion: number; demoCode: string } | null;
  verification?: { at: string };
  postSubmissionNotice?: string;
  followUps: { id: string; payer: Payer; amountPaise: number; owner: string; status: string }[];
}
interface JodView {
  runId: string;
  scenario: 'normal' | 'mismatch';
  taxCase: TaxCase | null;
  reconciliation?: {
    loaded: Record<string, boolean>;
    missing: string[];
    rows: MatchRow[];
    statementGrossPaise: number;
    statementTdsPaise: number;
    matchedCreditsPaise: number;
    unmatchedCreditsPaise: number;
    incentiveCandidatePaise: number;
    profileIssues: string[];
    blockers: string[];
  };
  preview?: {
    form: string;
    grossPaise: number | null;
    presumptivePaise: number | null;
    illustrativeTaxPaise: number;
    estimatedRefundPaise: number;
    unmatchedCreditsPaise: number;
    grossIfSeparatePaise: number;
    grossIfIncludedPaise: number;
  } | null;
  sources?: SourceDoc[];
  explanations?: { path: string; reasonCode: string; params: Record<string, number | string>; evidenceIds: string[] }[];
  raksha?: RakshaCover | null;
  rakshaOffer?: RakshaOffer | null;
  ruleVersion?: string;
  officialUrl?: string;
}

interface RakshaOffer {
  plan: '10L' | '5L';
  coverPaise: number;
  premiumPaise: number;
  toBankPaise: number;
  estimatePaise: number;
  upgradeQueued: { coverPaise: number; extraPremiumPaise: number; extraToBankPaise: number; trigger: string } | null;
  nominee: { name: string; relation: string; phoneMasked: string };
}
interface RakshaCover extends RakshaOffer {
  at: string;
}

const PAYER = { swiggy: 'Swiggy', zomato: 'Zomato', rapido: 'Rapido' } as const;

function useJod(runId: string) {
  const res = useResource(() => get<JodView>(`/runs/${runId}/jod`), [runId]);
  useRunStream(runId, res.reload);
  return res;
}

function Gate({ runId, onDone }: { runId: string; onDone: () => void }) {
  const { t } = useI18n();
  return (
    <div className="page page-narrow stack">
      <PageHeading>{t('jod.startTitle')}</PageHeading>
      <Notice tone="info" title={t('ak.gateTitle')}>
        <p>{t('ak.gateBody')}</p>
      </Notice>
      <button
        type="button"
        className="btn btn-primary"
        onClick={async () => {
          await post('/demo/session/persona', { runId, persona: 'rider:imran' });
          onDone();
        }}
      >
        {t('ak.gateCta')}
      </button>
    </div>
  );
}

function statusTone(s: string): Tone {
  if (s === 'DRAFT_READY' || s === 'DRAFT_APPROVED' || s === 'DEMO_SUBMITTED' || s === 'DEMO_VERIFIED' || s === 'RECONCILED') return 'ok';
  if (s === 'NEEDS_TAX_REVIEW') return 'bad';
  return 'warn';
}

/* ======================= /jod ======================= */
export function JodStartPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const nav = useNavigate();
  const res = useJod(runId);
  const headRef = useFocusHeading<HTMLHeadingElement>(runId);
  const [fy, setFy] = useState('2025-26');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [fileMsg, setFileMsg] = useState<string | null>(null);

  const start = async (sampleSet: 'complete' | 'missing-26as') => {
    setBusy(true);
    setErr(null);
    try {
      const created = await post<JodView>(`/runs/${runId}/jod/cases`, { fy });
      const id = created.taxCase!.id;
      await post(`/runs/${runId}/jod/cases/${id}/import`, { sampleSet });
      nav(`/jod/review/${id}?run=${runId}`);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell module="JOD" persona={t('jod.persona')}>
      {res.error?.code === 'FORBIDDEN' ? (
        <Gate runId={runId} onDone={res.reload} />
      ) : res.error ? (
        <div className="page page-narrow">
          <ErrorState error={res.error} onRetry={res.reload} />
        </div>
      ) : !res.data ? (
        <div className="page page-narrow">
          <Loading />
        </div>
      ) : (
        <div className="page page-narrow stack">
          <PageHeading ref={headRef} eyebrow={t('jod.eyebrow')} sub={t('jod.startSub')}>
            {t('jod.startTitle')}
          </PageHeading>
          {res.data.taxCase && (
            <Notice tone="info" title={t('jod.resumeTitle')}>
              <p>{t('jod.resumeBody', { fy: res.data.taxCase.labels.fy })}</p>
              <div className="row">
                <Link className="btn btn-secondary btn-sm" to={`/jod/review/${res.data.taxCase.id}?run=${runId}`}>
                  {t('jod.resumeCta')}
                </Link>
              </div>
            </Notice>
          )}
          <section className="panel stack">
            <fieldset>
              <legend>{t('jod.yearLegend')}</legend>
              {[
                { v: '2025-26', title: 'FY 2025–26 · AY 2026–27', detail: t('jod.yearSupported') },
                { v: '2024-25', title: 'FY 2024–25 · AY 2025–26', detail: t('jod.yearOlder') },
                { v: 'TY2026-27', title: t('jod.yearNewTitle'), detail: t('jod.yearNew') },
              ].map((o) => (
                <label key={o.v} className="choice">
                  <input type="radio" name="fy" value={o.v} checked={fy === o.v} onChange={() => setFy(o.v)} />
                  <span className="choice-title">{o.title}</span>
                  <span />
                  <span className="choice-detail">{o.detail}</span>
                </label>
              ))}
            </fieldset>
          </section>
          <section className="panel stack" aria-labelledby="rec-h">
            <h2 id="rec-h">{t('jod.recordsTitle')}</h2>
            <p className="muted">{t('jod.recordsBody')}</p>
            <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
              <li>{t('jod.recStatements')}</li>
              <li>{t('jod.recAis')}</li>
              <li>{t('jod.rec26as')}</li>
            </ul>
            <div className="field">
              <label htmlFor="own-file">{t('jod.ownFile')}</label>
              <input
                id="own-file"
                type="file"
                className="input"
                style={{ paddingTop: 10 }}
                aria-describedby="own-file-msg"
                onChange={(e) => {
                  if (e.target.files?.length) setFileMsg(t('jod.ownFileMsg'));
                  e.target.value = '';
                }}
              />
              <span id="own-file-msg" className="hint" aria-live="polite">
                {fileMsg ?? t('jod.ownFileHint')}
              </span>
            </div>
          </section>
          <InlineError error={err} />
          <div className="action-bar">
            <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => start('complete')}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {t('jod.useSamples')}
            </button>
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => start('missing-26as')}>
              {t('jod.useSamplesMissing')}
            </button>
          </div>
          <p className="small muted">{t('jod.notFiling')}</p>
        </div>
      )}
    </AppShell>
  );
}

/* ======================= /jod/review/:caseId ======================= */
export function JodReviewPage() {
  const { caseId = '' } = useParams();
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const nav = useNavigate();
  const res = useJod(runId);
  const [step, setStep] = useState<'steps' | 'confirm'>('steps');
  const headRef = useFocusHeading<HTMLHeadingElement>(`${caseId}-${step}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ field: string; value: unknown } | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [evidence, setEvidence] = useState<Payer | null>(null);
  const [incOpen, setIncOpen] = useState(false);
  const [incTicked, setIncTicked] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const v = res.data;
  const c = v?.taxCase;
  const shown = <T,>(field: string, server: T): T => (pending && pending.field === field ? (pending.value as T) : server);

  const confirm = async (field: string, value: unknown) => {
    if (!c) return;
    setBusy(field);
    setPending({ field, value });
    setErr(null);
    try {
      const out = await post<JodView>(`/runs/${runId}/jod/cases/${c.id}/confirmations`, { field, value, caseVersion: c.version });
      res.setData(out);
    } catch (e) {
      setErr(e as ApiError);
      void res.reload();
    } finally {
      setBusy(null);
      setPending(null);
    }
  };
  /** Approve: the server builds the draft from rules, then records approval of that exact version. */
  const approve = async () => {
    if (!c) return;
    setBusy('approve');
    setErr(null);
    try {
      const drafted = await post<JodView>(`/runs/${runId}/jod/cases/${c.id}/draft`);
      const d = drafted.taxCase?.draftCurrent;
      if (!d) throw new ApiError('NEEDS_CONFIRMATION', 422, 'Some records still need your confirmation.');
      await post(`/runs/${runId}/jod/cases/${c.id}/draft/approve`, { draftVersion: d.version });
      nav(`/jod/draft/${c.id}?run=${runId}`);
    } catch (e) {
      setErr(e as ApiError);
      void res.reload();
    } finally {
      setBusy(null);
    }
  };

  if (res.error?.code === 'FORBIDDEN')
    return (
      <AppShell module="JOD" persona={t('jod.persona')}>
        <Gate runId={runId} onDone={res.reload} />
      </AppShell>
    );
  if (!v || !c || !v.reconciliation) {
    return (
      <AppShell module="JOD" persona={t('jod.persona')}>
        <div className="page">{res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : res.loading ? <Loading /> : <Notice tone="warn" title={t('err.CASE_NOT_FOUND')} />}</div>
      </AppShell>
    );
  }
  const R = v.reconciliation;
  const P = v.preview;
  const rapido = R.rows.find((r) => r.reasonCodes.includes('AIS_HIGHER_POSSIBLE_INCENTIVE'));
  const unmatched = R.loaded['26as'] ? R.rows.filter((r) => r.tdsStatus !== 'MATCHED') : [];
  const statements = (v.sources ?? []).filter((d) => d.kind === 'PLATFORM_STATEMENT');
  const sourcesOrder: SourceDoc['key'][] = ['swiggy', 'zomato', 'rapido', 'ais', '26as'];
  const incChoice = shown('incentive', c.incentiveChoice);
  const incResolved = !rapido || (incChoice !== null && incChoice !== 'UNSURE');
  const reviewBlocked = R.profileIssues.length > 0 || R.missing.length > 0;
  const confirmReady = c.rowsConfirmed && incResolved && (!rapido || incTicked) && (unmatched.length === 0 || c.ackUnmatched);

  return (
    <AppShell module="JOD" persona={t('jod.persona')}>
      <div className="page page-narrow stack has-action-bar">
        {step === 'steps' && (
          <>
            <PageHeading ref={headRef} eyebrow={t('jod.whoYear', { fy: c.labels.fy })} sub={t('jod.apps')}>
              {t('jod.reviewTitle')}
            </PageHeading>
            <div className="row" style={{ gap: 8 }}>
              <Badge tone="info" icon="doc">
                {t('jod.noForm16')}
              </Badge>
              <Badge tone="neutral" icon="lock">
                {t('jod.panMasked')}
              </Badge>
              <Badge tone={statusTone(c.status)}>{t(`jod.status.${c.status}` as Key)}</Badge>
            </div>
            {c.followUps.some((f) => f.status === 'RECORD_UPDATED_REVIEW_NEEDED') && (
              <Notice tone="info" title={t('jod.recordUpdatedTitle')} live>
                <p>{t('jod.recordUpdatedBody')}</p>
              </Notice>
            )}

            {/* Step 1 — statements */}
            <section className="stack-sm" aria-labelledby="s1-h">
              <h2 id="s1-h" className="step-h">
                <span className="step-n">1</span> {t('jod.step1')}
              </h2>
              <div className="stmt-grid">
                {statements.map((d) => {
                  const g = d.rows.find((x) => x.field === 'GROSS')!;
                  const tds = d.rows.find((x) => x.field === 'TDS')!;
                  return (
                    <div key={d.id} className="panel panel-tight stmt-card">
                      <span className="stmt-name">{PAYER[d.key as Payer]}</span>
                      <Money paise={g.amountPaise} strong className="stmt-amount" />
                      <span className="small muted">
                        TDS <Money paise={tds.amountPaise} /> · {d.tdsNote}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="stmt-total">
                {t('jod.statementTotal')} <Money paise={R.statementGrossPaise} strong /> · TDS <Money paise={R.statementTdsPaise} strong />
              </p>
            </section>

            {/* Step 2 — match against tax records */}
            <section className="panel stack" aria-labelledby="s2-h">
              <div className="panel-title">
                <h2 id="s2-h" className="step-h">
                  <span className="step-n">2</span> {t('jod.step2')}
                </h2>
              </div>
              <table className="data stackable">
                <caption className="sr-only">{t('jod.rowsTitle')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('jod.colApp')}</th>
                    <th scope="col" className="r">
                      {t('jod.colStatement')}
                    </th>
                    <th scope="col" className="r">
                      {t('jod.colAis')}
                    </th>
                    <th scope="col" className="r">
                      {t('jod.col26as')}
                    </th>
                    <th scope="col">{t('jod.colEvidence')}</th>
                  </tr>
                </thead>
                <tbody>
                  {R.rows.map((r) => (
                    <tr key={r.payer}>
                      <td className="cell-head" data-label={t('jod.colApp')}>
                        {PAYER[r.payer]}
                      </td>
                      <td className="r" data-label={t('jod.colStatement')}>
                        <Money paise={r.statementGrossPaise} />
                        <span className="hint" style={{ display: 'block' }}>
                          TDS {inr(r.statementTdsPaise)}
                        </span>
                      </td>
                      <td className="r" data-label={t('jod.colAis')}>
                        <span className="stack-sm" style={{ alignItems: 'flex-end', gap: 2 }}>
                          {r.aisGrossPaise === null ? '—' : <Money paise={r.aisGrossPaise} strong={r.grossStatus !== 'MATCHED'} />}
                          {r.grossStatus === 'AMOUNT_DIFFERENCE' && r.aisGrossPaise !== null ? (
                            <button type="button" className="badge badge-warn badge-btn" aria-expanded={incOpen} aria-controls="inc-panel" onClick={() => setIncOpen((x) => !x)}>
                              <Icon name="pause" size={14} />
                              {t('jod.toConfirm', { amount: inr(r.aisGrossPaise - r.statementGrossPaise) })}
                            </button>
                          ) : (
                            <MatchBadge s={r.grossStatus} />
                          )}
                        </span>
                      </td>
                      <td className="r" data-label={t('jod.col26as')}>
                        <span className="stack-sm" style={{ alignItems: 'flex-end', gap: 2 }}>
                          {R.loaded['26as'] ? <Money paise={r.creditTdsPaise} /> : '—'}
                          {R.loaded['26as'] ? <MatchBadge s={r.tdsStatus} credit /> : <Badge tone="neutral">{t('jod.notLoaded')}</Badge>}
                        </span>
                      </td>
                      <td data-label={t('jod.colEvidence')}>
                        <button type="button" className="btn btn-quiet btn-sm" style={{ paddingLeft: 0 }} onClick={() => setEvidence(r.payer)} aria-label={t('jod.viewEvidenceFor', { payer: PAYER[r.payer] })}>
                          <Icon name="eye" size={18} /> {t('jod.viewEvidence')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {rapido && (incOpen || !incResolved) && (
                <div id="inc-panel" className="hold-card" style={{ background: incResolved ? 'var(--gold-tint)' : undefined, borderColor: incResolved ? 'var(--gold)' : undefined, color: incResolved ? 'var(--text)' : undefined }}>
                  <strong>{t('jod.incTitle', { amount: inr(R.incentiveCandidatePaise) })}</strong>
                  <AILine runId={runId} decision="jod-match" aiRef="incentive" version={String(c.version)} />
                  <p className="small">{t('jod.incExplain')}</p>
                  <div className="row" style={{ gap: 8 }} role="group" aria-label={t('jod.incLegend')}>
                    {(['SEPARATE', 'INCLUDED'] as const).map((o) => (
                      <button key={o} type="button" className={`btn btn-sm ${incChoice === o ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={incChoice === o} disabled={busy !== null} onClick={() => (setIncOpen(true), void confirm('incentive', o))}>
                        {t(`jod.incBtn.${o}` as Key)}
                      </button>
                    ))}
                    <button type="button" className="btn btn-quiet btn-sm" aria-pressed={incChoice === 'UNSURE'} disabled={busy !== null} onClick={() => (setIncOpen(true), void confirm('incentive', 'UNSURE'))}>
                      {t('jod.inc.UNSURE')}
                    </button>
                  </div>
                  {P && (
                    <p className="small">
                      {incChoice === 'SEPARATE'
                        ? t('jod.incResultSeparate', { gross: inr(P.grossIfSeparatePaise), refund: inr(P.estimatedRefundPaise) })
                        : incChoice === 'INCLUDED'
                          ? t('jod.incResultIncluded', { gross: inr(P.grossIfIncludedPaise), refund: inr(P.estimatedRefundPaise) })
                          : t('jod.incEitherWay', { refund: inr(P.estimatedRefundPaise) })}
                    </p>
                  )}
                </div>
              )}

              {unmatched.map((r) => (
                <div key={r.payer} className="hold-card" role="status">
                  <div className="spread">
                    <strong>{t('jod.unmatchedHold', { amount: inr(r.statementTdsPaise - r.creditTdsPaise), payer: PAYER[r.payer] })}</strong>
                    <Badge tone="warn">{t('status.held')}</Badge>
                  </div>
                  <p>{t('jod.unmatchedHoldBody', { payer: PAYER[r.payer] })}</p>
                </div>
              ))}
            </section>

            {/* Step 3 — pre-flight */}
            <section className="panel stack-sm" aria-labelledby="s3-h">
              <h2 id="s3-h" className="step-h">
                <span className="step-n">3</span> {t('jod.step3')}
              </h2>
              <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {sourcesOrder.map((k) => (
                  <li key={k} className="spread">
                    <span>{t(`jod.src.${k}` as Key)}</span>
                    {R.loaded[k] ? <Badge tone="ok">{t('jod.loaded')}</Badge> : <Badge tone="bad">{t('jod.missing')}</Badge>}
                  </li>
                ))}
                <li className="spread">
                  <span>{t('jod.panAadhaar')}</span>
                  <Badge tone="ok">{t('jod.sampleOk')}</Badge>
                </li>
                <li className="spread">
                  <span>{t('jod.bankPrevalidated')}</span>
                  <Badge tone="ok">{t('jod.sampleOk')}</Badge>
                </li>
              </ul>
              {R.missing.length === 0 && <AILine runId={runId} decision="jod-preflight" version={String(c.version)} />}
              {R.missing.includes('26as') && (
                <div className="row">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => confirm('add26as', true)}>
                    {t('jod.add26as')}
                  </button>
                  <span className="small muted">{t('jod.missingBody')}</span>
                </div>
              )}
              <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} aria-expanded={profileOpen || R.profileIssues.length > 0} aria-controls="profile" onClick={() => setProfileOpen((x) => !x)}>
                {t('jod.profileTitle')}
              </button>
              {(profileOpen || R.profileIssues.length > 0) && (
                <div id="profile" className="stack-sm">
                  <p className="small muted">{t('jod.profileHint')}</p>
                  <ProfileQ label={t('jod.q.residency')} name="residency" value={shown('profile.residency', c.profile.residency)} options={[['RESIDENT', t('jod.a.resident')], ['NON_RESIDENT', t('jod.a.nonResident')]]} onPick={(x) => confirm('profile.residency', x)} disabled={busy !== null} />
                  <ProfileQ label={t('jod.q.otherIncome')} name="otherIncome" value={shown('profile.otherIncome', c.profile.otherIncome)} options={[['NONE', t('jod.a.none')], ['YES', t('jod.a.yes')]]} onPick={(x) => confirm('profile.otherIncome', x)} disabled={busy !== null} />
                  <ProfileQ label={t('jod.q.receipts')} name="receipts" value={shown('profile.receipts', c.profile.receipts)} options={[['DIGITAL', t('jod.a.digital')], ['SOME_CASH', t('jod.a.someCash')]]} onPick={(x) => confirm('profile.receipts', x)} disabled={busy !== null} />
                </div>
              )}
              {R.profileIssues.length > 0 && (
                <Notice tone="bad" title={t('jod.needsReviewTitle')} live>
                  <p>{t('jod.needsReviewBody')}</p>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {R.profileIssues.map((p) => (
                      <li key={p}>{t(`jod.issue.${p}` as Key)}</li>
                    ))}
                  </ul>
                </Notice>
              )}
            </section>

            {/* Step 4 — the estimate */}
            <section className="panel stack-sm refund-hero" aria-labelledby="s4-h">
              <h2 id="s4-h" className="step-h">
                <span className="step-n">4</span> {t('jod.step4')}
              </h2>
              {P ? (
                <>
                  <span className="label">{t('jod.yourEstimate')}</span>
                  <Money paise={P.estimatedRefundPaise} className="hero-amount" strong />
                  {P.unmatchedCreditsPaise > 0 && <p className="small" style={{ color: 'var(--warn-fg)', fontWeight: 600 }}>{t('jod.plusAwaiting', { amount: inr(P.unmatchedCreditsPaise) })}</p>}
                  <p className="small">
                    {P.grossPaise !== null && P.presumptivePaise !== null
                      ? t('jod.heroSub', { gross: inr(P.grossPaise), profit: inr(P.presumptivePaise) })
                      : t('jod.heroSubPending')}
                  </p>
                </>
              ) : (
                <p className="muted">{reviewBlocked ? t('jod.draftBlockedReview') : t('jod.draftBlocked')}</p>
              )}
            </section>

            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block" disabled={!P || busy !== null} aria-disabled={!P} onClick={() => setStep('confirm')}>
                {c.draftCurrent ? t('jod.openDraft') : t('jod.reviewAndFile')}
              </button>
              <p className="small muted split-line">{t('jod.reviewAndFileSub')}</p>
            </div>
            <p className="small muted">{t('jod.manualLine')}</p>
          </>
        )}

        {step === 'confirm' && (
          <>
            <PageHeading ref={headRef} eyebrow={t('jod.whoYear', { fy: c.labels.fy })} sub={t('jod.confirmSub')}>
              {t('jod.confirmTitle')}
            </PageHeading>
            <section className="panel stack-sm">
              <label className="check">
                <input type="checkbox" checked={shown('rowsConfirmed', c.rowsConfirmed)} disabled={busy !== null || c.rowsConfirmed} onChange={() => confirm('rowsConfirmed', true)} />
                <span>{t('jod.rowsConfirm')}</span>
              </label>
              {rapido && (
                <label className="check">
                  <input type="checkbox" checked={incTicked && incResolved} disabled={!incResolved} onChange={(e) => setIncTicked(e.target.checked)} />
                  <span>
                    {incResolved
                      ? t('jod.confirmInc', { amount: inr(R.incentiveCandidatePaise), choice: t(`jod.incBtn.${incChoice as 'SEPARATE' | 'INCLUDED'}` as Key) })
                      : t('jod.confirmIncPending', { amount: inr(R.incentiveCandidatePaise) })}
                  </span>
                </label>
              )}
              {unmatched.length > 0 && (
                <label className="check">
                  <input type="checkbox" checked={shown('ackUnmatched', c.ackUnmatched)} disabled={busy !== null || c.ackUnmatched} onChange={() => confirm('ackUnmatched', true)} />
                  <span>{t('jod.ackLabel', { matched: inr(R.matchedCreditsPaise), unmatched: inr(R.unmatchedCreditsPaise) })}</span>
                </label>
              )}
              {P && (
                <dl className="kv" style={{ marginTop: 8 }}>
                  <dt>{t('jod.grossToDeclare')}</dt>
                  <dd>{P.grossPaise !== null ? <Money paise={P.grossPaise} /> : t('jod.pendingChoice')}</dd>
                  <dt>{t('jod.illustrativeTax')}</dt>
                  <dd>
                    <Money paise={P.illustrativeTaxPaise} />
                  </dd>
                  <dt className="kv-total">{t('jod.estimate')}</dt>
                  <dd className="kv-total">
                    <Money paise={P.estimatedRefundPaise} />
                  </dd>
                </dl>
              )}
            </section>
            <InlineError error={err} />
            <div className="action-bar sticky-mobile">
              <button type="button" className="btn btn-primary btn-block" disabled={!confirmReady || busy !== null} onClick={approve}>
                {busy === 'approve' && <span className="spinner" aria-hidden="true" />}
                {t('jod.approve')}
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setStep('steps')}>
                {t('common.back')}
              </button>
            </div>
          </>
        )}
      </div>
      <EvidenceSheet payer={evidence} onClose={() => setEvidence(null)} sources={v.sources ?? []} />
    </AppShell>
  );
}

function MatchBadge({ s, credit = false }: { s: MatchRow['grossStatus']; credit?: boolean }) {
  const { t } = useI18n();
  if (s === 'MATCHED') return <Badge tone="ok">{t('jod.matched')}</Badge>;
  if (s === 'AMOUNT_DIFFERENCE') return <Badge tone="warn">{t('jod.difference')}</Badge>;
  return <Badge tone="bad">{credit ? t('jod.notInTaxRecord') : t('jod.missing')}</Badge>;
}

function ProfileQ({ label, name, value, options, onPick, disabled }: { label: string; name: string; value: string; options: [string, string][]; onPick: (v: string) => void; disabled: boolean }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="label" style={{ fontSize: '0.95rem', marginBottom: 6 }}>
        {label}
      </legend>
      <div className="row" style={{ gap: 8 }}>
        {options.map(([v, l]) => (
          <label key={v} className="choice" style={{ marginTop: 0, flex: '1 1 200px', gridTemplateColumns: '24px 1fr' }}>
            <input type="radio" name={name} checked={value === v} onChange={() => onPick(v)} />
            <span className="choice-title" style={{ fontWeight: 550 }}>
              {l}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function EvidenceSheet({ payer, onClose, sources }: { payer: Payer | null; onClose: () => void; sources: SourceDoc[] }) {
  const { t } = useI18n();
  const rows = payer ? sources.flatMap((d) => d.rows.filter((r) => r.payer === payer).map((r) => ({ d, r }))) : [];
  return (
    <Sheet open={payer !== null} onClose={onClose} title={payer ? t('jod.evidenceTitle', { payer: PAYER[payer] }) : ''} id="ev">
      <p className="small muted">{t('jod.evidenceIntro')}</p>
      <div className="stack-sm">
        {rows.map(({ d, r }) => (
          <div key={r.id} className="panel panel-tight panel-evidence stack-sm">
            <div className="spread">
              <strong className="small">{d.title}</strong>
              <Badge tone="neutral" icon="doc">
                v{d.version}
              </Badge>
            </div>
            <p>{r.excerpt}</p>
            <p className="small muted">
              {r.location} · <span className="num">{r.payerRef}</span> · <span className="num">{r.id}</span>
            </p>
          </div>
        ))}
        {payer && !rows.some((x) => x.d.key === '26as') && sources.some((d) => d.key === '26as') && (
          <Notice tone="warn" title={t('jod.no26asRow')}>
            <p className="small">{t('jod.no26asRowBody')}</p>
          </Notice>
        )}
      </div>
    </Sheet>
  );
}

/* ======================= /jod/draft/:caseId — guided handoff ======================= */
export function JodDraftPage() {
  const { caseId = '' } = useParams();
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const res = useJod(runId);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const v = res.data;
  const c = v?.taxCase;
  const headRef = useFocusHeading<HTMLHeadingElement>(`${caseId}-${c?.status}`);

  const call = async (path: string, body?: unknown) => {
    const out = await post<JodView>(`/runs/${runId}/jod/cases/${caseId}/${path}`, body);
    res.setData(out);
    return out;
  };
  const approve = async (draftVersion: number) => {
    setBusy('approve');
    setErr(null);
    try {
      await call('draft/approve', { draftVersion });
    } catch (e) {
      setErr(e as ApiError);
      void res.reload();
    } finally {
      setBusy(null);
    }
  };
  /** Two distinct demo records: submission first, then e-verification with the code that submission generated. */
  const submitAndVerify = async (draftVersion: number) => {
    setBusy('submit');
    setErr(null);
    try {
      let out = c?.submission ? res.data! : await call('demo-submission', { draftVersion });
      const code = out.taxCase?.submission?.demoCode;
      if (!code) throw new ApiError('SUBMISSION_REQUIRED', 409, 'Record the practice submission first.');
      out = await call('demo-verification', { demoCode: code });
    } catch (e) {
      setErr(e as ApiError);
      void res.reload();
    } finally {
      setBusy(null);
    }
  };

  if (res.error?.code === 'FORBIDDEN')
    return (
      <AppShell module="JOD" persona={t('jod.persona')}>
        <Gate runId={runId} onDone={res.reload} />
      </AppShell>
    );
  if (!v || !c) {
    return (
      <AppShell module="JOD" persona={t('jod.persona')}>
        <div className="page">{res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : <Loading />}</div>
      </AppShell>
    );
  }
  const d = c.draftCurrent ?? (c.submission ? c.draft : null);
  const order = ['DRAFT_READY', 'DRAFT_APPROVED', 'DEMO_SUBMITTED', 'DEMO_VERIFIED'];
  const idx = order.indexOf(c.status);
  const steps = [t('jod.step.ready'), t('jod.step.approved'), t('jod.step.submitted'), t('jod.step.verified')].map((label, i) => ({
    label,
    state: (idx > i || (idx === 3 && i === 3) ? 'done' : idx === i ? 'current' : 'todo') as 'done' | 'current' | 'todo',
  }));

  return (
    <AppShell module="JOD" persona={t('jod.persona')}>
      <div className="page page-narrow stack">
        <PageHeading ref={headRef} eyebrow={t('jod.whoYear', { fy: c.labels.fy })} sub={c.status === 'DEMO_VERIFIED' ? undefined : t('jod.draftSub')}>
          {c.status === 'DEMO_VERIFIED' ? t('jod.doneTitle') : t('jod.draftTitle')}
        </PageHeading>
        {!d ? (
          <Notice tone="warn" title={t('jod.noCurrentDraft')}>
            <p>{t('jod.noCurrentDraftBody')}</p>
            <div className="row">
              <Link className="btn btn-secondary btn-sm" to={`/jod/review/${c.id}?run=${runId}`}>
                {t('jod.backToReview')}
              </Link>
            </div>
          </Notice>
        ) : (
          <>
            <ol className="stepper" aria-label={t('jod.stepsAria')}>
              {steps.map((s) => (
                <li key={s.label} data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
                  <Icon name={s.state === 'done' ? 'checkCircle' : s.state === 'current' ? 'clock' : 'info'} size={16} />
                  <span>
                    {s.label}
                    <span className="sr-only"> · {t(`jod.stepState.${s.state}` as Key)}</span>
                  </span>
                </li>
              ))}
            </ol>
            <ol className="stepper" aria-label={t('jod.ranAria')}>
              {(['read', 'match', 'confirm', 'form'] as const).map((k) => (
                <li key={k} data-state="done">
                  <Icon name="checkCircle" size={16} /> {t(`jod.ran.${k}` as Key)}
                </li>
              ))}
            </ol>
            <p className="small muted">{t('jod.ranNote')}</p>
            {c.postSubmissionNotice && (
              <Notice tone="warn" title={t('jod.changedAfterSubmitTitle')}>
                <p>{t('jod.changedAfterSubmitBody')}</p>
              </Notice>
            )}

            {c.status === 'DEMO_VERIFIED' && (
              <section className="receipt fade-in" aria-label={t('jod.doneTitle')}>
                <div className="receipt-head">
                  <Icon name="checkCircle" size={44} />
                  <div>
                    <p style={{ fontWeight: 700, color: 'var(--navy)' }}>{t('jod.doneLine')}</p>
                    <p className="small">{t('jod.doneHonest')}</p>
                  </div>
                </div>
                <div className="receipt-body">
                  <div className="spread">
                    <span className="muted">{t('jod.estimate')}</span>
                    <Money paise={d.estimatedRefundPaise} className="hero-amount" strong />
                  </div>
                  <p className="small">{t('jod.doneRefund')}</p>
                </div>
              </section>
            )}
            {c.status === 'DEMO_VERIFIED' && (v.raksha || v.rakshaOffer) && (
              <RakshaCard runId={runId} caseId={caseId} cover={v.raksha ?? null} offer={v.rakshaOffer ?? null} onDone={(out) => res.setData(out)} />
            )}

            <section className="panel stack" aria-labelledby="fs-h">
              <div className="panel-title">
                <h2 id="fs-h">{t('jod.filingSummary')}</h2>
                <Badge tone="info" icon="doc">
                  {t('jod.demoSummary')}
                </Badge>
              </div>
              <dl className="kv">
                <dt>{t('jod.formLabel')}</dt>
                <dd>{d.form}</dd>
              </dl>
              <table className="data">
                <caption className="sr-only">{t('jod.filingSummary')}</caption>
                <tbody>
                  <SumRow label={t('jod.statementGross')} paise={d.statementGrossPaise} />
                  {d.incentivePaise > 0 && <SumRow label={t('jod.plusIncentive')} paise={d.incentivePaise} />}
                  <SumRow label={t('jod.grossToDeclare')} paise={d.grossPaise} strong />
                  <SumRow label={t('jod.presumptive')} paise={d.presumptiveIncomePaise} />
                  <SumRow label={t('jod.illustrativeTax')} paise={d.illustrativeTaxPaise} />
                  <SumRow label={t('jod.tdsOnStatements')} paise={d.statementTdsPaise} />
                  <SumRow label={t('jod.matchedLabel')} paise={d.matchedCreditsPaise} />
                  {d.unmatchedCreditsPaise > 0 && <SumRow label={t('jod.awaitingDeductorExcluded')} paise={d.unmatchedCreditsPaise} />}
                  <SumRow label={t('jod.estimate')} paise={d.estimatedRefundPaise} strong />
                </tbody>
              </table>
              <p className="small">{d.unmatchedCreditsPaise > 0 ? t('jod.estimateMismatch', { matched: inr(d.matchedCreditsPaise), unmatched: inr(d.unmatchedCreditsPaise) }) : t('jod.estimateNote')}</p>
              {c.followUps.length > 0 && (
                <div className="stack-sm">
                  <h3 className="small muted">{t('jod.tasks')}</h3>
                  {c.followUps.map((f) => (
                    <div key={f.id} className="spread small">
                      <span>{t('jod.taskDeductor', { amount: inr(f.amountPaise), payer: PAYER[f.payer] })}</span>
                      <Badge tone={f.status === 'OPEN' ? 'warn' : 'info'}>{t(`jod.task.${f.status}` as Key)}</Badge>
                    </div>
                  ))}
                </div>
              )}
              <p className="small muted">
                {t('jod.versions', { rule: d.ruleVersion, draft: d.version, caseV: d.caseVersion })} · {t('jod.sourceRows', { n: d.sourceRowIds.length })}
              </p>
            </section>

            {c.status !== 'DEMO_VERIFIED' && (
              <section className="panel stack-sm demo-portal" aria-labelledby="portal-h">
                <div className="panel-title">
                  <h2 id="portal-h">{t('jod.handoffTitle')}</h2>
                  <Badge tone="warn">{t('jod.demoPortal')}</Badge>
                </div>
                <InlineError error={err} />
                {c.status === 'DRAFT_READY' && (
                  <>
                    <p className="small">{t('jod.approveHint')}</p>
                    <button type="button" className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => approve(d.version)}>
                      {t('jod.approve')}
                    </button>
                  </>
                )}
                {(c.status === 'DRAFT_APPROVED' || c.status === 'DEMO_SUBMITTED') && (
                  <>
                    <p className="small">{t('jod.handoffBody')}</p>
                    <a
                      className="btn btn-secondary btn-block"
                      href={v.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void post(`/runs/${runId}/jod/cases/${caseId}/handoff-opened`).then(() => res.reload()).catch(() => undefined)}
                    >
                      {t('jod.goOfficial')} <Icon name="external" size={18} />
                      <span className="sr-only">{t('common.newTab')}</span>
                    </a>
                    <p className="small muted">{c.handoffOpenedAt ? t('jod.handoffOpened') : t('jod.handoffHint')}</p>
                    <div className="field">
                      <label htmlFor="democode">{t('jod.demoCodeLabel')}</label>
                      <input id="democode" className="input num" readOnly value={c.submission?.demoCode ?? t('jod.demoCodeAfterSubmit')} aria-describedby="democode-hint" />
                      <span id="democode-hint" className="hint">
                        {t('jod.demoCodeHint')}
                      </span>
                    </div>
                    <button type="button" className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => submitAndVerify(d.version)}>
                      {busy === 'submit' && <span className="spinner" aria-hidden="true" />}
                      {t('jod.submitVerify')}
                    </button>
                  </>
                )}
              </section>
            )}

            <dl className="kv small panel panel-tight" aria-live="polite">
              <dt>{t('jod.st.handoff')}</dt>
              <dd>{c.handoffOpenedAt ? t('jod.st.opened') : t('jod.st.notYet')}</dd>
              <dt>{t('jod.st.submission')}</dt>
              <dd>{c.submission ? t('jod.st.demoRecordedAck', { ack: c.submission.ack }) : t('jod.st.notYet')}</dd>
              <dt>{t('jod.st.verification')}</dt>
              <dd>{c.verification ? t('jod.st.demoVerified') : t('jod.st.notYet')}</dd>
              <dt>{t('jod.st.realStatus')}</dt>
              <dd>{t('jod.st.checkPortal')}</dd>
            </dl>
            <div className="row no-print">
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => window.print()}>
                {t('jod.print')}
              </button>
              <Link className="btn btn-quiet btn-sm" to={`/jod/review/${c.id}?run=${runId}`}>
                {t('jod.backToReview')}
              </Link>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function SumRow({ label, paise, strong = false }: { label: string; paise: number; strong?: boolean }) {
  return (
    <tr>
      <th scope="row" style={{ textTransform: 'none', letterSpacing: 0, fontSize: '0.95rem', color: 'var(--text)', fontWeight: strong ? 700 : 500 }}>
        {label}
      </th>
      <td className="r">
        <Money paise={paise} strong={strong} />
      </td>
    </tr>
  );
}

/* ======================= Raksha: the refund becomes cover (demo insurer) ======================= */
const lakh = (paise: number) => `₹${Math.round(paise / 100 / 100000)} lakh`;

function RakshaCard({ runId, caseId, cover, offer, onDone }: { runId: string; caseId: string; cover: RakshaCover | null; offer: RakshaOffer | null; onDone: (v: JodView) => void }) {
  const { t, locale } = useI18n();
  const [phase, setPhase] = useState<'offer' | 'confirm' | 'kept'>('offer');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const o = cover ?? offer;
  const stage = cover ? 'covered' : phase;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    headRef.current?.focus();
  }, [stage]);
  if (!o) return null;
  const p = {
    name: o.nominee.name,
    relation: o.nominee.relation,
    phone: o.nominee.phoneMasked,
    cover: lakh(o.coverPaise),
    premium: inr(o.premiumPaise),
    toBank: inr(o.toBankPaise),
    estimate: inr(o.estimatePaise),
    pending: o.upgradeQueued ? inr(o.upgradeQueued.extraPremiumPaise + o.upgradeQueued.extraToBankPaise) : '',
  };
  const upgradeParams = (u: NonNullable<RakshaOffer['upgradeQueued']>) => ({
    ...p,
    cover: lakh(u.coverPaise),
    extraPremium: inr(u.extraPremiumPaise),
    extraToBank: inr(u.extraToBankPaise),
    total: inr(o.toBankPaise + u.extraToBankPaise),
  });
  const confirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      const out = await post<JodView>(`/runs/${runId}/jod/cases/${caseId}/raksha`, { confirm: true });
      onDone(out);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const title = stage === 'covered' ? t('raksha.coveredTitle', p) : stage === 'confirm' ? t('raksha.confirmTitle') : t('raksha.title', p);
  return (
    <section className="panel stack-sm raksha-card" aria-labelledby="raksha-h">
      <div className="panel-title">
        <div className="stack-sm" style={{ gap: 2 }}>
          <span className="eyebrow">{t('raksha.eyebrow')}</span>
          <h2 id="raksha-h" ref={headRef} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <Badge tone="neutral" icon="info">
          {t('raksha.demoInsurer')}
        </Badge>
      </div>

      {stage === 'offer' && (
        <>
          <p className="raksha-line">{t(`raksha.lineHi.${o.plan}` as Key, p)}</p>
          {locale === 'en' && <p className="small muted">{t(`raksha.lineEn.${o.plan}` as Key, p)}</p>}
          <p className="small">{t('raksha.nominee', p)}</p>
          <p className="small muted">{t('raksha.pricing')}</p>
          <InlineError error={err} />
          <button type="button" className="btn btn-primary btn-block" onClick={() => setPhase('confirm')}>
            {t('raksha.protect', p)}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'center' }} onClick={() => setPhase('kept')}>
            {t('raksha.keep')}
          </button>
        </>
      )}

      {stage === 'kept' && (
        <>
          <p>{t('raksha.keptNote')}</p>
          <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPhase('offer')}>
            {t('raksha.changeMind')}
          </button>
        </>
      )}

      {stage === 'confirm' && (
        <>
          <dl className="kv">
            <dt>{t('raksha.termCover')}</dt>
            <dd>{t('raksha.termCoverValue', p)}</dd>
            <dt>{t('raksha.termNominee')}</dt>
            <dd>{t('raksha.termNomineeValue', p)}</dd>
            <dt>{t('raksha.termPremium')}</dt>
            <dd>{t('raksha.termPremiumValue', p)}</dd>
            <dt className="kv-total">{t('raksha.termToBank')}</dt>
            <dd className="kv-total">
              <Money paise={o.toBankPaise} />
            </dd>
            <dt>{t('raksha.termValid')}</dt>
            <dd>{t('raksha.termValidValue')}</dd>
          </dl>
          {o.upgradeQueued && <p className="small">{t('raksha.upgradeQueued', upgradeParams(o.upgradeQueued))}</p>}
          <p className="small muted">{t('raksha.confirmHonest')}</p>
          <InlineError error={err} />
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={confirm}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {t('raksha.confirm')}
          </button>
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => setPhase('offer')}>
            {t('common.back')}
          </button>
        </>
      )}

      {stage === 'covered' && cover && (
        <>
          <p className="raksha-covered" role="status">
            <Icon name="checkCircle" size={28} />
            <span>{t('raksha.coveredLine', p)}</span>
          </p>
          <p>{t('raksha.coveredBank', p)}</p>
          {cover.upgradeQueued && (
            <div className="stack-sm">
              <span>
                <Badge tone="info" icon="clock">
                  {t('raksha.upgradeBadge')}
                </Badge>
              </span>
              <p className="small">{t('raksha.upgradeQueued', upgradeParams(cover.upgradeQueued))}</p>
            </div>
          )}
          <p className="small">{t('raksha.nominee', p)}</p>
          <p className="small muted">
            {t('raksha.pricing')} {t('raksha.confirmHonest')}
          </p>
        </>
      )}
    </section>
  );
}
