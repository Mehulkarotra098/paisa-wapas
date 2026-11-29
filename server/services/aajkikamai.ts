import { AppError } from '../errors.js';
import { sumPaise } from '../../shared/money.js';
import { claimProviderEvent, insertReceipt, logEvent, nowIso, readState, tx, writeState } from '../db.js';
import { findCommand, requireGrant, saveCommand, validKey, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun, stampEndpoint } from './demo.js';
import {
  PLATFORM_IDS,
  RELEASE_QUOTE_TTL_MS,
  applyEarlyRelease,
  applyEvent,
  destinationGroups,
  displayStatus,
  earlyReleaseOffer,
  findPayout,
  masked,
  needsAttention,
  nextAction,
  platformStatusCheck,
  refreshFromPlatform,
  seedAk,
  summary,
  validateReleaseAmount,
  type AkEvent,
  type AkState,
  type Payout,
  type PlatformId,
  type Release,
  type ReleaseQuote,
} from '../domain/aajkikamai.js';
import { explain } from '../adapters/explain.js';

/**
 * Reads this run's AajKiKamai state. A run started before the next-morning payout version still holds
 * the earlier weekly-payout document; it is replaced in place with the current fixture (once, inside a
 * transaction) instead of failing, so an old browser session keeps working after a deploy.
 */
export async function readAk(ctx: Ctx, runId: string): Promise<{ version: number; doc: AkState }> {
  const st = await readState<AkState>(ctx.db, runId, M);
  if (isCurrentAk(st.doc)) return st;
  return tx(ctx.db, async () => {
    const cur = await readState<AkState>(ctx.db, runId, M);
    if (isCurrentAk(cur.doc)) return cur;
    const fresh = seedAk(cur.doc?.variant === 'reversed' ? 'reversed' : 'normal');
    const version = await writeState(ctx.db, runId, M, cur.version, fresh);
    await logEvent(ctx.db, runId, 'system', 'STATE_UPGRADED', { module: M });
    return { version, doc: fresh };
  });
}
function isCurrentAk(doc: Partial<AkState> | null | undefined): boolean {
  return Boolean(doc && Array.isArray(doc.payouts) && doc.platforms && doc.accounts && Array.isArray(doc.bankCredits) && doc.seq);
}

const M = 'aajkikamai';
const RIDER = 'rider:imran' as const;

function payoutView(s: AkState, p: Payout) {
  const pl = s.platforms[p.platform];
  const display = displayStatus(s, p);
  return {
    id: p.id,
    platform: p.platform,
    platformName: pl.name,
    accountRef: pl.accountRef,
    deliveries: pl.deliveries,
    payoutRef: p.payoutRef,
    expectedPaise: p.expectedPaise,
    originalPaise: p.originalPaise,
    earlyReleasedPaise: p.earlyReleasedPaise,
    window: p.window,
    destination: {
      status: p.destination.status,
      masked: p.destination.accountId ? masked(s.accounts[p.destination.accountId]) : null,
      pendingMasked: p.destination.pendingAccountId ? masked(s.accounts[p.destination.pendingAccountId]) : null,
      confirmedBy: pl.name,
      confirmedAt: p.destination.confirmedAt ?? null,
    },
    status: p.status,
    display,
    attention: needsAttention(display),
    nextAction: nextAction(display),
    settingsPath: pl.settingsPath,
    transferRef: p.transferRef ?? null,
    sentAt: p.sentAt ?? null,
    creditedAt: p.creditedAt ?? null,
    creditEvidence: p.creditEvidence ?? null,
    lastCheck: p.lastCheck ?? null,
    lastUpdate: p.updates[p.updates.length - 1],
    updates: p.updates,
    earlyRelease: pl.earlyRelease,
    // the work this payout pays for; the server sums it (always equals the original payout amount)
    trips: s.deliveries.filter((d) => d.platform === p.platform),
    tripsTotalPaise: sumPaise(s.deliveries.filter((d) => d.platform === p.platform).map((d) => d.amountPaise)),
  };
}

/** Earlier payouts by day, newest first; every one credited to the confirmed account and matched. */
function historyView(s: AkState) {
  const days = [...new Set(s.history.map((h) => h.date))].sort().reverse();
  return days.map((date) => {
    const items = s.history.filter((h) => h.date === date);
    return {
      date,
      totalPaise: sumPaise(items.map((h) => h.amountPaise)),
      masked: masked(s.accounts[items[0].accountId]),
      items: items.map((h) => ({ ...h, platformName: s.platforms[h.platform].name })),
    };
  });
}

function releaseView(s: AkState, r: Release) {
  return {
    ...r,
    simulation: true,
    destination: masked(s.accounts[r.destinationAccountId]),
    platformName: s.platforms[r.platform].name,
  };
}

export async function riderView(ctx: Ctx, s: Session, runId: string) {
  const run = await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { doc } = await readAk(ctx, runId);
  const sum = summary(doc);
  const offer = earlyReleaseOffer(doc);
  const releases = Object.values(doc.releases).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    runId,
    scene: run.scene,
    scenario: doc.scenario,
    variant: doc.variant,
    clock: doc.clock,
    // `balancePaise` is what has actually landed (credited payouts + confirmed early release); the stage wallet bar reads it
    rider: { ...doc.rider, balancePaise: sum.landedPaise },
    summary: sum,
    payouts: doc.payouts.map((p) => payoutView(doc, p)),
    groups: destinationGroups(doc).map((g) => ({
      ...g,
      masked: g.accountId ? masked(doc.accounts[g.accountId]) : null,
      platformNames: g.platforms.map((p) => doc.platforms[p].name),
      allPlatforms: g.platforms.length === PLATFORM_IDS.length,
    })),
    // every bank credit seen today, with how it was classified (only a full match counts as earnings)
    bankLines: [...doc.bankCredits]
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((c) => {
        const matched = c.matchedPayoutId ? doc.payouts.find((p) => p.id === c.matchedPayoutId) : undefined;
        return {
          ...c,
          masked: masked(doc.accounts[c.accountId]),
          purpose: doc.accounts[c.accountId].purpose,
          matchedPlatformName: matched ? doc.platforms[matched.platform].name : null,
        };
      }),
    history: historyView(doc),
    earlyRelease: offer
      ? {
          ...offer,
          platformName: doc.platforms[offer.platform].name,
          destination: masked(doc.accounts[offer.accountId]),
          others: doc.payouts
            .filter((p) => p.platform !== offer.platform)
            .map((p) => ({
              platform: p.platform,
              platformName: doc.platforms[p.platform].name,
              expectedPaise: p.expectedPaise,
            })),
        }
      : null,
    releases: releases.map((r) => releaseView(doc, r)),
    activeRelease: releases.find((r) => r.status === 'PROCESSING')
      ? releaseView(
          doc,
          releases.find((r) => r.status === 'PROCESSING')!,
        )
      : null,
    identified: doc.identified ?? null,
    feePaise: 0,
    explanation: explain(
      'AK_PAYOUT_STATUS',
      {
        expected: sum.expectedPaise,
        confirmed: sum.confirmedPaise,
        outstanding: sum.outstandingPaise,
        attention: sum.attention.length,
      },
      doc.payouts.map((p) => p.payoutRef),
    ),
  };
}

/* ---------------- tracking actions ---------------- */

/** The rider opens a payout's details. Opening one that needs attention is the measured stopping point. */
export async function openPayout(ctx: Ctx, s: Session, runId: string, payoutId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const out = await tx(ctx.db, async () => {
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const p = findPayout(doc, payoutId);
    const d = displayStatus(doc, p);
    if (needsAttention(d) && !doc.identified) {
      doc.identified = {
        payoutId,
        at: nowIso(),
        outstandingPaise: summary(doc).outstandingPaise,
      };
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, RIDER, 'OUTSTANDING_PAYOUT_IDENTIFIED', {
        payoutId,
        display: d,
        destination: p.destination.status,
      });
    }
    if (needsAttention(d) && doc.scenario === 'morning') await stampEndpoint(ctx.db, runId, 'ak-normal');
    return { display: d };
  });
  return out;
}

/** "Check payout status": asks the (synthetic) platform. A passed window is a reason to ask, never a failure verdict. */
export async function checkPayoutStatus(ctx: Ctx, s: Session, runId: string, payoutId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const out = await tx(ctx.db, async () => {
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const p = findPayout(doc, payoutId);
    const check = platformStatusCheck(doc, p);
    p.lastCheck = { at: doc.clock.now, ...check };
    p.updates.push({
      at: doc.clock.now,
      kind: 'STATUS_CHECK',
      note: check.note,
    });
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, RIDER, 'PAYOUT_STATUS_CHECKED', {
      payoutId,
      result: check.result,
    });
    return { check, payout: payoutView(doc, p) };
  });
  ctx.hub.notify(runId, M);
  return out;
}

/** "Check again with <platform>": re-reads the destination the platform has registered (source of truth). */
export async function refreshDestination(ctx: Ctx, s: Session, runId: string, payoutId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const out = await tx(ctx.db, async () => {
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const p = findPayout(doc, payoutId);
    refreshFromPlatform(doc, p.platform);
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, RIDER, 'PAYOUT_DESTINATION_REFRESHED', {
      platform: p.platform,
      status: doc.platforms[p.platform].registration.status,
    });
    return { payout: payoutView(doc, findPayout(doc, payoutId)) };
  });
  ctx.hub.notify(runId, M);
  return out;
}

/** Applies a platform or bank event exactly once: the database claim on the event id comes first, inside the same transaction. */
export async function applyAkEvent(ctx: Ctx, runId: string, ev: AkEvent, actor: string) {
  const out = await tx(ctx.db, async () => {
    const st = await readAk(ctx, runId);
    if (!(await claimProviderEvent(ctx.db, runId, ev.id, ev.type)))
      return {
        applied: false,
        duplicate: true,
        note: 'Duplicate event ignored',
      };
    const res = applyEvent(st.doc, ev);
    await writeState(ctx.db, runId, M, st.version, st.doc);
    await logEvent(ctx.db, runId, actor, `AK_${ev.type}`, {
      eventId: ev.id,
      applied: res.applied,
      payoutId: res.payoutId ?? null,
      note: res.note,
    });
    return res;
  });
  ctx.hub.notify(runId, M);
  return out;
}

/** Presenter controls (synthetic platform and bank events). Each has a fixed event id, so sending it twice is a duplicate. */
export const AK_INJECTS: Record<string, { actor: string; event: AkEvent }> = {
  'cg-credit-confirmed': {
    actor: 'mock-platform:cg',
    event: {
      id: 'EVT-CG-CREDIT-01',
      type: 'CREDIT_CONFIRMED',
      payoutId: 'PO-CG-1130',
      transferRef: 'UTR-CG-3011-7781',
      accountId: 'A',
      amountPaise: 60000,
    },
  },
  'cg-bank-record': {
    actor: 'mock-bank:A',
    event: {
      id: 'EVT-BANKA-CG-01',
      type: 'BANK_CREDIT',
      credit: {
        id: 'BC-A-0002',
        accountId: 'A',
        amountPaise: 60000,
        ref: 'UTR-CG-3011-7781',
        narration: 'IMPS CG PARTNER PAYOUT UTR-CG-3011-7781',
      },
    },
  },
  'loan-credit-bank-b': {
    actor: 'mock-bank:B',
    event: {
      id: 'EVT-BANKB-LOAN-01',
      type: 'BANK_CREDIT',
      credit: {
        id: 'BC-B-0002',
        accountId: 'B',
        amountPaise: 60000,
        ref: 'LOAN-DISB-2291-T2',
        narration: 'LOAN DISBURSAL LN-2291 TRANCHE 2',
      },
    },
  },
  'xyz-dest-missing': {
    actor: 'mock-platform:xyz',
    event: {
      id: 'EVT-XYZ-DEST-MISSING',
      type: 'DESTINATION_UPDATE',
      platform: 'xyz',
      status: 'MISSING',
    },
  },
  'xyz-bank-change-pending': {
    actor: 'mock-platform:xyz',
    event: {
      id: 'EVT-XYZ-DEST-PENDING',
      type: 'DESTINATION_UPDATE',
      platform: 'xyz',
      status: 'CHANGE_PENDING',
      pendingAccountId: 'C',
    },
  },
  'xyz-registered-bank-c': {
    actor: 'mock-platform:xyz',
    event: {
      id: 'EVT-XYZ-DEST-C',
      type: 'DESTINATION_UPDATE',
      platform: 'xyz',
      status: 'VERIFIED',
      accountId: 'C',
    },
  },
  'xyz-dest-confirmed': {
    actor: 'mock-platform:xyz',
    event: {
      id: 'EVT-XYZ-DEST-A',
      type: 'DESTINATION_UPDATE',
      platform: 'xyz',
      status: 'VERIFIED',
      accountId: 'A',
    },
  },
  'xyz-sent': {
    actor: 'mock-platform:xyz',
    event: {
      id: 'EVT-XYZ-SENT-01',
      type: 'PAYOUT_SENT',
      payoutId: 'PO-XYZ-1130',
      transferRef: 'UTR-XYZ-3011-0907',
    },
  },
};
export const AK_INJECT_KEYS = Object.keys(AK_INJECTS);

export async function injectAk(ctx: Ctx, runId: string, action: string) {
  const inj = AK_INJECTS[action];
  if (!inj) throw new AppError('BAD_REQUEST', 400, 'That control does not apply to this scene.');
  return applyAkEvent(ctx, runId, inj.event, inj.actor);
}

/* ---------------- optional early release ("Need money tonight?") ---------------- */

export async function createReleaseQuote(ctx: Ctx, s: Session, runId: string, body: { amountPaise?: unknown; platform?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const amount = body.amountPaise;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) throw new AppError('AMOUNT_INVALID', 422, 'Enter a whole rupee amount.');
  return await tx(ctx.db, async () => {
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const platform = (typeof body.platform === 'string' ? body.platform : earlyReleaseOffer(doc)?.platform) as PlatformId | undefined;
    if (!platform || !PLATFORM_IDS.includes(platform)) throw new AppError('EARLY_RELEASE_UNAVAILABLE', 422, 'No platform offers an early release right now.');
    if (Object.values(doc.releases).some((r) => r.status === 'PROCESSING')) {
      throw new AppError('RELEASE_IN_PROGRESS', 409, 'A release is already being processed. Check its status first.', true);
    }
    const offer = validateReleaseAmount(doc, platform, amount);
    const p = findPayout(doc, offer.payoutId);
    const totalBefore = summary(doc).expectedPaise;
    for (const q of Object.values(doc.quotes)) if (q.status === 'OPEN') q.status = 'EXPIRED';
    doc.seq.quote += 1;
    const now = Date.now();
    const q: ReleaseQuote = {
      id: `RQ-${String(doc.seq.quote).padStart(3, '0')}`,
      platform,
      payoutId: p.id,
      payoutVersion: p.version,
      amountPaise: amount,
      feePaise: 0,
      maxPaise: offer.maxPaise,
      destinationAccountId: offer.accountId,
      platformTomorrowBeforePaise: p.expectedPaise,
      platformTomorrowAfterPaise: p.expectedPaise - amount,
      totalTomorrowBeforePaise: totalBefore,
      totalTomorrowAfterPaise: totalBefore - amount,
      status: 'OPEN',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + RELEASE_QUOTE_TTL_MS).toISOString(),
    };
    doc.quotes[q.id] = q;
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, RIDER, 'EARLY_RELEASE_QUOTED', {
      quoteId: q.id,
      platform,
      amountPaise: amount,
      payoutVersion: q.payoutVersion,
    });
    return {
      quote: {
        ...q,
        platformName: doc.platforms[platform].name,
        destination: masked(doc.accounts[offer.accountId]),
      },
      others: doc.payouts
        .filter((x) => x.platform !== platform)
        .map((x) => ({
          platform: x.platform,
          platformName: doc.platforms[x.platform].name,
          expectedPaise: x.expectedPaise,
        })),
    };
  });
}

export async function confirmRelease(ctx: Ctx, s: Session, runId: string, body: Record<string, unknown>) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const { quoteId, payoutVersion, idempotencyKey, confirmation } = body;
  if (typeof quoteId !== 'string' || typeof payoutVersion !== 'number' || !validKey(idempotencyKey) || confirmation !== 'approve') {
    throw new AppError('BAD_REQUEST', 400, 'Review the release and confirm again.');
  }
  const payload = { quoteId, payoutVersion, confirmation };
  const created = await tx(ctx.db, async () => {
    const replay = await findCommand(ctx.db, runId, 'ak.release', idempotencyKey, payload);
    if (replay) return { id: replay, replayed: true };
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const q = doc.quotes[quoteId];
    if (!q) throw new AppError('QUOTE_NOT_FOUND', 404, 'Review the release again.');
    const p = findPayout(doc, q.payoutId);
    if (q.status !== 'OPEN' || q.payoutVersion !== payoutVersion || p.version !== q.payoutVersion || Date.parse(q.expiresAt) <= Date.now()) {
      throw new AppError('QUOTE_STALE', 409, 'Your payout changed. Review the updated amount.', true);
    }
    // re-check at the moment of confirmation: platform still offers it, destination still verified, within the limit
    validateReleaseAmount(doc, q.platform, q.amountPaise);
    if (p.destination.accountId !== q.destinationAccountId) throw new AppError('QUOTE_STALE', 409, 'The payout account changed. Review again.', true);
    doc.seq.release += 1;
    const r: Release = {
      id: `REL-${String(doc.seq.release).padStart(3, '0')}`,
      quoteId: q.id,
      platform: q.platform,
      payoutId: q.payoutId,
      amountPaise: q.amountPaise,
      feePaise: 0,
      destinationAccountId: q.destinationAccountId,
      status: 'PROCESSING',
      providerRef: `MOCKPAY-${runId}-${doc.seq.release}`,
      createdAt: nowIso(),
    };
    q.status = 'USED';
    doc.releases[r.id] = r;
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'ak.release', idempotencyKey, RIDER, payload, r.id);
    await logEvent(ctx.db, runId, RIDER, 'EARLY_RELEASE_APPROVED', {
      releaseId: r.id,
      platform: r.platform,
      amountPaise: r.amountPaise,
    });
    return { id: r.id, replayed: false };
  });
  ctx.hub.notify(runId, M);
  if (!created.replayed) await processRelease(ctx, runId, created.id);
  return {
    replayed: created.replayed,
    release: await current(ctx, runId, created.id),
  };
}

async function current(ctx: Ctx, runId: string, id: string) {
  const doc = (await readAk(ctx, runId)).doc;
  return releaseView(doc, doc.releases[id]);
}

async function processRelease(ctx: Ctx, runId: string, id: string) {
  const r = (await readAk(ctx, runId)).doc.releases[id];
  if (r.status !== 'PROCESSING' || !r.providerRef) return;
  let outcome: string;
  let amount = r.amountPaise;
  try {
    const res = await ctx.rail.submit({
      runId,
      rail: 'MOCK_PAYOUT',
      providerRef: r.providerRef,
      amountPaise: r.amountPaise,
    });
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
    const st = await readAk(ctx, runId);
    const doc = st.doc;
    const r = doc.releases[id];
    if (r.status !== 'PROCESSING' || !r.providerRef) return;
    if (!(await claimProviderEvent(ctx.db, runId, r.providerRef, outcome))) return; // applied once
    if (outcome === 'FAILED' || amount !== r.amountPaise) {
      r.status = 'FAILED';
      r.failureCode = outcome === 'FAILED' ? 'PROVIDER_DECLINED' : 'AMOUNT_MISMATCH';
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, 'mock-payout', 'EARLY_RELEASE_FAILED_NOTHING_DEDUCTED', { releaseId: id });
      return;
    }
    // the deduction from tomorrow's payout happens here, after confirmation, exactly once
    applyEarlyRelease(doc, r);
    doc.seq.receipt += 1;
    r.receiptId = `PW-AK-${String(doc.seq.receipt).padStart(3, '0')}`;
    r.status = 'CONFIRMED';
    r.confirmedAt = nowIso();
    const p = findPayout(doc, r.payoutId);
    r.platformTomorrowAfterPaise = p.expectedPaise;
    r.totalTomorrowAfterPaise = summary(doc).expectedPaise;
    await writeState(ctx.db, runId, M, st.version, doc);
    await insertReceipt(ctx.db, runId, r.receiptId, M, r.id, r.amountPaise, {
      receiptId: r.receiptId,
      rider: doc.rider.name,
      platform: doc.platforms[r.platform].name,
      amountPaise: r.amountPaise,
      feePaise: 0,
      destination: masked(doc.accounts[r.destinationAccountId]),
      platformTomorrowAfterPaise: r.platformTomorrowAfterPaise,
      totalTomorrowAfterPaise: r.totalTomorrowAfterPaise,
      confirmedAt: r.confirmedAt,
      simulation: true,
    });
    await logEvent(ctx.db, runId, 'mock-payout', 'EARLY_RELEASE_CONFIRMED', {
      releaseId: id,
      receiptId: r.receiptId,
      amountPaise: r.amountPaise,
      platformTomorrowAfterPaise: r.platformTomorrowAfterPaise,
      totalTomorrowAfterPaise: r.totalTomorrowAfterPaise,
    });
    await stampEndpoint(ctx.db, runId, 'ak-reversed');
  });
  ctx.hub.notify(runId, M);
}

export async function getRelease(ctx: Ctx, s: Session, runId: string, id: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, RIDER);
  const r = (await readAk(ctx, runId)).doc.releases[id];
  if (!r) throw new AppError('NOT_FOUND', 404, 'Release not found.');
  if (r.status === 'PROCESSING' && r.providerRef) {
    const res = await ctx.rail.query(runId, r.providerRef);
    if (!res) await processRelease(ctx, runId, id);
    else await applyRailResult(ctx, runId, id, res.outcome, res.amountPaise);
  }
  return { release: await current(ctx, runId, id) };
}
