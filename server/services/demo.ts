import { AppError } from '../errors.js';
import { insertState, logEvent, nowIso, tx, type Db } from '../db.js';
import { opaqueId, saveSession, type Grant, type Persona, type Session } from '../infra.js';
import { BEATS, BEAT_KEYS, SCENES, SCENE_KEYS, type BeatKey, type Ctx, type SceneKey } from '../context.js';
import { CUSTOMER_IDS, seedBakiPay, type CustomerId } from '../domain/bakipay.js';
import { seedAk } from '../domain/aajkikamai.js';
import { seedJod, type JodState } from '../domain/jod.js';
import { PLANNED_OUTCOMES, type PlannedOutcome } from '../adapters/provider.js';

export interface RunRow {
  id: string;
  scene: SceneKey;
  owner_sid: string;
  status: 'ACTIVE' | 'RESET';
  created_at: string;
}

export function getRun(db: Db, runId: string): RunRow {
  const row = db.prepare('SELECT id, scene, owner_sid, status, created_at FROM runs WHERE id = ?').get(runId) as RunRow | undefined;
  if (!row) throw new AppError('RUN_NOT_FOUND', 404, 'This demo scene was not found. Open it from the demo console.');
  return row;
}
export function activeRun(db: Db, runId: string): RunRow {
  const run = getRun(db, runId);
  if (run.status !== 'ACTIVE') throw new AppError('RUN_RESET', 410, 'This scene was reset. Open the fresh link from the demo console.');
  return run;
}

function personasFor(scene: SceneKey): Persona[] {
  if (scene === 'bakipay') return [...CUSTOMER_IDS.map((c) => `customer:${c}` as Persona), 'merchant:sharma'];
  return ['rider:imran'];
}

export function requirePresenter(s: Session) {
  if (s.role !== 'presenter') throw new AppError('PRESENTER_ONLY', 403, 'Only the presenter console can do this.');
}
export function requireOwner(s: Session, run: RunRow) {
  requirePresenter(s);
  if (run.owner_sid !== s.id) throw new AppError('NOT_RUN_OWNER', 403, 'This run belongs to a different presenter session.');
}

function seedRun(ctx: Ctx, runId: string, scene: SceneKey) {
  const { db } = ctx;
  if (scene === 'bakipay') {
    const refs = Object.fromEntries(CUSTOMER_IDS.map((c) => [c, opaqueId('PWCK-', 8)])) as Record<CustomerId, string>;
    insertState(db, runId, 'bakipay', seedBakiPay(refs));
    for (const c of CUSTOMER_IDS) db.prepare('INSERT INTO checkout_refs (ref, run_id, customer_id) VALUES (?, ?, ?)').run(refs[c], runId, c);
  } else if (scene === 'ak-normal' || scene === 'ak-reversed') {
    insertState(db, runId, 'aajkikamai', seedAk(scene === 'ak-normal' ? 'normal' : 'reversed'));
  } else {
    insertState(db, runId, 'jod', seedJod(scene === 'jod-normal' ? 'normal' : 'mismatch'));
  }
}

export function createRun(ctx: Ctx, s: Session, scene: SceneKey): RunRow {
  requirePresenter(s);
  if (!SCENE_KEYS.includes(scene)) throw new AppError('UNKNOWN_SCENE', 400, 'Unknown scene.');
  const runId = opaqueId('RUN-', 10);
  tx(ctx.db, () => {
    ctx.db.prepare('INSERT INTO runs (id, scene, owner_sid, status, created_at) VALUES (?, ?, ?, ?, ?)').run(runId, scene, s.id, 'ACTIVE', nowIso());
    seedRun(ctx, runId, scene);
    const grants: Grant[] = personasFor(scene).map((persona) => ({ runId, persona }));
    s.grants = [...s.grants.filter((g) => g.runId !== s.stage[scene]), ...grants];
    s.stage = { ...s.stage, [scene]: runId };
    saveSession(ctx.db, s);
    logEvent(ctx.db, runId, 'presenter', 'RUN_CREATED', { scene });
  });
  return getRun(ctx.db, runId);
}

export function resetRun(ctx: Ctx, s: Session, runId: string): RunRow {
  const run = getRun(ctx.db, runId);
  requireOwner(s, run);
  if (run.status === 'RESET') throw new AppError('RUN_RESET', 410, 'This scene was already reset.');
  tx(ctx.db, () => {
    ctx.db.prepare("UPDATE runs SET status = 'RESET', reset_at = ? WHERE id = ?").run(nowIso(), runId);
    ctx.db
      .prepare("UPDATE timings SET status = 'INCOMPLETE', note = 'Scene reset before the endpoint' WHERE run_id = ? AND status = 'RUNNING'")
      .run(runId);
    logEvent(ctx.db, runId, 'presenter', 'RUN_RESET', {});
    s.grants = s.grants.filter((g) => g.runId !== runId);
    saveSession(ctx.db, s);
  });
  ctx.hub.notify(runId, 'reset');
  return createRun(ctx, s, run.scene);
}

export function startStage(ctx: Ctx, s: Session) {
  requirePresenter(s);
  for (const scene of SCENE_KEYS) {
    const existing = s.stage[scene];
    if (existing) {
      const run = getRun(ctx.db, existing);
      if (run.status === 'ACTIVE' && run.owner_sid === s.id) {
        resetRun(ctx, s, existing);
        continue;
      }
    }
    createRun(ctx, s, scene);
  }
  return stageView(ctx, s);
}

export function grantPersona(ctx: Ctx, s: Session, body: { checkoutRef?: unknown; runId?: unknown; persona?: unknown }) {
  if (typeof body.checkoutRef === 'string') {
    const row = ctx.db.prepare('SELECT run_id, customer_id FROM checkout_refs WHERE ref = ?').get(body.checkoutRef) as
      | { run_id: string; customer_id: string }
      | undefined;
    if (!row) throw new AppError('CHECKOUT_NOT_FOUND', 404, 'This QR code is not recognised.');
    activeRun(ctx.db, row.run_id);
    const persona = `customer:${row.customer_id}` as Persona;
    if (!s.grants.some((g) => g.runId === row.run_id && g.persona === persona)) s.grants.push({ runId: row.run_id, persona });
    saveSession(ctx.db, s);
    logEvent(ctx.db, row.run_id, persona, 'DEMO_PERSONA_SELECTED', {});
    return { runId: row.run_id, persona };
  }
  if (typeof body.runId !== 'string' || typeof body.persona !== 'string') throw new AppError('BAD_REQUEST', 400, 'Choose a demo persona.');
  const run = activeRun(ctx.db, body.runId);
  const allowed = run.scene === 'bakipay' ? ['merchant:sharma'] : ['rider:imran'];
  if (!allowed.includes(body.persona)) throw new AppError('PERSONA_NOT_IN_SCENE', 403, 'That persona is not part of this scene.');
  const persona = body.persona as Persona;
  if (!s.grants.some((g) => g.runId === run.id && g.persona === persona)) s.grants.push({ runId: run.id, persona });
  saveSession(ctx.db, s);
  logEvent(ctx.db, run.id, persona, 'DEMO_PERSONA_SELECTED', {});
  return { runId: run.id, persona };
}

export function setProviderPlan(ctx: Ctx, s: Session, runId: string, plan: unknown) {
  const run = activeRun(ctx.db, runId);
  requireOwner(s, run);
  if (!PLANNED_OUTCOMES.includes(plan as PlannedOutcome)) throw new AppError('BAD_REQUEST', 400, 'Unknown provider outcome.');
  ctx.rail.setNext(runId, plan as PlannedOutcome);
  logEvent(ctx.db, runId, 'presenter', 'MOCK_PROVIDER_PLAN', { plan });
  return { runId, nextOutcome: plan };
}

export function stageView(ctx: Ctx, s: Session) {
  const scenes = SCENE_KEYS.map((scene) => {
    const runId = s.stage[scene];
    if (!runId) return { scene, run: null };
    const run = getRun(ctx.db, runId);
    const checkouts =
      scene === 'bakipay'
        ? (ctx.db.prepare('SELECT ref, customer_id AS customerId FROM checkout_refs WHERE run_id = ?').all(runId) as { ref: string; customerId: string }[])
        : [];
    return {
      scene,
      run: { id: run.id, status: run.status, createdAt: run.created_at },
      checkouts,
      nextProviderOutcome: ctx.rail.peekNext(runId),
    };
  });
  return { role: s.role, scenes };
}

/* ---------------- timings ---------------- */
interface TimingRow {
  id: string;
  run_id: string | null;
  scene: string;
  kind: 'prototype' | 'manual';
  label: 'Rehearsal' | 'Live';
  endpoint: string;
  started_at: string;
  ended_at: string | null;
  elapsed_ms: number | null;
  status: 'RUNNING' | 'COMPLETE' | 'INCOMPLETE' | 'INVALID';
  operator: string | null;
  note: string | null;
}

export function startTiming(ctx: Ctx, s: Session, body: { beat?: unknown; kind?: unknown; label?: unknown; operator?: unknown }) {
  requirePresenter(s);
  const beat = body.beat as BeatKey;
  if (!BEAT_KEYS.includes(beat)) throw new AppError('BAD_REQUEST', 400, 'Unknown scene.');
  const kind = body.kind === 'manual' ? 'manual' : 'prototype';
  const label = body.label === 'Live' ? 'Live' : 'Rehearsal';
  const operator = typeof body.operator === 'string' ? body.operator.slice(0, 40) : null;
  const runId = s.stage[BEATS[beat].scene];
  if (kind === 'prototype') {
    if (!runId) throw new AppError('NO_RUN', 409, 'Start the stage first.');
    activeRun(ctx.db, runId);
  }
  const id = opaqueId('TIM-', 8);
  tx(ctx.db, () => {
    ctx.db
      .prepare("UPDATE timings SET status = 'INCOMPLETE', note = 'Restarted before the endpoint' WHERE owner_sid = ? AND scene = ? AND kind = ? AND status = 'RUNNING'")
      .run(s.id, beat, kind);
    ctx.db
      .prepare('INSERT INTO timings (id, owner_sid, run_id, scene, kind, label, endpoint, started_at, status, operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, s.id, kind === 'prototype' ? runId : null, beat, kind, label, BEATS[beat].endpoint, nowIso(), 'RUNNING', operator);
  });
  return getTiming(ctx.db, id);
}

function getTiming(db: Db, id: string) {
  return db.prepare('SELECT * FROM timings WHERE id = ?').get(id) as unknown as TimingRow;
}

/** Manual stopwatch stop (COMPLETE) or abandon (INCOMPLETE). Prototype timings end only at their system endpoint. */
export function stopTiming(ctx: Ctx, s: Session, id: string, body: { outcome?: unknown; note?: unknown }) {
  requirePresenter(s);
  const t = getTiming(ctx.db, id);
  if (!t || (ctx.db.prepare('SELECT owner_sid FROM timings WHERE id = ?').get(id) as { owner_sid: string }).owner_sid !== s.id) {
    throw new AppError('NOT_FOUND', 404, 'Timing not found.');
  }
  if (t.status !== 'RUNNING') throw new AppError('NOT_RUNNING', 409, 'This timer already stopped.');
  const note = typeof body.note === 'string' ? body.note.slice(0, 120) : null;
  const ended = Date.now();
  if (body.outcome === 'invalid') {
    ctx.db.prepare("UPDATE timings SET status = 'INVALID', ended_at = ?, note = ? WHERE id = ?").run(new Date(ended).toISOString(), note ?? 'Marked invalid', id);
  } else if (t.kind === 'manual' && body.outcome === 'complete') {
    const elapsed = ended - Date.parse(t.started_at);
    ctx.db.prepare("UPDATE timings SET status = 'COMPLETE', ended_at = ?, elapsed_ms = ?, note = ? WHERE id = ?").run(new Date(ended).toISOString(), elapsed, note, id);
  } else {
    ctx.db.prepare("UPDATE timings SET status = 'INCOMPLETE', ended_at = ?, note = ? WHERE id = ?").run(new Date(ended).toISOString(), note ?? 'Stopped before the endpoint', id);
  }
  return getTiming(ctx.db, id);
}

/** Called inside the transaction that produces a scene's endpoint event. */
export function stampEndpoint(db: Db, runId: string, beat: BeatKey) {
  const rows = db.prepare("SELECT id, started_at FROM timings WHERE run_id = ? AND scene = ? AND kind = 'prototype' AND status = 'RUNNING'").all(runId, beat) as {
    id: string;
    started_at: string;
  }[];
  const now = Date.now();
  for (const r of rows) {
    db.prepare("UPDATE timings SET status = 'COMPLETE', ended_at = ?, elapsed_ms = ? WHERE id = ?").run(new Date(now).toISOString(), now - Date.parse(r.started_at), r.id);
  }
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function results(ctx: Ctx, s: Session) {
  requirePresenter(s);
  const rows = ctx.db.prepare('SELECT * FROM timings WHERE owner_sid = ? ORDER BY started_at DESC').all(s.id) as unknown as TimingRow[];
  const beats = BEAT_KEYS.map((beat) => {
    const list = rows.filter((r) => r.scene === beat);
    const done = (kind: string) => list.filter((r) => r.kind === kind && r.status === 'COMPLETE' && r.elapsed_ms !== null);
    const proto = done('prototype');
    const manual = done('manual');
    const pm = median(proto.map((r) => r.elapsed_ms!));
    const mm = median(manual.map((r) => r.elapsed_ms!));
    const improvementPct = pm !== null && mm !== null && mm > 0 ? Math.round(((mm - pm) / mm) * 100) : null;
    return {
      beat,
      endpoint: BEATS[beat].endpoint,
      targetSeconds: BEATS[beat].targetSeconds,
      prototype: { count: proto.length, medianMs: pm, labels: [...new Set(proto.map((r) => r.label))] },
      manual: { count: manual.length, medianMs: mm, labels: [...new Set(manual.map((r) => r.label))] },
      improvementPct,
      runs: list.map((r) => ({
        id: r.id,
        runId: r.run_id,
        kind: r.kind,
        label: r.label,
        status: r.status,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        elapsedMs: r.elapsed_ms,
        operator: r.operator,
        note: r.note,
      })),
    };
  });
  const outcomes = SCENE_KEYS.flatMap((scene) => {
    const runId = s.stage[scene];
    if (!runId) return [];
    return (ctx.db.prepare('SELECT id, module, amount_paise AS amountPaise, created_at AS createdAt FROM receipts WHERE run_id = ? AND module <> ? ORDER BY created_at').all(runId, 'aajkikamai-spend') as {
      id: string;
      module: string;
      amountPaise: number;
      createdAt: string;
    }[]).map((r) => ({ scene, runId, ...r }));
  });
  // review-ready JOD drafts count as outcomes too (no money moves: an estimate only)
  const drafts = (['jod-normal', 'jod-mismatch'] as const).flatMap((scene) => {
    const runId = s.stage[scene];
    if (!runId) return [];
    const row = ctx.db.prepare("SELECT doc FROM state WHERE run_id = ? AND module = 'jod'").get(runId) as { doc: string } | undefined;
    const c = row ? (JSON.parse(row.doc) as JodState).taxCase : undefined;
    if (!c?.draft) return [];
    return [
      {
        scene,
        runId,
        id: `JOD draft v${c.draft.version}`,
        module: 'jod',
        amountPaise: c.draft.estimatedRefundPaise,
        createdAt: c.draft.createdAt,
        estimate: true,
      },
    ];
  });
  return { beats, outcomes: [...outcomes, ...drafts], scenes: SCENES };
}

export function auditTrail(ctx: Ctx, s: Session, runId: string) {
  const run = getRun(ctx.db, runId);
  requireOwner(s, run);
  return ctx.db.prepare('SELECT id, actor, type, data, created_at AS createdAt FROM events WHERE run_id = ? ORDER BY id').all(runId);
}
