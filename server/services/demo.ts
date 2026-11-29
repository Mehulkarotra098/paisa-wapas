import { AppError } from '../errors.js';
import { insertState, logEvent, nowIso, tx, type Db } from '../db.js';
import { opaqueId, saveSession, type Grant, type Persona, type Session } from '../infra.js';
import { BEATS, BEAT_KEYS, SCENES, SCENE_KEYS, type BeatKey, type Ctx, type SceneKey } from '../context.js';
import { CUSTOMER_IDS, seedBakiPay, type CustomerId } from '../domain/bakipay.js';
import { seedAk, type AkState } from '../domain/aajkikamai.js';
import { seedJod, type JodState } from '../domain/jod.js';
import { PLANNED_OUTCOMES, type PlannedOutcome } from '../adapters/provider.js';

export interface RunRow {
  id: string;
  scene: SceneKey;
  owner_sid: string;
  status: 'ACTIVE' | 'RESET';
  created_at: string;
}

export async function getRun(db: Db, runId: string): Promise<RunRow> {
  const row = await db.get('SELECT id, scene, owner_sid, status, created_at FROM runs WHERE id = ?', runId) as RunRow | undefined;
  if (!row) throw new AppError('RUN_NOT_FOUND', 404, 'This page has expired. Open it again from the start page.');
  return row;
}
export async function activeRun(db: Db, runId: string): Promise<RunRow> {
  const run = await getRun(db, runId);
  if (run.status !== 'ACTIVE') throw new AppError('RUN_RESET', 410, 'This session was restarted. Open the fresh link from the start page.');
  return run;
}

function personasFor(scene: SceneKey): Persona[] {
  if (scene === 'bakipay') return [...CUSTOMER_IDS.map((c) => `customer:${c}` as Persona), 'merchant:sharma', 'cashier:raju'];
  return ['rider:imran'];
}

export function requirePresenter(s: Session) {
  if (s.role !== 'presenter') throw new AppError('PRESENTER_ONLY', 403, 'Only the presenter console can do this.');
}
export function requireOwner(s: Session, run: RunRow) {
  requirePresenter(s);
  if (run.owner_sid !== s.id) throw new AppError('NOT_RUN_OWNER', 403, 'This run belongs to a different presenter session.');
}

async function seedRun(ctx: Ctx, runId: string, scene: SceneKey) {
  const { db } = ctx;
  if (scene === 'bakipay') {
    const refs = Object.fromEntries(CUSTOMER_IDS.map((c) => [c, opaqueId('PWCK-', 8)])) as Record<CustomerId, string>;
    await insertState(db, runId, 'bakipay', seedBakiPay(refs));
    for (const c of CUSTOMER_IDS) await db.run('INSERT INTO checkout_refs (ref, run_id, customer_id) VALUES (?, ?, ?)', refs[c], runId, c);
  } else if (scene === 'ak-normal' || scene === 'ak-reversed') {
    await insertState(db, runId, 'aajkikamai', seedAk(scene === 'ak-normal' ? 'normal' : 'reversed'));
  } else {
    await insertState(db, runId, 'jod', seedJod(scene === 'jod-normal' ? 'normal' : 'mismatch'));
  }
}

export async function createRun(ctx: Ctx, s: Session, scene: SceneKey): Promise<RunRow> {
  requirePresenter(s);
  if (!SCENE_KEYS.includes(scene)) throw new AppError('UNKNOWN_SCENE', 400, 'Unknown scene.');
  const runId = opaqueId('RUN-', 10);
  await tx(ctx.db, async () => {
    await ctx.db.run('INSERT INTO runs (id, scene, owner_sid, status, created_at) VALUES (?, ?, ?, ?, ?)', runId, scene, s.id, 'ACTIVE', nowIso());
    await seedRun(ctx, runId, scene);
    const grants: Grant[] = personasFor(scene).map((persona) => ({ runId, persona }));
    s.grants = [...s.grants.filter((g) => g.runId !== s.stage[scene]), ...grants];
    s.stage = { ...s.stage, [scene]: runId };
    await saveSession(ctx.db, s);
    await logEvent(ctx.db, runId, 'presenter', 'RUN_CREATED', { scene });
  });
  return await getRun(ctx.db, runId);
}

export async function resetRun(ctx: Ctx, s: Session, runId: string): Promise<RunRow> {
  const run = await getRun(ctx.db, runId);
  requireOwner(s, run);
  if (run.status === 'RESET') throw new AppError('RUN_RESET', 410, 'This scene was already reset.');
  await tx(ctx.db, async () => {
    await ctx.db.run("UPDATE runs SET status = 'RESET', reset_at = ? WHERE id = ?", nowIso(), runId);
    await ctx.db.run("UPDATE timings SET status = 'INCOMPLETE', note = 'Scene reset before the endpoint' WHERE run_id = ? AND status = 'RUNNING'", runId);
    await logEvent(ctx.db, runId, 'presenter', 'RUN_RESET', {});
    s.grants = s.grants.filter((g) => g.runId !== runId);
    await saveSession(ctx.db, s);
  });
  ctx.hub.notify(runId, 'reset');
  return await createRun(ctx, s, run.scene);
}

export async function startStage(ctx: Ctx, s: Session) {
  requirePresenter(s);
  for (const scene of SCENE_KEYS) {
    const existing = s.stage[scene];
    if (existing) {
      const run = await getRun(ctx.db, existing);
      if (run.status === 'ACTIVE' && run.owner_sid === s.id) {
        await resetRun(ctx, s, existing);
        continue;
      }
    }
    await createRun(ctx, s, scene);
  }
  return await stageView(ctx, s);
}

export async function grantPersona(ctx: Ctx, s: Session, body: { checkoutRef?: unknown; runId?: unknown; persona?: unknown }) {
  if (typeof body.checkoutRef === 'string') {
    const row = await ctx.db.get('SELECT run_id, customer_id FROM checkout_refs WHERE ref = ?', body.checkoutRef) as
      | { run_id: string; customer_id: string }
      | undefined;
    if (!row) throw new AppError('CHECKOUT_NOT_FOUND', 404, 'This QR code is not recognised.');
    await activeRun(ctx.db, row.run_id);
    const persona = `customer:${row.customer_id}` as Persona;
    if (!s.grants.some((g) => g.runId === row.run_id && g.persona === persona)) s.grants.push({ runId: row.run_id, persona });
    await saveSession(ctx.db, s);
    await logEvent(ctx.db, row.run_id, persona, 'DEMO_PERSONA_SELECTED', {});
    return { runId: row.run_id, persona };
  }
  if (typeof body.runId !== 'string' || typeof body.persona !== 'string') throw new AppError('BAD_REQUEST', 400, 'Choose who you are.');
  const run = await activeRun(ctx.db, body.runId);
  const allowed = run.scene === 'bakipay' ? ['merchant:sharma', 'cashier:raju'] : ['rider:imran'];
  if (!allowed.includes(body.persona)) throw new AppError('PERSONA_NOT_IN_SCENE', 403, 'That persona is not part of this scene.');
  const persona = body.persona as Persona;
  if (!s.grants.some((g) => g.runId === run.id && g.persona === persona)) s.grants.push({ runId: run.id, persona });
  await saveSession(ctx.db, s);
  await logEvent(ctx.db, run.id, persona, 'DEMO_PERSONA_SELECTED', {});
  return { runId: run.id, persona };
}

export async function setProviderPlan(ctx: Ctx, s: Session, runId: string, plan: unknown) {
  const run = await activeRun(ctx.db, runId);
  requireOwner(s, run);
  if (!PLANNED_OUTCOMES.includes(plan as PlannedOutcome)) throw new AppError('BAD_REQUEST', 400, 'Unknown provider outcome.');
  await ctx.rail.setNext(runId, plan as PlannedOutcome);
  await logEvent(ctx.db, runId, 'presenter', 'MOCK_PROVIDER_PLAN', { plan });
  return { runId, nextOutcome: plan };
}

export async function stageView(ctx: Ctx, s: Session) {
  const scenes = [];
  for (const scene of SCENE_KEYS) {
    const runId = s.stage[scene];
    if (!runId) {
      scenes.push({ scene, run: null });
      continue;
    }
    const run = await getRun(ctx.db, runId);
    const checkouts =
      scene === 'bakipay'
        ? (await ctx.db.all('SELECT ref, customer_id AS "customerId" FROM checkout_refs WHERE run_id = ? ORDER BY customer_id', runId) as { ref: string; customerId: string }[])
        : [];
    scenes.push({
      scene,
      run: { id: run.id, status: run.status, createdAt: run.created_at },
      checkouts,
      nextProviderOutcome: await ctx.rail.peekNext(runId),
    });
  }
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

export async function startTiming(ctx: Ctx, s: Session, body: { beat?: unknown; kind?: unknown; label?: unknown; operator?: unknown }) {
  requirePresenter(s);
  const beat = body.beat as BeatKey;
  if (!BEAT_KEYS.includes(beat)) throw new AppError('BAD_REQUEST', 400, 'Unknown scene.');
  const kind = body.kind === 'manual' ? 'manual' : 'prototype';
  const label = body.label === 'Live' ? 'Live' : 'Rehearsal';
  const operator = typeof body.operator === 'string' ? body.operator.slice(0, 40) : null;
  const runId = s.stage[BEATS[beat].scene];
  if (kind === 'prototype') {
    if (!runId) throw new AppError('NO_RUN', 409, 'Start the stage first.');
    await activeRun(ctx.db, runId);
  }
  const id = opaqueId('TIM-', 8);
  await tx(ctx.db, async () => {
    await ctx.db.run("UPDATE timings SET status = 'INCOMPLETE', note = 'Restarted before the endpoint' WHERE owner_sid = ? AND scene = ? AND kind = ? AND status = 'RUNNING'", s.id, beat, kind);
    await ctx.db.run('INSERT INTO timings (id, owner_sid, run_id, scene, kind, label, endpoint, started_at, status, operator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, s.id, kind === 'prototype' ? runId : null, beat, kind, label, BEATS[beat].endpoint, nowIso(), 'RUNNING', operator);
  });
  return await getTiming(ctx.db, id);
}

async function getTiming(db: Db, id: string) {
  return await db.get('SELECT * FROM timings WHERE id = ?', id) as unknown as TimingRow;
}

/** Manual stopwatch stop (COMPLETE) or abandon (INCOMPLETE). Prototype timings end only at their system endpoint. */
export async function stopTiming(ctx: Ctx, s: Session, id: string, body: { outcome?: unknown; note?: unknown }) {
  requirePresenter(s);
  const t = await getTiming(ctx.db, id);
  if (!t || (await ctx.db.get('SELECT owner_sid FROM timings WHERE id = ?', id) as { owner_sid: string }).owner_sid !== s.id) {
    throw new AppError('NOT_FOUND', 404, 'Timing not found.');
  }
  if (t.status !== 'RUNNING') throw new AppError('NOT_RUNNING', 409, 'This timer already stopped.');
  const note = typeof body.note === 'string' ? body.note.slice(0, 120) : null;
  const ended = Date.now();
  if (body.outcome === 'invalid') {
    await ctx.db.run("UPDATE timings SET status = 'INVALID', ended_at = ?, note = ? WHERE id = ?", new Date(ended).toISOString(), note ?? 'Marked invalid', id);
  } else if (t.kind === 'manual' && body.outcome === 'complete') {
    const elapsed = ended - Date.parse(t.started_at);
    await ctx.db.run("UPDATE timings SET status = 'COMPLETE', ended_at = ?, elapsed_ms = ?, note = ? WHERE id = ?", new Date(ended).toISOString(), elapsed, note, id);
  } else {
    await ctx.db.run("UPDATE timings SET status = 'INCOMPLETE', ended_at = ?, note = ? WHERE id = ?", new Date(ended).toISOString(), note ?? 'Stopped before the endpoint', id);
  }
  return await getTiming(ctx.db, id);
}

/** Called inside the transaction that produces a scene's endpoint event. */
export async function stampEndpoint(db: Db, runId: string, beat: BeatKey) {
  const rows = await db.all("SELECT id, started_at FROM timings WHERE run_id = ? AND scene = ? AND kind = 'prototype' AND status = 'RUNNING'", runId, beat) as {
    id: string;
    started_at: string;
  }[];
  const now = Date.now();
  for (const r of rows) {
    await db.run("UPDATE timings SET status = 'COMPLETE', ended_at = ?, elapsed_ms = ? WHERE id = ?", new Date(now).toISOString(), now - Date.parse(r.started_at), r.id);
  }
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export async function results(ctx: Ctx, s: Session) {
  requirePresenter(s);
  const rows = await ctx.db.all('SELECT * FROM timings WHERE owner_sid = ? ORDER BY started_at DESC', s.id) as unknown as TimingRow[];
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
  const outcomes = [];
  for (const scene of SCENE_KEYS) {
    const runId = s.stage[scene];
    if (!runId) continue;
    const rows = (await ctx.db.all('SELECT id, module, amount_paise AS "amountPaise", created_at AS "createdAt" FROM receipts WHERE run_id = ? ORDER BY created_at', runId) as {
      id: string;
      module: string;
      amountPaise: number;
      createdAt: string;
    }[]);
    outcomes.push(...rows.map((r) => ({ scene, runId, ...r })));
  }
  // AajKiKamai tracking: the outstanding payout the rider identified counts as the scene's outcome (no money moves)
  const akRun = s.stage['ak-normal'];
  if (akRun) {
    const row = (await ctx.db.get("SELECT doc FROM state WHERE run_id = ? AND module = 'aajkikamai'", akRun)) as { doc: string } | undefined;
    const idf = row ? (JSON.parse(row.doc) as AkState).identified : undefined;
    if (idf) outcomes.push({ scene: 'ak-normal' as SceneKey, runId: akRun, id: 'AK tracking', module: 'aajkikamai', amountPaise: idf.outstandingPaise, createdAt: idf.at });
  }
  // review-ready JOD drafts count as outcomes too (no money moves: an estimate only)
  const drafts = [];
  for (const scene of ['jod-normal', 'jod-mismatch'] as const) {
    const runId = s.stage[scene];
    if (!runId) continue;
    const row = await ctx.db.get("SELECT doc FROM state WHERE run_id = ? AND module = 'jod'", runId) as { doc: string } | undefined;
    const c = row ? (JSON.parse(row.doc) as JodState).taxCase : undefined;
    if (!c?.draft) continue;
    drafts.push({
      scene,
      runId,
      id: `JOD draft v${c.draft.version}`,
      module: 'jod',
      amountPaise: c.draft.estimatedRefundPaise,
      createdAt: c.draft.createdAt,
      estimate: true,
    });
  }
  return { beats, outcomes: [...outcomes, ...drafts], scenes: SCENES };
}

export async function auditTrail(ctx: Ctx, s: Session, runId: string) {
  const run = await getRun(ctx.db, runId);
  requireOwner(s, run);
  return await ctx.db.all('SELECT id, actor, type, data, created_at AS "createdAt" FROM events WHERE run_id = ? ORDER BY id', runId);
}
