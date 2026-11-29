import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { safeStorage, useFocusHeading, useResource } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Badge, ErrorState, Icon, InlineError, Loading, Notice, PageHeading, fmtDuration } from '../../components/ui';
import type { Key } from '../../locales/en';
import { LiveQr } from '../../components/LiveQr';

/** AajKiKamai presenter events (synthetic platform/bank records); each has a fixed id, so a repeat is a duplicate. */
const AK_EVENTS = ['cg-credit-confirmed', 'cg-bank-record', 'loan-credit-bank-b', 'xyz-dest-missing', 'xyz-bank-change-pending', 'xyz-registered-bank-c', 'xyz-dest-confirmed', 'xyz-sent'] as const;

interface StageScene {
  scene: 'bakipay' | 'ak-normal' | 'ak-reversed' | 'jod-normal' | 'jod-mismatch';
  run: { id: string; status: string; createdAt: string } | null;
  checkouts?: { ref: string; customerId: string }[];
  nextProviderOutcome?: string;
}
interface Stage {
  role: 'viewer' | 'presenter';
  scenes: StageScene[];
}
interface Health {
  ok: boolean;
  db: string;
  moneyRails: string;
  ai: { label: string; path?: string };
  fixtures: { ok: boolean; checked: number; problems: string[] };
  externalCalls: string;
  storage?: string;
}
interface Timing {
  id: string;
  scene: string;
  kind: 'prototype' | 'manual';
  label: string;
  status: string;
  startedAt: string;
}

export function sceneLinks(s: Stage) {
  const run = (k: StageScene['scene']) => s.scenes.find((x) => x.scene === k);
  const baki = run('bakipay');
  const ref = (c: string) => baki?.checkouts?.find((x) => x.customerId === c)?.ref ?? '';
  const id = (k: StageScene['scene']) => run(k)?.run?.id ?? '';
  return {
    ramesh: `/bakipay/checkout/${ref('ramesh')}`,
    sunita: `/bakipay/checkout/${ref('sunita')}`,
    anil: `/bakipay/checkout/${ref('anil')}`,
    kavita: `/bakipay/checkout/${ref('kavita')}`,
    merchant: `/bakipay/merchant?run=${id('bakipay')}`,
    cashier: `/bakipay/cashier?run=${id('bakipay')}`,
    splitRamesh: `/demo/split?run=${id('bakipay')}&ref=${ref('ramesh')}`,
    splitSunita: `/demo/split?run=${id('bakipay')}&ref=${ref('sunita')}`,
    akNormal: `/aajkikamai?run=${id('ak-normal')}`,
    akReversed: `/aajkikamai?run=${id('ak-reversed')}`,
    jodNormal: `/jod?run=${id('jod-normal')}`,
    jodMismatch: `/jod?run=${id('jod-mismatch')}`,
    rameshRef: ref('ramesh'),
  };
}

const OUTCOMES = ['SUCCESS', 'PENDING_THEN_SUCCESS', 'DECLINE', 'TIMEOUT_THEN_SUCCESS'];

export function ConsolePage() {
  const { t } = useI18n();
  const nav = useNavigate();
  const store = safeStorage();
  const headRef = useFocusHeading<HTMLHeadingElement>('console');
  const stage = useResource(() => get<Stage>('/demo/stage'), []);
  const health = useResource(() => get<Health>('/health'), []);
  const [timings, setTimings] = useState<Record<string, Timing>>({});
  const [label, setLabel] = useState<'Rehearsal' | 'Live'>(() => (store.get('pw-label') === 'Live' ? 'Live' : 'Rehearsal'));
  const [operator, setOperator] = useState(() => store.get('pw-operator') ?? '');
  const [present, setPresent] = useState(() => store.get('pw-present') === '1');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    document.documentElement.dataset.present = present ? 'true' : 'false';
    store.set('pw-present', present ? '1' : '0');
  }, [present, store]);
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const s = stage.data;
  const isPresenter = s?.role === 'presenter';
  const hasStage = !!s?.scenes.some((x) => x.run);
  const L = s ? sceneLinks(s) : null;


  // keyboard shortcuts 1–6 for scenes (presenter console only)
  useEffect(() => {
    if (!L) return;
    const map: Record<string, string> = { '1': L.splitRamesh, '2': L.splitSunita, '3': L.akNormal, '4': L.akReversed, '5': L.jodNormal, '6': L.jodMismatch };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.altKey || e.ctrlKey || e.metaKey) return;
      if (map[e.key]) nav(map[e.key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [L, nav]);

  const run = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await stage.reload();
      if (done) setMsg(done);
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  };
  const becomePresenter = () => run('presenter', () => post('/demo/presenter'));
  const startStage = () => run('stage', () => post('/demo/stage'), t('console.stageReady'));
  const resetScene = (runId: string) => run(`reset-${runId}`, () => post(`/demo/runs/${runId}/reset`), t('console.sceneReset'));
  const startTimer = (beat: string, kind: 'prototype' | 'manual') =>
    run(`t-${beat}-${kind}`, async () => {
      const out = await post<{ timing: Timing & { started_at: string } }>('/demo/timings', { beat, kind, label, operator: operator || undefined });
      setTimings((x) => ({ ...x, [`${beat}:${kind}`]: { ...out.timing, startedAt: out.timing.started_at } }));
    });
  const stopManual = (beat: string, outcome: 'complete' | 'incomplete') =>
    run(`stop-${beat}`, async () => {
      const tm = timings[`${beat}:manual`];
      if (!tm) return;
      await post(`/demo/timings/${tm.id}/stop`, { outcome });
      setTimings((x) => {
        const n = { ...x };
        delete n[`${beat}:manual`];
        return n;
      });
    }, t('console.manualSaved'));
  const inject = (runId: string, action: string, done: string) => run(`inj-${action}`, () => post(`/demo/runs/${runId}/inject`, { action }), done);
  const provider = (runId: string, nextOutcome: string) => run(`prov-${runId}`, () => post(`/demo/runs/${runId}/provider`, { nextOutcome }), t('console.providerSet'));

  const bakiRun = s?.scenes.find((x) => x.scene === 'bakipay');
  const elapsed = bakiRun?.run ? Math.max(0, now - Date.parse(bakiRun.run.createdAt)) : 0;
  const clock = `${String(Math.floor(elapsed / 60000)).padStart(2, '0')}:${String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0')}`;

  const timerBtn = (beat: string) => {
    const running = timings[`${beat}:prototype`];
    return (
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => startTimer(beat, 'prototype')}>
        <Icon name="clock" size={16} /> {running ? t('console.restartTimer') : t('console.startTimer')}
      </button>
    );
  };
  const manualBtns = (beat: string) => {
    const running = timings[`${beat}:manual`];
    return running ? (
      <span className="row" style={{ gap: 6 }}>
        <span className="clock" aria-live="off">
          {fmtDuration(now - Date.parse(running.startedAt))}
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => stopManual(beat, 'complete')}>
          {t('console.manualDone')}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => stopManual(beat, 'incomplete')}>
          {t('console.manualAbandon')}
        </button>
      </span>
    ) : (
      <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => startTimer(beat, 'manual')}>
        {t('console.manualStart')}
      </button>
    );
  };

  return (
    <AppShell stage right={hasStage ? <span className="clock" aria-label={t('console.clockAria', { time: clock })}>{clock}</span> : undefined}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={t('console.eyebrow')} sub={t('console.sub')}>
          {t('console.title')}
        </PageHeading>

        {stage.loading && !s && <Loading />}
        {stage.error && <ErrorState error={stage.error} onRetry={stage.reload} homeLink={false} />}

        {s && !isPresenter && (
          <section className="panel stack">
            <h2>{t('console.presenterTitle')}</h2>
            <p className="muted">{t('console.presenterBody')}</p>
            <div className="row">
              <button type="button" className="btn btn-primary" onClick={becomePresenter} disabled={busy !== null}>
                {t('console.becomePresenter')}
              </button>
              <Link to="/demo/roadmap" className="btn btn-quiet">
                {t('console.roadmapLink')}
              </Link>
            </div>
          </section>
        )}

        {isPresenter && (
          <>
            <section className="panel stack-sm" aria-labelledby="ready-h">
              <div className="panel-title">
                <h2 id="ready-h">{t('console.readiness')}</h2>
                {health.data && <Badge tone={health.data.ok ? 'ok' : 'bad'}>{health.data.ok ? t('console.ready') : t('console.notReady')}</Badge>}
              </div>
              {health.data ? (
                <ul className="row small" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 8 }}>
                  <li>
                    <Badge tone={health.data.db === 'ok' ? 'ok' : 'bad'}>{health.data.storage?.startsWith('Neon') ? t('console.hDbNeon') : t('console.hDb')}</Badge>
                  </li>
                  <li>
                    <Badge tone={health.data.fixtures.ok ? 'ok' : 'bad'}>{t('console.hFixtures', { n: health.data.fixtures.checked })}</Badge>
                  </li>
                  <li>
                    <Badge tone="info">{t('console.hRails')}</Badge>
                  </li>
                  <li>
                    <Badge tone="info">{health.data.ai.label}</Badge>
                  </li>
                  <li>
                    <Badge tone={health.data.externalCalls === 'none' ? 'ok' : 'info'}>
                      {health.data.externalCalls === 'none'
                        ? t('console.hNetwork')
                        : health.data.storage?.startsWith('Neon')
                          ? health.data.ai.path === 'live'
                            ? t('console.hNetworkDbAi')
                            : t('console.hNetworkDb')
                          : t('console.hNetworkAi')}
                    </Badge>
                  </li>
                </ul>
              ) : health.error ? (
                <InlineError error={health.error} />
              ) : (
                <Loading />
              )}
              {health.data && !health.data.fixtures.ok && <p className="field-error">{health.data.fixtures.problems.join('; ')}</p>}
            </section>

            <section className="panel stack" aria-labelledby="stage-h">
              <div className="panel-title">
                <h2 id="stage-h">{t('console.stageTitle')}</h2>
                <div className="row">
                  <button type="button" className="btn btn-primary" onClick={startStage} disabled={busy !== null}>
                    {busy === 'stage' && <span className="spinner" aria-hidden="true" />}
                    {hasStage ? t('console.resetAll') : t('console.startStage')}
                  </button>
                </div>
              </div>
              <div className="row small">
                <fieldset className="row" style={{ gap: 8 }}>
                  <legend className="sr-only">{t('console.labelLegend')}</legend>
                  <span className="label">{t('console.labelLegend')}:</span>
                  {(['Rehearsal', 'Live'] as const).map((x) => (
                    <label key={x} className="check" style={{ gridTemplateColumns: '24px auto' }}>
                      <input
                        type="radio"
                        name="label"
                        checked={label === x}
                        onChange={() => {
                          setLabel(x);
                          store.set('pw-label', x);
                        }}
                      />
                      <span>{x === 'Live' ? t('console.labelLive') : t('console.labelRehearsal')}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <label htmlFor="operator" className="small">
                    {t('console.operator')}
                  </label>
                  <input
                    id="operator"
                    className="input"
                    style={{ minHeight: 40, width: 160 }}
                    value={operator}
                    onChange={(e) => {
                      setOperator(e.target.value);
                      store.set('pw-operator', e.target.value);
                    }}
                  />
                </div>
                <label className="check" style={{ gridTemplateColumns: '24px auto' }}>
                  <input type="checkbox" checked={present} onChange={(e) => setPresent(e.target.checked)} />
                  <span>{t('console.presentMode')}</span>
                </label>
              </div>
              <Link to="/stage?presenter=1" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }}>
                <Icon name="sliders" size={16} /> {t('console.openStage')}
              </Link>
              <div aria-live="polite">{msg && <Notice tone="ok" title={msg} />}</div>
              <InlineError error={err} />
            </section>

            {hasStage && L && s && (
              <div className="grid-3">
                {/* Morning: BakiPay */}
                <section className="panel scene-card" aria-labelledby="sc-baki">
                  <div>
                    <span className="eyebrow">{t('console.morning')}</span>
                    <h2 id="sc-baki">BakiPay · Sharma General Store</h2>
                  </div>
                  <div className="scene-beat">
                    <div className="scene-beat-head">
                      <h3>{t('console.bkNormal')}</h3>
                      <span className="kbd">1</span>
                    </div>
                    <p className="small muted">{t('console.bkNormalLine')}</p>
                    <div className="qr-box">
                      <LiveQr checkoutRef={L.rameshRef} />
                      <div className="stack-sm">
                        <Link className="btn btn-primary btn-sm" to={L.ramesh}>
                          <Icon name="qr" size={16} /> {t('console.simulateScan')}
                        </Link>
                        <Link className="btn btn-secondary btn-sm" to={L.splitRamesh}>
                          {t('console.splitView')}
                        </Link>
                      </div>
                    </div>
                    <div className="row">
                      {timerBtn('bakipay-normal')}
                      {manualBtns('bakipay-normal')}
                    </div>
                  </div>
                  <div className="scene-beat">
                    <div className="scene-beat-head">
                      <h3>{t('console.bkException')}</h3>
                      <span className="kbd">2</span>
                    </div>
                    <p className="small muted">{t('console.bkExceptionLine')}</p>
                    <div className="row">
                      <Link className="btn btn-secondary btn-sm" to={L.sunita}>
                        {t('console.openCustomer')}
                      </Link>
                      <Link className="btn btn-secondary btn-sm" to={L.splitSunita}>
                        {t('console.splitView')}
                      </Link>
                      <Link className="btn btn-quiet btn-sm" to={L.merchant}>
                        {t('console.openMerchant')}
                      </Link>
                    </div>
                    <div className="row">
                      {timerBtn('bakipay-exception')}
                      {manualBtns('bakipay-exception')}
                    </div>
                  </div>
                  <details>
                    <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                      {t('console.testControls')}
                    </summary>
                    <div className="stack-sm" style={{ marginTop: 10 }}>
                      <div className="row small">
                        <Link to={L.anil}>{t('console.anil')}</Link>
                        <Link to={L.kavita}>{t('console.kavita')}</Link>
                      </div>
                      <button type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy !== null} onClick={() => inject(bakiRun!.run!.id, 'ramesh-balance-change', t('console.staleDone'))}>
                        {t('console.staleCta')}
                      </button>
                      {/* bk-cash-confirm: cashier counter + reminder clock */}
                      <div className="row small" style={{ alignItems: 'center' }}>
                        <Link to={L.cashier}>{t('console.cashier')}</Link>
                        <span className="muted">{t('console.cashClock')}:</span>
                        {(['31m', '2h', '1d'] as const).map((k) => (
                          <button key={k} type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => inject(bakiRun!.run!.id, `cash-clock-${k}`, t('console.clockDone'))}>
                            {t(`console.clock${k}` as 'console.clock1d')}
                          </button>
                        ))}
                      </div>
                      <ProviderSelect value={bakiRun?.nextProviderOutcome ?? 'SUCCESS'} onChange={(v) => provider(bakiRun!.run!.id, v)} id="prov-baki" />
                    </div>
                  </details>
                  <button type="button" className="btn btn-danger btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy !== null} onClick={() => resetScene(bakiRun!.run!.id)}>
                    {t('console.resetScene')}
                  </button>
                </section>

                {/* Evening: AajKiKamai */}
                <section className="panel scene-card" aria-labelledby="sc-ak">
                  <div>
                    <span className="eyebrow">{t('console.evening')}</span>
                    <h2 id="sc-ak">AajKiKamai · Imran</h2>
                  </div>
                  {(['ak-normal', 'ak-reversed'] as const).map((k, i) => {
                    const sc = s.scenes.find((x) => x.scene === k)!;
                    return (
                      <div className="scene-beat" key={k}>
                        <div className="scene-beat-head">
                          <h3>{t(k === 'ak-normal' ? 'console.akNormal' : 'console.akReversed')}</h3>
                          <span className="kbd">{3 + i}</span>
                        </div>
                        <p className="small muted">{t(k === 'ak-normal' ? 'console.akNormalLine' : 'console.akReversedLine')}</p>
                        <div className="row">
                          <Link className="btn btn-primary btn-sm" to={k === 'ak-normal' ? L.akNormal : L.akReversed}>
                            {t('console.openRider')}
                          </Link>
                          {timerBtn(k)}
                          {manualBtns(k)}
                        </div>
                        <details>
                          <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                            {t('console.testControls')}
                          </summary>
                          <div className="stack-sm" style={{ marginTop: 10 }}>
                            <span className="small muted">{t('console.reverseCta')}</span>
                            {AK_EVENTS.map((a) => (
                              <button key={a} type="button" className="btn btn-quiet btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy !== null} onClick={() => inject(sc.run!.id, a, t('console.reverseDone'))}>
                                {t(`console.akInj.${a}` as Key)}
                              </button>
                            ))}
                            <ProviderSelect value={sc.nextProviderOutcome ?? 'SUCCESS'} onChange={(v) => provider(sc.run!.id, v)} id={`prov-${k}`} />
                          </div>
                        </details>
                        <button type="button" className="btn btn-danger btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy !== null} onClick={() => resetScene(sc.run!.id)}>
                          {t('console.resetScene')}
                        </button>
                      </div>
                    );
                  })}
                </section>

                {/* Filing year: JOD */}
                <section className="panel scene-card" aria-labelledby="sc-jod">
                  <div>
                    <span className="eyebrow">{t('console.filingYear')}</span>
                    <h2 id="sc-jod">JOD · FY 2025–26</h2>
                  </div>
                  {(['jod-normal', 'jod-mismatch'] as const).map((k, i) => {
                    const sc = s.scenes.find((x) => x.scene === k)!;
                    return (
                      <div className="scene-beat" key={k}>
                        <div className="scene-beat-head">
                          <h3>{t(k === 'jod-normal' ? 'console.jodNormal' : 'console.jodMismatch')}</h3>
                          <span className="kbd">{5 + i}</span>
                        </div>
                        <p className="small muted">{t(k === 'jod-normal' ? 'console.jodNormalLine' : 'console.jodMismatchLine')}</p>
                        <div className="row">
                          <Link className="btn btn-primary btn-sm" to={k === 'jod-normal' ? L.jodNormal : L.jodMismatch}>
                            {t('console.openRider')}
                          </Link>
                          {timerBtn(k)}
                          {manualBtns(k)}
                        </div>
                        {k === 'jod-mismatch' && (
                          <details>
                            <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                              {t('console.testControls')}
                            </summary>
                            <button type="button" className="btn btn-quiet btn-sm" style={{ marginTop: 10 }} disabled={busy !== null} onClick={() => inject(sc.run!.id, 'zomato-26as-update', t('console.zomatoDone'))}>
                              {t('console.zomatoCta')}
                            </button>
                          </details>
                        )}
                        <button type="button" className="btn btn-danger btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy !== null} onClick={() => resetScene(sc.run!.id)}>
                          {t('console.resetScene')}
                        </button>
                      </div>
                    );
                  })}
                </section>
              </div>
            )}

            <div className="row">
              <Link to="/stage" className="btn btn-primary">
                {t('console.stageLink')}
              </Link>
              <Link to="/demo/results" className="btn btn-secondary">
                {t('console.resultsLink')}
              </Link>
              <Link to="/demo/roadmap" className="btn btn-quiet">
                {t('console.roadmapLink')}
              </Link>
            </div>
            <p className="small muted">{t('console.keysHint')}</p>
          </>
        )}
      </div>
    </AppShell>
  );
}

function ProviderSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  const { t } = useI18n();
  return (
    <div className="field">
      <label htmlFor={id} className="small">
        {t('console.nextOutcome')}
      </label>
      <select id={id} className="input" style={{ minHeight: 40 }} value={value} onChange={(e) => onChange(e.target.value)}>
        {OUTCOMES.map((o) => (
          <option key={o} value={o}>
            {t(`console.outcome.${o}` as Key)}
          </option>
        ))}
      </select>
    </div>
  );
}
