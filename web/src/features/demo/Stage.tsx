import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { safeStorage, useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { Badge, BrandMark, Icon, InlineError, LangSwitch, Loading, Money, TestModeBadge, fmtDuration, inr } from '../../components/ui';
import type { Key } from '../../locales/en';
import { ProductCards, useTryIt } from './Landing';
import { ScanToPayCard } from '../../components/LiveQr';
import { Soundbox } from '../../components/Soundbox';

type Tab = 'bakipay' | 'aajkikamai' | 'jod' | 'result';
type SceneKey = 'bakipay' | 'ak-normal' | 'ak-reversed' | 'jod-normal' | 'jod-mismatch';
interface Stage {
  role: 'viewer' | 'presenter';
  scenes: { scene: SceneKey; run: { id: string; status: string; createdAt: string } | null; checkouts?: { ref: string; customerId: string }[] }[];
}
interface BeatResult {
  beat: string;
  endpoint: string;
  targetSeconds: number | null;
  prototype: { count: number; medianMs: number | null; labels: string[] };
  manual: { count: number; medianMs: number | null; labels: string[] };
  improvementPct: number | null;
  runs: { id: string; kind: string; label: string; status: string; startedAt: string; elapsedMs: number | null }[];
}
interface Results {
  beats: BeatResult[];
  outcomes: { scene: string; runId: string; id: string; module: string; amountPaise: number; estimate?: boolean }[];
}

const TABS: Tab[] = ['bakipay', 'aajkikamai', 'jod', 'result'];
const BEAT: Record<Exclude<Tab, 'result'>, [string, string]> = {
  bakipay: ['bakipay-normal', 'bakipay-exception'],
  aajkikamai: ['ak-normal', 'ak-reversed'],
  jod: ['jod-normal', 'jod-mismatch'],
};

export function StagePage() {
  const { t } = useI18n();
  const store = safeStorage();
  const [sp, setSp] = useSearchParams();
  // presenter controls (timer, live balances, result, console link) only for the team: ?presenter=1 turns them on for this browser
  const pq = sp.get('presenter');
  if (pq === '1') store.set('pw-presenter', '1');
  if (pq === '0') store.set('pw-presenter', '0');
  const presenter = pq === '1' || (pq !== '0' && store.get('pw-presenter') === '1');
  const rawTab = (TABS.includes(sp.get('tab') as Tab) ? sp.get('tab') : 'bakipay') as Tab;
  const tab: Tab = rawTab === 'result' && !presenter ? 'bakipay' : rawTab;
  const variant = sp.get('case') === 'exception' ? 1 : 0;
  const stage = useResource(() => get<Stage>('/demo/stage'), []);
  const isPresenterSession = stage.data?.role === 'presenter';
  const results = useResource(isPresenterSession ? () => get<Results>('/demo/results') : null, [isPresenterSession]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [timer, setTimer] = useState<{ id: string; beat: string; startedAt: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const label = store.get('pw-label') === 'Live' ? 'Live' : 'Rehearsal';
  const headRef = useFocusHeading<HTMLHeadingElement>(`${tab}-${variant}`);

  const s = stage.data;
  const run = (k: SceneKey) => s?.scenes.find((x) => x.scene === k)?.run?.id ?? '';
  const ref = (c: string) => s?.scenes.find((x) => x.scene === 'bakipay')?.checkouts?.find((x) => x.customerId === c)?.ref ?? '';
  const hasStage = !!s?.scenes.some((x) => x.run);
  const akRun = run(variant ? 'ak-reversed' : 'ak-normal');
  const bakiRun = run('bakipay');

  // live wallet bar
  const wallet = useResource(akRun ? () => get<{ rider?: { balancePaise?: number } }>(`/runs/${akRun}/aajkikamai`) : null, [akRun]);
  const shop = useResource(
    bakiRun ? () => get<{ summary: { collectedTodayPaise: number }; receipts?: { receiptId: string | null; amountPaise: number }[] }>(`/runs/${bakiRun}/bakipay/merchant`) : null,
    [bakiRun],
  );
  const lastReceipt = shop.data?.receipts?.[0];
  const reloadAll = useCallback(() => {
    void wallet.reload();
    void shop.reload();
    void results.reload();
  }, [wallet, shop, results]);
  useRunStream(akRun, reloadAll);
  useRunStream(bakiRun, reloadAll);
  useRunStream(run(variant ? 'jod-mismatch' : 'jod-normal'), () => void results.reload());

  const setTab = (next: Tab, nextVariant = variant) => setSp({ tab: next, ...(nextVariant ? { case: 'exception' } : {}) });
  const tryIt = useTryIt();
  const tabs = TABS.filter((x) => x !== 'result' || presenter);
  // phones: one view at a time (customer or shop, app or "about this scene"); a new tab starts on the first view
  const [view, setView] = useState<'a' | 'b'>('a');
  // on a phone-width stage the scan card is hidden and the shop counter view speaks instead (never both)
  const narrow = useNarrow();
  useEffect(() => setView('a'), [tab]);

  // real-time timer: starts on Start, stops when the server stamps the scene endpoint
  const beat = tab === 'result' ? null : BEAT[tab][variant];
  const running = timer && results.data?.beats.find((b) => b.beat === timer.beat)?.runs.find((r) => r.id === timer.id);
  const timerDone = running && running.status !== 'RUNNING' ? running : null;
  useEffect(() => {
    if (!timer || timerDone) return;
    const i = setInterval(() => setNow(Date.now()), 200);
    const p = setInterval(() => void results.reload(), 1000);
    return () => {
      clearInterval(i);
      clearInterval(p);
    };
  }, [timer, timerDone, results]);
  const beatInfo = results.data?.beats.find((b) => b.beat === (timer?.beat ?? beat));

  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      await post('/demo/presenter');
      await post('/demo/stage');
      await stage.reload();
      reloadAll();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const startTimer = async () => {
    if (!beat) return;
    setErr(null);
    try {
      const out = await post<{ timing: { id: string; started_at: string } }>('/demo/timings', { beat, kind: 'prototype', label });
      setTimer({ id: out.timing.id, beat, startedAt: out.timing.started_at });
      setNow(Date.now());
    } catch (e) {
      setErr(e as ApiError);
    }
  };
  const resetScene = async () => {
    const k: SceneKey = tab === 'bakipay' ? 'bakipay' : tab === 'aajkikamai' ? (variant ? 'ak-reversed' : 'ak-normal') : variant ? 'jod-mismatch' : 'jod-normal';
    const id = run(k);
    if (!id) return;
    setErr(null);
    try {
      await post(`/demo/runs/${id}/reset`);
      setTimer(null);
      await stage.reload();
      reloadAll();
    } catch (e) {
      setErr(e as ApiError);
    }
  };

  const done = (m: Exclude<Tab, 'result'>) =>
    !!results.data?.outcomes.some((o) => o.module === (m === 'bakipay' ? 'bakipay' : m === 'aajkikamai' ? 'aajkikamai' : 'jod') && o.scene === (m === 'bakipay' ? 'bakipay' : m === 'aajkikamai' ? 'ak-normal' : 'jod-normal'));

  const elapsed = timer ? (timerDone ? (timerDone.elapsedMs ?? 0) : now - Date.parse(timer.startedAt)) : 0;
  const clock = `${Math.floor(elapsed / 60000)}:${String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0')}`;
  const target = beatInfo?.targetSeconds;

  const riderBalance = wallet.data?.rider?.balancePaise;
  return (
    <div className="stage-root" data-presenter={presenter ? 'true' : 'false'}>
      <a href="#stage-main" className="skip-link">
        {t('common.skip')}
      </a>
      <header className="topbar stage-top">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <BrandMark />
            <span className="brand-name">Paisa Wapas</span>
          </Link>
          <TestModeBadge />
          {hasStage && s?.role === 'presenter' && (
            <nav className="product-tabs" aria-label={t('stage.tabsAria')}>
              <ul role="list">
                {tabs.map((x) => (
                  <li key={x}>
                    <button type="button" className="stage-tab" aria-current={tab === x ? 'page' : undefined} onClick={() => setTab(x, 0)}>
                      {x !== 'result' && done(x) && (
                        <span className="tab-tick" aria-label={t('stage.completed')}>
                          <Icon name="check" size={12} />
                        </span>
                      )}
                      {t(`stage.tab.${x}` as Key)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <span className="topbar-spacer" />
          {presenter && hasStage && tab !== 'result' && (
            <div className="stage-timer" aria-live="off">
              {timer && timer.beat === beat ? (
                <>
                  <span className={`clock ${timerDone ? 'clock-done' : ''}`} aria-label={t('stage.timerAria', { time: clock })}>
                    {clock}
                  </span>
                  <span className="stage-timer-meta">
                    {timerDone ? (timerDone.status === 'COMPLETE' ? t('stage.timerStopped') : t('stage.timerIncomplete')) : t('stage.timerRunning')}
                    {target ? ` · ${t('stage.target', { s: mmss(target) })}` : ''}
                  </span>
                  {timerDone && (
                    <button type="button" className="btn btn-sm stage-timer-btn" onClick={startTimer}>
                      {t('console.restartTimer')}
                    </button>
                  )}
                </>
              ) : (
                <button type="button" className="btn btn-sm stage-timer-btn" onClick={startTimer}>
                  <Icon name="clock" size={16} /> {t('console.startTimer')}
                  {target ? <span className="stage-timer-target"> · {t('stage.target', { s: mmss(target) })}</span> : null}
                </button>
              )}
            </div>
          )}
          {presenter && (
            <Link to="/demo" className="topbar-link">
              {t('stage.console')}
            </Link>
          )}
          <LangSwitch />
        </div>
      </header>

      {presenter && hasStage && (
        <div className="walletbar" role="region" aria-label={t('stage.walletAria')}>
          <div className="walletbar-inner">
            {riderBalance !== undefined && (
              <span className="wallet-item">
                <span className="wallet-label">{t('stage.imranWallet')}</span>
                <Money paise={riderBalance} strong />
              </span>
            )}
            <span className="wallet-item">
              <span className="wallet-label">{t('stage.sharmaShop')}</span>
              {shop.data ? <Money paise={shop.data.summary.collectedTodayPaise} strong /> : '—'}
            </span>
            <span className="topbar-spacer" />
            <span className="presenter-chip">
              <Icon name="sliders" size={14} />
              {t('stage.presenterMode')} · {label === 'Live' ? t('console.labelLive') : t('console.labelRehearsal')}
            </span>
          </div>
        </div>
      )}

      <main id="stage-main" className="stage-main" tabIndex={-1}>
        {!s ? (
          <div className="page">
            <Loading />
          </div>
        ) : !hasStage || s.role !== 'presenter' ? (
          <div className="stage-start">
            <div className="stage-start-head">
              <p className="eyebrow">{t('landing.eyebrow')}</p>
              <h1 ref={headRef} tabIndex={-1}>
                {t('stage.startTitle')}
              </h1>
              <p className="muted">{t('stage.startSub')}</p>
              <button type="button" className="btn btn-primary btn-lg" onClick={start} disabled={busy}>
                {busy && <span className="spinner" aria-hidden="true" />}
                {t('stage.startDemo')}
                <Icon name="arrowRight" size={20} />
              </button>
              <InlineError error={err ?? tryIt.err} />
            </div>
            <ProductCards go={tryIt.go} busy={tryIt.busy} headingLevel={2} />
          </div>
        ) : (
          <>
            <h1 ref={headRef} tabIndex={-1} className="sr-only">
              {tab === 'result' ? t('stage.result.title') : `${t(`stage.tab.${tab}` as Key)} · ${storyLabel(t, tab, variant)}`}
            </h1>
            {tab !== 'result' && (
              <div className="stage-sub">
                <div className="story-switch" role="group" aria-label={t('stage.caseAria')}>
                  {[0, 1].map((v) => (
                    <button key={v} type="button" aria-pressed={variant === v} onClick={() => setTab(tab, v)}>
                      {storyLabel(t, tab, v)}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-quiet btn-sm start-over" onClick={resetScene}>
                  <Icon name="refresh" size={16} />
                  {t('stage.startOver')}
                </button>
              </div>
            )}
            <InlineError error={err} />

            {tab === 'bakipay' && (
              <>
                <ViewSwitch value={view} onChange={setView} labels={[t('stage.view.customer'), t('stage.view.shop')]} />
                <div className="scene-grid scene-bakipay" data-view={view}>
                  <ScanToPayCard checkoutRef={ref(variant ? 'sunita' : 'ramesh')} name={variant ? 'Sunita' : 'Ramesh'}>
                    <Soundbox compact quiet={narrow} ready={!!shop.data} amountPaise={lastReceipt?.amountPaise ?? null} eventId={lastReceipt?.receiptId ?? null} />
                  </ScanToPayCard>
                  <ViewPanel slot="a" icon="qr" label={t('stage.label.customer')} title={t('split.customer')} src={`/bakipay/checkout/${ref(variant ? 'sunita' : 'ramesh')}`} k={`${bakiRun}-${variant}`} />
                  <ViewPanel slot="b" icon="store" label={t('stage.label.merchant')} title={t('split.merchant')} src={`/bakipay/merchant?run=${bakiRun}`} k={bakiRun} />
                </div>
              </>
            )}
            {tab === 'aajkikamai' && (
              <>
                <ViewSwitch value={view} onChange={setView} labels={[t('stage.view.rider'), t('stage.view.about')]} />
                <div className="scene-grid scene-app" data-view={view}>
                  <ViewPanel slot="a" icon="bike" label={t('stage.label.rider')} title={t('stage.riderPhone')} src={`/aajkikamai?run=${akRun}`} k={akRun} />
                  <SceneCard tab="aajkikamai" variant={variant} />
                </div>
              </>
            )}
            {tab === 'jod' && (
              <>
                <ViewSwitch value={view} onChange={setView} labels={[t('stage.view.jod'), t('stage.view.about')]} />
                <div className="scene-grid scene-app scene-jod" data-view={view}>
                  <ViewPanel
                    slot="a"
                    icon="doc"
                    label={t('stage.label.jod')}
                    title={t('stage.jodFrame')}
                    src={`/jod?run=${run(variant ? 'jod-mismatch' : 'jod-normal')}`}
                    k={run(variant ? 'jod-mismatch' : 'jod-normal')}
                  />
                  <SceneCard tab="jod" variant={variant} />
                </div>
              </>
            )}
            {tab === 'result' && <ResultCard r={results.data} />}
          </>
        )}
      </main>
    </div>
  );
}

/** Public story names for BakiPay and JOD; AajKiKamai keeps its own scene labels. */
function storyLabel(t: (k: Key, p?: Record<string, unknown>) => string, tab: Exclude<Tab, 'result'>, v: number) {
  return tab === 'aajkikamai' ? t(`stage.case.aajkikamai.${v}` as Key) : t(`stage.story.${tab}.${v}` as Key);
}

function useNarrow() {
  const q = '(max-width: 640px)';
  const [n, setN] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setN(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return n;
}

/** On phones and small tablets the scene shows one view at a time; this switches between them. */
function ViewSwitch({ value, onChange, labels }: { value: 'a' | 'b'; onChange: (v: 'a' | 'b') => void; labels: [string, string] }) {
  const { t } = useI18n();
  return (
    <div className="view-switch" role="group" aria-label={t('stage.viewAria')}>
      {(['a', 'b'] as const).map((v, i) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {labels[i]}
        </button>
      ))}
    </div>
  );
}

/** A real page in a plain panel: no device chrome, full height, responsive inside. */
function ViewPanel({ slot, icon, label, title, src, k }: { slot: 'a' | 'b'; icon: 'qr' | 'store' | 'bike' | 'doc'; label: string; title: string; src: string; k: string }) {
  return (
    <section className={`view-panel view-panel-${slot}`} aria-label={label}>
      <div className="view-panel-bar">
        <Icon name={icon} size={14} />
        <span>{label}</span>
        <a className="view-panel-open" href={src} target="_blank" rel="noreferrer">
          <Icon name="external" size={14} />
          <span className="sr-only">{label}</span>
        </a>
      </div>
      <iframe title={title} src={src} key={k} />
    </section>
  );
}

function SceneCard({ tab, variant }: { tab: 'aajkikamai' | 'jod'; variant: number }) {
  const { t } = useI18n();
  const base = `stage.card.${tab}.${variant}`;
  return (
    <aside className="scene-side view-panel-b stack-sm" aria-label={t('stage.cardAria')}>
      <span className="eyebrow">{t(`${base}.when` as Key)}</span>
      <h2>{t(`${base}.title` as Key)}</h2>
      <dl className="scene-dl">
        {(['input', 'data', 'action', 'result'] as const).map((x) => (
          <div key={x}>
            <dt>{t(`stage.card.${x}` as Key)}</dt>
            <dd>{t(`${base}.${x}` as Key)}</dd>
          </div>
        ))}
      </dl>
      <p className="small muted">{t(`${base}.manual` as Key)}</p>
    </aside>
  );
}

function ResultCard({ r }: { r: Results | null }) {
  const { t } = useI18n();
  if (!r) return <Loading />;
  const rows = [
    { beat: 'bakipay-normal', module: 'bakipay', scene: 'bakipay', name: 'BakiPay' },
    { beat: 'ak-normal', module: 'aajkikamai', scene: 'ak-normal', name: 'AajKiKamai' },
    { beat: 'jod-normal', module: 'jod', scene: 'jod-normal', name: 'JOD' },
  ].map((x) => ({ ...x, b: r.beats.find((b) => b.beat === x.beat)!, out: r.outcomes.filter((o) => o.module === x.module && o.scene === x.scene) }));
  const measured = rows.every((x) => x.b.prototype.medianMs !== null);
  const anyManual = rows.some((x) => x.b.manual.count > 0);
  const labels = [...new Set(rows.flatMap((x) => [...x.b.prototype.labels, ...x.b.manual.labels]))];
  return (
    <section className="result-card panel" aria-labelledby="rc-title">
      <h2 id="rc-title" className="result-title">
        {t('stage.result.title')}
      </h2>
      <div className="result-rows" role="table" aria-label={t('stage.result.title')}>
        <div className="result-row result-head" role="row">
          <span role="columnheader">{t('stage.result.module')}</span>
          <span role="columnheader">{t('stage.result.manual')}</span>
          <span role="columnheader">{t('stage.result.prototype')}</span>
        </div>
        {rows.map((x) => (
          <div className="result-row" role="row" key={x.beat}>
            <span role="rowheader" className="result-module">
              {x.name}
            </span>
            <span role="cell" className="result-manual">
              {x.b.manual.count ? (
                <>
                  <strong className="num">{fmtDuration(x.b.manual.medianMs)}</strong> <span className="hint">n={x.b.manual.count}</span>
                </>
              ) : (
                <>
                  <Badge tone="neutral">{t('results.baselinePending')}</Badge>
                  <span className="hint" style={{ display: 'block' }}>
                    {t(`stage.result.plan.${x.module}` as Key)}
                  </span>
                </>
              )}
            </span>
            <span role="cell" className="result-proto">
              {x.b.prototype.count ? (
                <>
                  <strong className="num">{fmtDuration(x.b.prototype.medianMs)}</strong> <span className="hint">n={x.b.prototype.count}</span>
                </>
              ) : (
                <Badge tone="neutral">{t('results.notMeasured')}</Badge>
              )}
              {x.out[0] && (
                <span className="result-money">
                  <Icon name="checkCircle" size={16} />
                  {t(`stage.result.out.${x.module}` as Key, { amount: inr(x.out[0].amountPaise) })}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="result-band">
        {measured ? (
          <p className="result-big">{rows.map((x) => fmtDuration(x.b.prototype.medianMs)).join(' + ')}.</p>
        ) : (
          <>
            <p className="result-big">{t('stage.result.targetLine')}</p>
            <p className="result-band-label">{t('stage.result.targetLabel')}</p>
          </>
        )}
        <p className="result-small">
          {measured && anyManual
            ? t('stage.result.honestBoth', { labels: labels.join(' / ') })
            : measured
              ? t('stage.result.honestProtoOnly', { labels: labels.join(' / ') })
              : t('stage.result.honestNone')}
        </p>
      </div>
      <p className="small muted">{t('stage.result.footer')}</p>
    </section>
  );
}

function mmss(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
