import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Explanation, Icon, InlineError, Loading, Money, Notice, PageHeading, Sheet, inr, type Tone } from '../../components/ui';
import type { Key } from '../../locales/en';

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
  sources?: SourceDoc[];
  explanations?: { path: string; reasonCode: string; params: Record<string, number | string>; evidenceIds: string[] }[];
  ruleVersion?: string;
  officialUrl?: string;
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
  const headRef = useFocusHeading<HTMLHeadingElement>(caseId);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ field: string; value: unknown } | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [evidence, setEvidence] = useState<Payer | null>(null);
  const v = res.data;
  const c = v?.taxCase;
  /** what the control shows: the server value, or the choice being saved right now */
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
  const draft = async () => {
    if (!c) return;
    setBusy('draft');
    setErr(null);
    try {
      await post(`/runs/${runId}/jod/cases/${c.id}/draft`);
      nav(`/jod/draft/${c.id}?run=${runId}`);
    } catch (e) {
      setErr(e as ApiError);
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
  const rapido = R.rows.find((r) => r.reasonCodes.includes('AIS_HIGHER_POSSIBLE_INCENTIVE'));
  const unmatched = R.rows.filter((r) => r.tdsStatus !== 'MATCHED' && R.loaded['26as']);
  const sourcesOrder: SourceDoc['key'][] = ['swiggy', 'zomato', 'rapido', 'ais', '26as'];
  const ready = R.blockers.length === 0 && R.profileIssues.length === 0;

  return (
    <AppShell module="JOD" persona={t('jod.persona')}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={`${c.labels.fy} · ${c.labels.ay}`} sub={t('jod.reviewSub')}>
          {t('jod.reviewTitle')}
        </PageHeading>
        <div className="row">
          <Badge tone={statusTone(c.status)}>{t(`jod.status.${c.status}` as Key)}</Badge>
          {c.draftCurrent && (
            <Link className="btn btn-secondary btn-sm" to={`/jod/draft/${c.id}?run=${runId}`}>
              {t('jod.openDraft')}
            </Link>
          )}
        </div>
        {c.followUps.some((f) => f.status === 'RECORD_UPDATED_REVIEW_NEEDED') && (
          <Notice tone="info" title={t('jod.recordUpdatedTitle')} live>
            <p>{t('jod.recordUpdatedBody')}</p>
          </Notice>
        )}

        <div className="layout-main-rail">
          <div className="stack">
            <section className="panel stack-sm" aria-labelledby="pf-h">
              <h2 id="pf-h">{t('jod.preflight')}</h2>
              <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {sourcesOrder.map((k) => (
                  <li key={k} className="spread">
                    <span>{t(`jod.src.${k}` as Key)}</span>
                    {R.loaded[k] ? <Badge tone="ok">{t('jod.loaded')}</Badge> : <Badge tone="bad">{t('jod.missing')}</Badge>}
                  </li>
                ))}
              </ul>
              {R.missing.includes('26as') && (
                <div className="row">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => confirm('add26as', true)}>
                    {t('jod.add26as')}
                  </button>
                  <span className="small muted">{t('jod.missingBody')}</span>
                </div>
              )}
            </section>

            <section className="panel stack" aria-labelledby="rows-h">
              <div className="panel-title">
                <h2 id="rows-h">{t('jod.rowsTitle')}</h2>
                <span className="small muted">{t('jod.rowsHint')}</span>
              </div>
              <table className="data stackable">
                <caption className="sr-only">{t('jod.rowsTitle')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('jod.colSource')}</th>
                    <th scope="col" className="r">
                      {t('jod.colStatement')}
                    </th>
                    <th scope="col" className="r">
                      {t('jod.colAis')}
                    </th>
                    <th scope="col" className="r">
                      {t('jod.colTds')}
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
                      <td className="cell-head" data-label={t('jod.colSource')}>
                        {PAYER[r.payer]}
                      </td>
                      <td className="r" data-label={t('jod.colStatement')}>
                        <Money paise={r.statementGrossPaise} />
                      </td>
                      <td className="r" data-label={t('jod.colAis')}>
                        <span className="stack-sm" style={{ alignItems: 'flex-end', gap: 2 }}>
                          {r.aisGrossPaise === null ? '—' : <Money paise={r.aisGrossPaise} />}
                          <MatchBadge s={r.grossStatus} />
                        </span>
                      </td>
                      <td className="r" data-label={t('jod.colTds')}>
                        <Money paise={r.statementTdsPaise} />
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
                  <tr className="total">
                    <td className="cell-head" data-label="">
                      {t('jod.totals')}
                    </td>
                    <td className="r" data-label={t('jod.colStatement')}>
                      <Money paise={R.statementGrossPaise} />
                    </td>
                    <td className="r" data-label={t('jod.colAis')} />
                    <td className="r" data-label={t('jod.colTds')}>
                      <Money paise={R.statementTdsPaise} />
                    </td>
                    <td className="r" data-label={t('jod.col26as')}>
                      <Money paise={R.matchedCreditsPaise} />
                    </td>
                    <td data-label="" />
                  </tr>
                </tbody>
              </table>
              <label className="check">
                <input type="checkbox" checked={shown('rowsConfirmed', c.rowsConfirmed)} disabled={busy !== null || c.rowsConfirmed} onChange={() => confirm('rowsConfirmed', true)} />
                <span>{t('jod.rowsConfirm')}</span>
              </label>
            </section>

            {rapido && (
              <section className="panel stack" aria-labelledby="inc-h" style={{ borderColor: c.incentiveChoice && c.incentiveChoice !== 'UNSURE' ? 'var(--divider)' : 'var(--warn-line)' }}>
                <div className="panel-title">
                  <h2 id="inc-h">{t('jod.incTitle', { amount: inr(R.incentiveCandidatePaise) })}</h2>
                  {c.incentiveChoice && c.incentiveChoice !== 'UNSURE' ? <Badge tone="ok">{t('jod.confirmedByYou')}</Badge> : <Badge tone="warn">{t('explain.awaiting')}</Badge>}
                </div>
                {v.explanations
                  ?.filter((e) => e.reasonCode === 'JOD_INCENTIVE_CANDIDATE')
                  .map((e) => <Explanation key={e.reasonCode} reasonCode={e.reasonCode} params={e.params} evidenceIds={e.evidenceIds} path={e.path} awaiting={!c.incentiveChoice || c.incentiveChoice === 'UNSURE'} />)}
                <fieldset disabled={busy !== null}>
                  <legend className="label" style={{ fontSize: '1rem' }}>
                    {t('jod.incLegend')}
                  </legend>
                  {(['SEPARATE', 'INCLUDED', 'UNSURE'] as const).map((o) => (
                    <label key={o} className="choice">
                      <input type="radio" name="inc" checked={shown('incentive', c.incentiveChoice) === o} onChange={() => confirm('incentive', o)} />
                      <span className="choice-title">{t(`jod.inc.${o}` as Key)}</span>
                      <span className="choice-amount">{o === 'SEPARATE' ? inr(R.statementGrossPaise + R.incentiveCandidatePaise) : o === 'INCLUDED' ? inr(R.statementGrossPaise) : ''}</span>
                      <span className="choice-detail">{t(`jod.inc.${o}.detail` as Key)}</span>
                    </label>
                  ))}
                </fieldset>
              </section>
            )}

            {unmatched.length > 0 && (
              <section className="panel stack" aria-labelledby="um-h" style={{ borderColor: c.ackUnmatched ? 'var(--divider)' : 'var(--warn-line)' }}>
                <div className="panel-title">
                  <h2 id="um-h">{t('jod.unmatchedTitle')}</h2>
                  {c.ackUnmatched ? <Badge tone="ok">{t('jod.acknowledged')}</Badge> : <Badge tone="warn">{t('explain.awaiting')}</Badge>}
                </div>
                {v.explanations
                  ?.filter((e) => e.reasonCode === 'TAX_CREDIT_NOT_MATCHED')
                  .map((e) => <Explanation key={e.reasonCode} reasonCode={e.reasonCode} params={e.params} evidenceIds={e.evidenceIds} path={e.path} />)}
                <dl className="kv">
                  <dt>{t('jod.matchedLabel')}</dt>
                  <dd>
                    <Money paise={R.matchedCreditsPaise} />
                  </dd>
                  <dt>{t('jod.awaitingDeductor')}</dt>
                  <dd>
                    <Money paise={R.unmatchedCreditsPaise} />
                  </dd>
                </dl>
                <p className="small">{t('jod.unmatchedNext')}</p>
                <label className="check">
                  <input type="checkbox" checked={shown('ackUnmatched', c.ackUnmatched)} disabled={busy !== null || c.ackUnmatched} onChange={() => confirm('ackUnmatched', true)} />
                  <span>{t('jod.ackLabel', { matched: inr(R.matchedCreditsPaise), unmatched: inr(R.unmatchedCreditsPaise) })}</span>
                </label>
              </section>
            )}

            <section className="panel stack" aria-labelledby="prof-h">
              <h2 id="prof-h">{t('jod.profileTitle')}</h2>
              <p className="small muted">{t('jod.profileHint')}</p>
              <ProfileQ label={t('jod.q.residency')} name="residency" value={shown('profile.residency', c.profile.residency)} options={[['RESIDENT', t('jod.a.resident')], ['NON_RESIDENT', t('jod.a.nonResident')]]} onPick={(x) => confirm('profile.residency', x)} disabled={busy !== null} />
              <ProfileQ label={t('jod.q.otherIncome')} name="otherIncome" value={shown('profile.otherIncome', c.profile.otherIncome)} options={[['NONE', t('jod.a.none')], ['YES', t('jod.a.yes')]]} onPick={(x) => confirm('profile.otherIncome', x)} disabled={busy !== null} />
              <ProfileQ label={t('jod.q.receipts')} name="receipts" value={shown('profile.receipts', c.profile.receipts)} options={[['DIGITAL', t('jod.a.digital')], ['SOME_CASH', t('jod.a.someCash')]]} onPick={(x) => confirm('profile.receipts', x)} disabled={busy !== null} />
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
          </div>

          <aside className="stack rail-sticky" aria-label={t('jod.summaryAria')}>
            <section className="panel stack-sm" aria-labelledby="sum-h">
              <h2 id="sum-h">{t('jod.summary')}</h2>
              <dl className="kv">
                <dt>{t('jod.statementGross')}</dt>
                <dd>
                  <Money paise={R.statementGrossPaise} />
                </dd>
                {c.incentiveChoice === 'SEPARATE' && (
                  <>
                    <dt>{t('jod.plusIncentive')}</dt>
                    <dd>
                      <Money paise={R.incentiveCandidatePaise} />
                    </dd>
                  </>
                )}
                <dt className="kv-total">{t('jod.grossToDeclare')}</dt>
                <dd className="kv-total">{c.incentiveChoice === 'UNSURE' || (rapido && !c.incentiveChoice) ? t('jod.pendingChoice') : <Money paise={R.statementGrossPaise + (c.incentiveChoice === 'SEPARATE' ? R.incentiveCandidatePaise : 0)} />}</dd>
                <dt>{t('jod.tdsOnStatements')}</dt>
                <dd>
                  <Money paise={R.statementTdsPaise} />
                </dd>
                <dt>{t('jod.matchedLabel')}</dt>
                <dd>{R.loaded['26as'] ? <Money paise={R.matchedCreditsPaise} /> : '—'}</dd>
                {R.unmatchedCreditsPaise > 0 && R.loaded['26as'] && (
                  <>
                    <dt>{t('jod.awaitingDeductor')}</dt>
                    <dd>
                      <Money paise={R.unmatchedCreditsPaise} />
                    </dd>
                  </>
                )}
              </dl>
              {!ready && R.profileIssues.length === 0 && (
                <div className="stack-sm">
                  <h3 className="small muted">{t('jod.stillToDo')}</h3>
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                    {R.blockers.map((b) => (
                      <li key={b}>{t(`jod.blocker.${b}` as Key)}</li>
                    ))}
                  </ul>
                </div>
              )}
              <InlineError error={err} />
              <button type="button" className="btn btn-primary btn-block" disabled={!ready || busy !== null} aria-disabled={!ready} onClick={draft}>
                {busy === 'draft' && <span className="spinner" aria-hidden="true" />}
                {c.draftCurrent ? t('jod.openDraft') : t('jod.prepareDraft')}
              </button>
              {!ready && <p className="small muted">{R.profileIssues.length ? t('jod.draftBlockedReview') : t('jod.draftBlocked')}</p>}
            </section>
          </aside>
        </div>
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
  const rows = payer
    ? sources.flatMap((d) => d.rows.filter((r) => r.payer === payer).map((r) => ({ d, r })))
    : [];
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

/* ======================= /jod/draft/:caseId ======================= */
export function JodDraftPage() {
  const { caseId = '' } = useParams();
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const res = useJod(runId);
  const headRef = useFocusHeading<HTMLHeadingElement>(caseId);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [code, setCode] = useState('');
  const v = res.data;
  const c = v?.taxCase;

  const act = async (name: string, path: string, body?: unknown) => {
    setBusy(name);
    setErr(null);
    try {
      const out = await post<JodView>(`/runs/${runId}/jod/cases/${caseId}/${path}`, body);
      res.setData(out);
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
  const steps: { key: string; label: string; state: 'done' | 'current' | 'todo' }[] = (() => {
    const s = c.status;
    const order = ['DRAFT_READY', 'DRAFT_APPROVED', 'DEMO_SUBMITTED', 'DEMO_VERIFIED'];
    const idx = order.indexOf(s);
    return [
      { key: 'ready', label: t('jod.step.ready') },
      { key: 'approved', label: t('jod.step.approved') },
      { key: 'submitted', label: t('jod.step.submitted') },
      { key: 'verified', label: t('jod.step.verified') },
    ].map((x, i) => ({ ...x, state: idx > i || (idx === 3 && i === 3) ? 'done' : idx === i ? 'current' : 'todo' }));
  })();

  return (
    <AppShell module="JOD" persona={t('jod.persona')}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={`${c.labels.fy} · ${c.labels.ay}`} sub={t('jod.draftSub')}>
          {t('jod.draftTitle')}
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
                <li key={s.key} data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
                  <Icon name={s.state === 'done' ? 'checkCircle' : s.state === 'current' ? 'clock' : 'info'} size={16} />
                  <span>
                    {s.label}
                    <span className="sr-only"> · {t(`jod.stepState.${s.state}` as Key)}</span>
                  </span>
                </li>
              ))}
            </ol>
            {c.postSubmissionNotice && (
              <Notice tone="warn" title={t('jod.changedAfterSubmitTitle')}>
                <p>{t('jod.changedAfterSubmitBody')}</p>
              </Notice>
            )}
            <div className="layout-main-rail">
              <div className="stack">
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
                    </tbody>
                  </table>
                  <div className="panel panel-tight" style={{ borderColor: 'var(--primary)', background: 'var(--ok-bg)' }}>
                    <div className="spread">
                      <span className="label">{t('jod.estimate')}</span>
                      <Money paise={d.estimatedRefundPaise} className="hero-amount" strong />
                    </div>
                    <p className="small" style={{ color: 'var(--ok-fg)' }}>
                      {d.unmatchedCreditsPaise > 0 ? t('jod.estimateMismatch', { matched: inr(d.matchedCreditsPaise), unmatched: inr(d.unmatchedCreditsPaise) }) : t('jod.estimateNote')}
                    </p>
                  </div>
                  <div className="stack-sm">
                    <h3 className="small muted">{t('jod.assumptions')}</h3>
                    <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                      {d.assumptions.map((a) => (
                        <li key={a}>{t(`jod.assume.${a}` as Key)}</li>
                      ))}
                    </ul>
                  </div>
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
                  <Notice tone="info" title={t('jod.refundWho')}>
                    <p className="small">{t('jod.refundWhoBody')}</p>
                  </Notice>
                </section>
              </div>

              <aside className="stack rail-sticky no-print" aria-label={t('jod.actionsAria')}>
                <section className="panel stack-sm" aria-labelledby="act-h">
                  <h2 id="act-h">{t('jod.nextSteps')}</h2>
                  <div className="spread">
                    <span className="small muted">{t('jod.estimate')}</span>
                    <Money paise={d.estimatedRefundPaise} strong className="choice-amount" />
                  </div>
                  <InlineError error={err} />
                  <div aria-live="polite" className="stack-sm">
                    {c.status === 'DRAFT_READY' && (
                      <>
                        <p className="small">{t('jod.approveHint')}</p>
                        <button type="button" className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => act('approve', 'draft/approve', { draftVersion: d.version })}>
                          {t('jod.approve')}
                        </button>
                      </>
                    )}
                    {(c.status === 'DRAFT_APPROVED' || c.status === 'DEMO_SUBMITTED' || c.status === 'DEMO_VERIFIED') && (
                      <Notice tone="ok" title={t('jod.approvedTitle')}>
                        <p className="small">{t('jod.approvedBody')}</p>
                      </Notice>
                    )}
                    {c.status !== 'DRAFT_READY' && (
                      <>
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
                      </>
                    )}
                    {c.status === 'DRAFT_APPROVED' && (
                      <button type="button" className="btn btn-secondary btn-block" disabled={busy !== null} onClick={() => act('submit', 'demo-submission', { draftVersion: d.version })}>
                        {t('jod.simSubmit')}
                      </button>
                    )}
                    {c.status === 'DEMO_SUBMITTED' && c.submission && (
                      <div className="stack-sm">
                        <Notice tone="info" title={t('jod.submittedTitle')}>
                          <p className="small">{t('jod.submittedBody', { ack: c.submission.ack })}</p>
                        </Notice>
                        <p className="small">
                          {t('jod.demoCodeShown')} <strong className="num">{c.submission.demoCode.split('').join(' ')}</strong>
                        </p>
                        <div className="field">
                          <label htmlFor="democode">{t('jod.demoCodeLabel')}</label>
                          <input id="democode" className="input num" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-describedby="democode-hint" />
                          <span id="democode-hint" className="hint">
                            {t('jod.demoCodeHint')}
                          </span>
                        </div>
                        <button type="button" className="chip-btn" onClick={() => setCode(c.submission!.demoCode)}>
                          {t('jod.useDemoCode')}
                        </button>
                        <button type="button" className="btn btn-primary btn-block" disabled={busy !== null || code.length !== 6} onClick={() => act('verify', 'demo-verification', { demoCode: code })}>
                          {t('jod.simVerify')}
                        </button>
                      </div>
                    )}
                    {c.status === 'DEMO_VERIFIED' && (
                      <Notice tone="ok" title={t('jod.verifiedTitle')}>
                        <p className="small">{t('jod.verifiedBody')}</p>
                      </Notice>
                    )}
                  </div>
                  <hr className="divider" />
                  <dl className="kv small">
                    <dt>{t('jod.st.handoff')}</dt>
                    <dd>{c.handoffOpenedAt ? t('jod.st.opened') : t('jod.st.notYet')}</dd>
                    <dt>{t('jod.st.submission')}</dt>
                    <dd>{c.submission ? t('jod.st.demoRecorded') : t('jod.st.notYet')}</dd>
                    <dt>{t('jod.st.verification')}</dt>
                    <dd>{c.verification ? t('jod.st.demoVerified') : t('jod.st.notYet')}</dd>
                    <dt>{t('jod.st.realStatus')}</dt>
                    <dd>{t('jod.st.checkPortal')}</dd>
                  </dl>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => window.print()}>
                    {t('jod.print')}
                  </button>
                  <Link className="btn btn-quiet btn-sm" to={`/jod/review/${c.id}?run=${runId}`}>
                    {t('jod.backToReview')}
                  </Link>
                </section>
              </aside>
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
