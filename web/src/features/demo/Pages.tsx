import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { get } from '../../lib/api';
import { useFocusHeading, useResource } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, Loading, Money, Notice, PageHeading, fmtDuration, fmtTime, inr } from '../../components/ui';
import { Receipt } from '../../components/receipt';
import type { Key } from '../../locales/en';

interface BeatResult {
  beat: string;
  endpoint: string;
  targetSeconds: number | null;
  prototype: { count: number; medianMs: number | null; labels: string[] };
  manual: { count: number; medianMs: number | null; labels: string[] };
  improvementPct: number | null;
  runs: { id: string; runId: string | null; kind: string; label: string; status: string; startedAt: string; endedAt: string | null; elapsedMs: number | null; operator: string | null; note: string | null }[];
}
interface Results {
  beats: BeatResult[];
  outcomes: { scene: string; runId: string; id: string; module: string; amountPaise: number; createdAt: string; estimate?: boolean }[];
}

export function ResultsPage() {
  const { t } = useI18n();
  const headRef = useFocusHeading<HTMLHeadingElement>('results');
  const res = useResource(() => get<Results>('/demo/results'), []);
  const [copied, setCopied] = useState<string | null>(null);
  const r = res.data;

  const copy = async () => {
    if (!r) return;
    const lines = [
      'Paisa Wapas · Team Akshar · demo results (synthetic data, simulated money)',
      ...r.beats.map(
        (b) =>
          `${t(`beat.${b.beat}` as Key)} — endpoint: ${b.endpoint}. Prototype: ${b.prototype.count ? `${fmtDuration(b.prototype.medianMs)} median, n=${b.prototype.count} (${b.prototype.labels.join('/')})` : 'not measured'}. Manual: ${b.manual.count ? `${fmtDuration(b.manual.medianMs)} median, n=${b.manual.count} (${b.manual.labels.join('/')})` : 'baseline pending'}.${b.targetSeconds ? ` Target ${b.targetSeconds}s (not a measurement).` : ''}`,
      ),
      ...r.outcomes.map((o) => `${o.id} ${o.module} ${inr(o.amountPaise)} (simulated)`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(t('results.copied'));
    } catch {
      setCopied(t('results.copyFailed'));
    }
  };

  return (
    <AppShell stage>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={t('results.eyebrow')} sub={t('results.sub')}>
          {t('results.title')}
        </PageHeading>
        {res.loading && !r && <Loading />}
        {res.error && <ErrorState error={res.error} onRetry={res.reload} />}
        {r && (
          <>
            <Notice tone="info" title={t('results.honestyTitle')}>
              <p className="small">{t('results.honestyBody')}</p>
            </Notice>
            <section className="panel" aria-labelledby="rt-h">
              <h2 id="rt-h">{t('results.tableTitle')}</h2>
              <table className="data stackable" style={{ marginTop: 12 }}>
                <caption className="sr-only">{t('results.tableTitle')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('results.colScene')}</th>
                    <th scope="col">{t('results.colPrototype')}</th>
                    <th scope="col">{t('results.colManual')}</th>
                    <th scope="col">{t('results.colChange')}</th>
                    <th scope="col">{t('results.colTarget')}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.beats.map((b) => (
                    <tr key={b.beat}>
                      <td className="cell-head" data-label={t('results.colScene')}>
                        <span style={{ display: 'block' }}>{t(`beat.${b.beat}` as Key)}</span>
                        <span className="hint" style={{ fontWeight: 400 }}>
                          {t('results.endpoint')}: {b.endpoint}
                        </span>
                      </td>
                      <td data-label={t('results.colPrototype')}>
                        {b.prototype.count ? (
                          <span>
                            <strong className="num">{fmtDuration(b.prototype.medianMs)}</strong>{' '}
                            <span className="hint">
                              {t('results.median')} · n={b.prototype.count} · {b.prototype.labels.map((l) => t(l === 'Live' ? 'console.labelLive' : 'console.labelRehearsal')).join(', ')}
                            </span>
                          </span>
                        ) : (
                          <Badge tone="neutral">{t('results.notMeasured')}</Badge>
                        )}
                      </td>
                      <td data-label={t('results.colManual')}>
                        {b.manual.count ? (
                          <span>
                            <strong className="num">{fmtDuration(b.manual.medianMs)}</strong>{' '}
                            <span className="hint">
                              {t('results.median')} · n={b.manual.count} · {b.manual.labels.map((l) => t(l === 'Live' ? 'console.labelLive' : 'console.labelRehearsal')).join(', ')}
                            </span>
                          </span>
                        ) : (
                          <Badge tone="neutral">{t('results.baselinePending')}</Badge>
                        )}
                      </td>
                      <td data-label={t('results.colChange')}>{b.improvementPct === null ? <span className="muted">—</span> : <strong className="num">{t('results.faster', { pct: b.improvementPct })}</strong>}</td>
                      <td data-label={t('results.colTarget')}>{b.targetSeconds ? <span className="muted num">{t('results.targetValue', { s: fmtDuration(b.targetSeconds * 1000) })}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="panel stack-sm" aria-labelledby="out-h">
              <h2 id="out-h">{t('results.outcomes')}</h2>
              {r.outcomes.length === 0 ? (
                <p className="muted">{t('results.noOutcomes')}</p>
              ) : (
                <ul className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {r.outcomes.map((o) => (
                    <li key={`${o.runId}-${o.id}`} className="spread">
                      {o.estimate ? (
                        <span className="receipt-id">
                          {o.id} <span className="hint">· {t('results.estimateOnly')}</span>
                        </span>
                      ) : (
                        <Link to={`/r/${o.runId}/${o.id}`} className="receipt-id">
                          {o.id}
                        </Link>
                      )}
                      <span className="small muted">{fmtTime(o.createdAt)}</span>
                      <Money paise={o.amountPaise} strong />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel stack-sm" aria-labelledby="runs-h">
              <h2 id="runs-h">{t('results.allRuns')}</h2>
              {r.beats.every((b) => b.runs.length === 0) ? (
                <p className="muted">{t('results.noRuns')}</p>
              ) : (
                <table className="data stackable">
                  <caption className="sr-only">{t('results.allRuns')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('results.colScene')}</th>
                      <th scope="col">{t('results.colKind')}</th>
                      <th scope="col">{t('results.colStatus')}</th>
                      <th scope="col" className="r">
                        {t('results.colElapsed')}
                      </th>
                      <th scope="col">{t('results.colStarted')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.beats.flatMap((b) =>
                      b.runs.map((x) => (
                        <tr key={x.id}>
                          <td className="cell-head" data-label={t('results.colScene')}>
                            {t(`beat.${b.beat}` as Key)}
                          </td>
                          <td data-label={t('results.colKind')}>
                            {x.kind === 'manual' ? t('results.manual') : t('results.prototype')} · {x.label === 'Live' ? t('console.labelLive') : t('console.labelRehearsal')}
                            {x.operator ? ` · ${x.operator}` : ''}
                          </td>
                          <td data-label={t('results.colStatus')}>
                            <Badge tone={x.status === 'COMPLETE' ? 'ok' : x.status === 'RUNNING' ? 'info' : 'warn'}>{t(`results.st.${x.status}` as Key)}</Badge>
                            {x.note && <span className="hint" style={{ display: 'block' }}>{x.note}</span>}
                          </td>
                          <td className="r num" data-label={t('results.colElapsed')}>
                            {fmtDuration(x.elapsedMs)}
                          </td>
                          <td className="num" data-label={t('results.colStarted')}>
                            {fmtTime(x.startedAt)}
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              )}
            </section>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={copy}>
                {t('results.copy')}
              </button>
              <Link to="/demo" className="btn btn-quiet">
                {t('common.backToConsole')}
              </Link>
              <span aria-live="polite" className="small muted">
                {copied}
              </span>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

export function RoadmapPage() {
  const { t } = useI18n();
  const headRef = useFocusHeading<HTMLHeadingElement>('roadmap');
  const card = (key: 'bharpai' | 'wapas', tone: 'info' | 'neutral') => (
    <section className="panel stack" aria-labelledby={`rm-${key}`}>
      <div className="panel-title">
        <h2 id={`rm-${key}`}>{t(`roadmap.${key}.title` as Key)}</h2>
        <Badge tone={tone} icon="clock">
          {t(`roadmap.${key}.badge` as Key)}
        </Badge>
      </div>
      <p>{t(`roadmap.${key}.job` as Key)}</p>
      <h3 className="small muted">{t('roadmap.wouldDo')}</h3>
      <ul style={{ margin: 0, paddingLeft: 20 }} className="stack-sm">
        {[1, 2, 3, 4].map((i) => (
          <li key={i}>{t(`roadmap.${key}.step${i}` as Key)}</li>
        ))}
      </ul>
      <h3 className="small muted">{t('roadmap.gates')}</h3>
      <ul style={{ margin: 0, paddingLeft: 20 }} className="small stack-sm">
        {[1, 2, 3].map((i) => (
          <li key={i}>{t(`roadmap.${key}.gate${i}` as Key)}</li>
        ))}
      </ul>
      <Notice tone="warn">
        <p className="small">{t(`roadmap.${key}.boundary` as Key)}</p>
      </Notice>
    </section>
  );
  return (
    <AppShell stage>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={t('roadmap.eyebrow')} sub={t('roadmap.sub')}>
          {t('roadmap.title')}
        </PageHeading>
        <Notice tone="info" title={t('roadmap.liveTitle')}>
          <p>{t('roadmap.liveBody')}</p>
        </Notice>
        <div className="grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))' }}>
          {card('bharpai', 'info')}
          {card('wapas', 'neutral')}
        </div>
        <section className="panel stack-sm">
          <h2>{t('roadmap.patternTitle')}</h2>
          <ol className="stepper" aria-label={t('roadmap.patternTitle')}>
            {['p1', 'p2', 'p3', 'p4'].map((p) => (
              <li key={p} data-state="todo">
                <Icon name="checkCircle" size={16} />
                {t(`roadmap.${p}` as Key)}
              </li>
            ))}
          </ol>
        </section>
        <Link to="/demo" className="btn btn-quiet" style={{ alignSelf: 'flex-start' }}>
          {t('common.backToConsole')}
        </Link>
      </div>
    </AppShell>
  );
}

export function SplitPage() {
  const [sp] = useSearchParams();
  const { t } = useI18n();
  const run = sp.get('run') ?? '';
  const ref = sp.get('ref') ?? '';
  const headRef = useFocusHeading<HTMLHeadingElement>('split');
  return (
    <AppShell stage>
      <div className="page" style={{ paddingTop: 12, paddingBottom: 12 }}>
        <div className="spread" style={{ marginBottom: 10 }}>
          <h1 ref={headRef} tabIndex={-1} style={{ fontSize: '1.25rem' }}>
            {t('split.title')}
          </h1>
          <Link to="/demo" className="btn btn-quiet btn-sm">
            {t('common.backToConsole')}
          </Link>
        </div>
        <div className="split">
          <div className="phone-frame">
            <iframe title={t('split.customer')} src={`/bakipay/checkout/${ref}`} />
          </div>
          <iframe title={t('split.merchant')} src={`/bakipay/merchant?run=${run}`} />
        </div>
      </div>
    </AppShell>
  );
}

interface ReceiptDoc {
  id: string;
  module: string;
  amountPaise: number;
  merchant?: string;
  customer?: string;
  rider?: string;
  destination?: string;
  items?: { label: string; kind: string; amountPaise: number }[];
  feePaise?: number;
  totalTomorrowAfterPaise?: number;
  confirmedAt?: string;
}
export function ReceiptPage() {
  const { runId = '', receiptId = '' } = useParams();
  const { t } = useI18n();
  const res = useResource(() => get<{ receipt: ReceiptDoc }>(`/runs/${runId}/receipts/${receiptId}`), [runId, receiptId]);
  const headRef = useFocusHeading<HTMLHeadingElement>(receiptId);
  const r = res.data?.receipt;
  return (
    <AppShell stage>
      <div className="page page-narrow stack">
        {res.loading && !r && <Loading />}
        {res.error && <ErrorState error={res.error} onRetry={res.reload} />}
        {r && (
          <Receipt
            headingRef={headRef}
            title={r.module === 'bakipay' ? t('baki.paymentRecorded') : t('ak.released')}
            receiptId={r.id}
            amountPaise={r.amountPaise}
            to={r.module === 'bakipay' ? (r.merchant ?? '') : (r.destination ?? '')}
            from={r.module === 'bakipay' ? t('baki.demoPayer', { name: r.customer ?? '' }) : undefined}
            confirmedAt={r.confirmedAt}
            lines={
              r.module === 'bakipay'
                ? (r.items ?? []).map((i) => ({ label: i.kind === 'CURRENT' ? t('baki.todaysBill') : i.label, paise: i.amountPaise }))
                : [
                    { label: t('ak.fee'), paise: r.feePaise ?? 0 },
                    { label: t('ak.totalTomorrow'), paise: r.totalTomorrowAfterPaise ?? 0 },
                  ]
            }
          />
        )}
        <Link to="/demo/results" className="btn btn-quiet" style={{ alignSelf: 'flex-start' }}>
          {t('results.back')}
        </Link>
      </div>
    </AppShell>
  );
}
