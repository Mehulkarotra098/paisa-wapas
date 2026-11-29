import { AppError } from '../errors.js';
import { claimProviderEvent, insertReceipt, logEvent, nowIso, readState, tx, writeState } from '../db.js';
import { findCommand, requireGrant, saveCommand, validKey, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun, stampEndpoint } from './demo.js';
import {
  RELEASE_QUOTE_TTL_MS,
  REVERSED_ORDER_REF,
  applyReversal,
  summary,
  validateReleaseAmount,
  type AkState,
  type Release,
  type ReleaseQuote,
} from '../domain/aajkikamai.js';
import { explain } from '../adapters/explain.js';

const M = 'aajkikamai';
const RIDER = 'rider:imran' as const;
const DESTINATION = 'Demo balance · Imran';

function releaseView(r: Release) {
  return { ...r, simulation: true, destination: DESTINATION };
}

export async function riderView(ctx: Ctx, s: Session, runId: string) {
  const run = await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { doc } = await readState<AkState>(ctx.db, runId, M);
  const sum = summary(doc);
  const reversed = doc.earnings.filter((e) => e.state === 'REVERSED');
  const releases = Object.values(doc.releases).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    runId,
    scene: run.scene,
    variant: doc.variant,
    rider: doc.rider,
    window: doc.window,
    summary: sum,
    earnings: doc.earnings,
    reversed,
    releases: releases.map(releaseView),
    activeRelease: releases.find((r) => r.status === 'PROCESSING') ?? null,
    disputes: doc.disputes,
    exceptions: doc.exceptions,
    spends: doc.spends ?? [],
    destination: DESTINATION,
    feePaise: 0,
    explanation: reversed.length
      ? explain(
          'AK_HOLD',
          { held: sum.underReviewPaise, ref: reversed.map((e) => e.ref).join(', '), verified: sum.verifiedPaise, cap: sum.capPaise, outside: sum.outsideCapPaise },
          reversed.map((e) => e.id),
        )
      : explain('AK_CAP', { verified: sum.verifiedPaise, cap: sum.capPaise, outside: sum.outsideCapPaise, pct: 90 }, ['earnings-window-' + doc.window.id]),
  };
}

export async function createReleaseQuote(ctx: Ctx, s: Session, runId: string, body: { amountPaise?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const amount = body.amountPaise;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) throw new AppError('AMOUNT_INVALID', 422, 'Enter a whole rupee amount.');
  return await tx(ctx.db, async () => {
    const st = await readState<AkState>(ctx.db, runId, M);
    const doc = st.doc;
    if (Object.values(doc.releases).some((r) => r.status === 'PROCESSING')) {
      throw new AppError('RELEASE_IN_PROGRESS', 409, 'A release is already being processed. Check its status first.', true);
    }
    validateReleaseAmount(doc, amount);
    const sum = summary(doc);
    for (const q of Object.values(doc.quotes)) if (q.status === 'OPEN') q.status = 'EXPIRED';
    doc.seq.quote += 1;
    const now = Date.now();
    const q: ReleaseQuote = {
      id: `RQ-${String(doc.seq.quote).padStart(3, '0')}`,
      amountPaise: amount,
      feePaise: 0,
      windowVersion: doc.window.version,
      capPaise: sum.capPaise,
      availableBeforePaise: sum.availablePaise,
      availableAfterPaise: sum.availablePaise - amount,
      underReviewPaise: sum.underReviewPaise,
      verifiedPaise: sum.verifiedPaise,
      earningIds: doc.earnings.filter((e) => e.state === 'ELIGIBLE').map((e) => e.id).sort(),
      destination: DESTINATION,
      status: 'OPEN',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + RELEASE_QUOTE_TTL_MS).toISOString(),
    };
    doc.quotes[q.id] = q;
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, RIDER, 'RELEASE_QUOTED', { quoteId: q.id, amountPaise: amount, windowVersion: q.windowVersion });
    return {
      quote: { ...q, earningIds: undefined, earningCount: q.earningIds.length },
      retainedAfterPaise: sum.remainingVerifiedPaise - amount - (sum.availablePaise - amount),
      remainingVerifiedAfterPaise: sum.remainingVerifiedPaise - amount,
      balanceAfterPaise: doc.rider.balancePaise + amount,
    };
  });
}

export async function confirmRelease(ctx: Ctx, s: Session, runId: string, body: Record<string, unknown>) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { quoteId, windowVersion, idempotencyKey, confirmation } = body;
  if (typeof quoteId !== 'string' || typeof windowVersion !== 'number' || !validKey(idempotencyKey) || confirmation !== 'approve') {
    throw new AppError('BAD_REQUEST', 400, 'Review the release and confirm again.');
  }
  const payload = { quoteId, windowVersion, confirmation };
  const created = await tx(ctx.db, async () => {
    const replay = await findCommand(ctx.db, runId, 'ak.release', idempotencyKey, payload);
    if (replay) return { id: replay, replayed: true };
    const st = await readState<AkState>(ctx.db, runId, M);
    const doc = st.doc;
    const q = doc.quotes[quoteId];
    if (!q) throw new AppError('QUOTE_NOT_FOUND', 404, 'Review the release again.');
    if (q.status !== 'OPEN' || q.windowVersion !== windowVersion || q.windowVersion !== doc.window.version || Date.parse(q.expiresAt) <= Date.now()) {
      throw new AppError('QUOTE_STALE', 409, 'Your earnings changed. Review the updated amount.', true);
    }
    // Re-check the cap against confirmed and reserved releases at the moment of confirmation.
    validateReleaseAmount(doc, q.amountPaise);
    doc.seq.release += 1;
    const r: Release = {
      id: `REL-${String(doc.seq.release).padStart(3, '0')}`,
      quoteId: q.id,
      amountPaise: q.amountPaise,
      feePaise: 0,
      status: 'PROCESSING',
      providerRef: `MOCKPAY-${runId}-${doc.seq.release}`,
      createdAt: nowIso(),
    };
    q.status = 'USED';
    doc.releases[r.id] = r;
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'ak.release', idempotencyKey, RIDER, payload, r.id);
    await logEvent(ctx.db, runId, RIDER, 'RELEASE_APPROVED_AND_RESERVED', { releaseId: r.id, amountPaise: r.amountPaise });
    return { id: r.id, replayed: false };
  });
  ctx.hub.notify(runId, M);
  if (!created.replayed) await processRelease(ctx, runId, created.id);
  return { replayed: created.replayed, release: await current(ctx, runId, created.id) };
}

async function current(ctx: Ctx, runId: string, id: string) {
  const doc = (await readState<AkState>(ctx.db, runId, M)).doc;
  return releaseView(doc.releases[id]);
}

async function processRelease(ctx: Ctx, runId: string, id: string) {
  const r = (await readState<AkState>(ctx.db, runId, M)).doc.releases[id];
  if (r.status !== 'PROCESSING' || !r.providerRef) return;
  let outcome: string;
  let amount = r.amountPaise;
  try {
    const res = await ctx.rail.submit({ runId, rail: 'MOCK_PAYOUT', providerRef: r.providerRef, amountPaise: r.amountPaise });
    outcome = res.outcome;
    amount = res.amountPaise;
  } catch {
    outcome = 'TIMEOUT';
  }
  await applyRailResult(ctx, runId, id, outcome, amount);
}

async function applyRailResult(ctx: Ctx, runId: string, id: string, outcome: string, amount: number) {
  if (outcome !== 'SUCCESS' && outcome !== 'FAILED') {
    await tx(ctx.db, async () => await logEvent(ctx.db, runId, 'mock-payout', outcome === 'PENDING' ? 'PROVIDER_PENDING' : 'PROVIDER_TIMEOUT', { releaseId: id }));
    ctx.hub.notify(runId, M);
    return;
  }
  await tx(ctx.db, async () => {
    const st = await readState<AkState>(ctx.db, runId, M);
    const doc = st.doc;
    const r = doc.releases[id];
    if (r.status !== 'PROCESSING' || !r.providerRef) return;
    if (!await claimProviderEvent(ctx.db, runId, r.providerRef, outcome)) return;
    if (outcome === 'FAILED' || amount !== r.amountPaise) {
      r.status = 'FAILED';
      r.failureCode = outcome === 'FAILED' ? 'PROVIDER_DECLINED' : 'AMOUNT_MISMATCH';
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, 'mock-payout', 'RELEASE_FAILED_RESERVATION_RELEASED', { releaseId: id });
      return;
    }
    doc.rider.balancePaise += r.amountPaise;
    doc.seq.receipt += 1;
    r.receiptId = `DEMO-AK-${String(doc.seq.receipt).padStart(3, '0')}`;
    r.status = 'CONFIRMED';
    r.confirmedAt = nowIso();
    r.balanceAfterPaise = doc.rider.balancePaise;
    const sum = summary(doc);
    if (sum.releasedPaise > sum.capPaise) {
      doc.seq.exception += 1;
      doc.exceptions.push({
        id: `RECON-${String(doc.seq.exception).padStart(3, '0')}`,
        earningId: 'window',
        overReleasedPaise: sum.releasedPaise - sum.capPaise,
        status: 'FINANCE_REVIEW',
        createdAt: nowIso(),
        note: 'Earnings changed while a release was processing. Receipt kept; no automatic debit.',
      });
    }
    await writeState(ctx.db, runId, M, st.version, doc);
    await insertReceipt(ctx.db, runId, r.receiptId, M, r.id, r.amountPaise, {
      receiptId: r.receiptId,
      rider: doc.rider.name,
      amountPaise: r.amountPaise,
      feePaise: 0,
      destination: DESTINATION,
      balanceAfterPaise: r.balanceAfterPaise,
      verifiedPaise: sum.verifiedPaise,
      underReviewPaise: sum.underReviewPaise,
      retainedPaise: sum.retainedForSettlementPaise,
      availableAfterPaise: sum.availablePaise,
      confirmedAt: r.confirmedAt,
      simulation: true,
    });
    await logEvent(ctx.db, runId, 'mock-payout', 'RELEASE_CONFIRMED', { releaseId: id, receiptId: r.receiptId, amountPaise: r.amountPaise });
    await stampEndpoint(ctx.db, runId, doc.variant === 'normal' ? 'ak-normal' : 'ak-reversed');
  });
  ctx.hub.notify(runId, M);
}

export async function getRelease(ctx: Ctx, s: Session, runId: string, id: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const r = (await readState<AkState>(ctx.db, runId, M)).doc.releases[id];
  if (!r) throw new AppError('NOT_FOUND', 404, 'Release not found.');
  if (r.status === 'PROCESSING' && r.providerRef) {
    const res = await ctx.rail.query(runId, r.providerRef);
    if (!res) await processRelease(ctx, runId, id);
    else await applyRailResult(ctx, runId, id, res.outcome, res.amountPaise);
  }
  return { release: await current(ctx, runId, id) };
}

export async function createRiderDispute(ctx: Ctx, s: Session, runId: string, body: { earningId?: unknown; consent?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  if (body.consent !== true) throw new AppError('CONSENT_REQUIRED', 422, 'Tick the box to share the order evidence with the platform.');
  const out = await tx(ctx.db, async () => {
    const st = await readState<AkState>(ctx.db, runId, M);
    const doc = st.doc;
    const e = doc.earnings.find((x) => x.id === body.earningId);
    if (!e || e.state !== 'REVERSED') throw new AppError('NOT_DISPUTABLE', 422, 'Only a reversed earning can be disputed.');
    if (doc.disputes.some((d) => d.earningId === e.id)) throw new AppError('ALREADY_DISPUTED', 409, 'This reversal is already under review.');
    doc.seq.dispute += 1;
    const d = {
      id: `AKD-${String(doc.seq.dispute).padStart(3, '0')}`,
      earningId: e.id,
      amountPaise: e.amountPaise,
      evidenceRefs: [`DEMO-ORDER-${e.ref.replace('#', '')}`, `DEMO-DROP-PHOTO-${e.ref.replace('#', '')}`, `DEMO-TRIP-LOG-${e.ref.replace('#', '')}`],
      status: 'SUBMITTED_FOR_REVIEW' as const,
      createdAt: nowIso(),
    };
    doc.disputes.push(d);
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, RIDER, 'REVERSAL_DISPUTE_SUBMITTED', { disputeId: d.id, earningId: e.id });
    return d;
  });
  ctx.hub.notify(runId, M);
  return { dispute: out };
}

/** Presenter control for AK-05: the platform reverses order #4821 after a release. */
export async function injectReversal(ctx: Ctx, runId: string) {
  const out = await tx(ctx.db, async () => {
    const st = await readState<AkState>(ctx.db, runId, M);
    const res = applyReversal(st.doc, 'SW-4821', nowIso());
    await writeState(ctx.db, runId, M, st.version, st.doc);
    await logEvent(ctx.db, runId, 'mock-platform', 'EARNING_REVERSED', { earningId: 'SW-4821', ref: REVERSED_ORDER_REF, exception: res.exception?.id ?? null });
    return res;
  });
  ctx.hub.notify(runId, M);
  return out;
}

/** Simulated payment from the rider's demo balance (the "pay the mechanic" beat). Idempotent, never below zero. */
export async function spend(ctx: Ctx, s: Session, runId: string, body: { amountPaise?: unknown; payee?: unknown; idempotencyKey?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { amountPaise, payee, idempotencyKey } = body;
  if (payee !== 'mechanic' || typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise % 100 !== 0 || !validKey(idempotencyKey)) {
    throw new AppError('BAD_REQUEST', 400, 'Check the amount and try again.');
  }
  const payload = { amountPaise, payee };
  const out = await tx(ctx.db, async () => {
    const st = await readState<AkState>(ctx.db, runId, M);
    const doc = st.doc;
    const replay = await findCommand(ctx.db, runId, 'ak.spend', idempotencyKey, payload);
    if (replay) return { spend: doc.spends.find((x) => x.id === replay)!, replayed: true };
    if (amountPaise > doc.rider.balancePaise) throw new AppError('INSUFFICIENT_BALANCE', 422, 'Not enough in the demo wallet for this payment.');
    doc.seq.spend += 1;
    doc.rider.balancePaise -= amountPaise;
    const sp = {
      id: `SPD-${String(doc.seq.spend).padStart(3, '0')}`,
      payee: 'mechanic' as const,
      amountPaise,
      receiptId: `DEMO-AK-PAY-${String(doc.seq.spend).padStart(3, '0')}`,
      createdAt: nowIso(),
      balanceAfterPaise: doc.rider.balancePaise,
    };
    doc.spends.push(sp);
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'ak.spend', idempotencyKey, RIDER, payload, sp.id);
    await insertReceipt(ctx.db, runId, sp.receiptId, 'aajkikamai-spend', sp.id, amountPaise, { ...sp, payeeName: 'Mechanic (demo)', simulation: true });
    await logEvent(ctx.db, runId, RIDER, 'DEMO_WALLET_PAYMENT', { spendId: sp.id, amountPaise });
    return { spend: sp, replayed: false };
  });
  ctx.hub.notify(runId, M);
  return out;
}
