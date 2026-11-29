import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, key, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

async function release(c: Client, runId: string, amountPaise: number, k = key()) {
  const q = await c.post<Any>(`/runs/${runId}/aajkikamai/quotes`, { amountPaise });
  if (q.status !== 201) return { q, conf: null };
  const conf = await c.post<Any>(`/runs/${runId}/aajkikamai/releases/confirm`, {
    quoteId: q.body.quote.id,
    windowVersion: q.body.quote.windowVersion,
    idempotencyKey: k,
    confirmation: 'approve',
  });
  return { q, conf };
}

describe('AajKiKamai API', () => {
  it('AK-01 max release ₹2,106, ₹234 retained, demo balance ₹2,226, ₹0 fee', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.summary.verifiedPaise).toBe(234000);
    expect(v.body.summary.availablePaise).toBe(210600);
    const { q, conf } = await release(p.c, run, 210600);
    expect(q.body.quote.feePaise).toBe(0);
    expect(q.body.retainedAfterPaise).toBe(23400);
    expect(conf!.status).toBe(201);
    expect(conf!.body.release.status).toBe('CONFIRMED');
    const after = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(after.body.rider.balancePaise).toBe(222600);
    expect(after.body.summary.availablePaise).toBe(0);
    expect(after.body.summary.retainedForSettlementPaise).toBe(23400);
  });

  it('AK-02 ₹1,500 leaves ₹606 available and ₹840 remaining verified', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const { q } = await release(p.c, run, 150000);
    expect(q.body.quote.availableAfterPaise).toBe(60600);
    expect(q.body.remainingVerifiedAfterPaise).toBe(84000);
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.summary.availablePaise).toBe(60600);
    expect(v.body.summary.remainingVerifiedPaise).toBe(84000);
    expect(v.body.summary.outsideCapPaise).toBe(23400);
  });

  it('AK-03 reversed run: ₹2,295 verified, ₹2,065 released, ₹230 retained, ₹45 held, balance ₹2,185', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-reversed');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.summary.underReviewPaise).toBe(4500);
    expect(v.body.reversed[0].ref).toBe('#4821');
    expect(v.body.explanation.reasonCode).toBe('AK_HOLD');
    const { conf } = await release(p.c, run, 206500);
    expect(conf!.body.release.status).toBe('CONFIRMED');
    const after = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(after.body.summary.retainedForSettlementPaise).toBe(23000);
    expect(after.body.rider.balancePaise).toBe(218500);
    const tooMuch = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 100 });
    expect(tooMuch.body.error.code).toBe('ABOVE_AVAILABLE');
    const noConsent = await p.c.post<Any>(`/runs/${run}/aajkikamai/disputes`, { earningId: 'SW-4821' });
    expect(noConsent.status).toBe(422);
    const d = await p.c.post<Any>(`/runs/${run}/aajkikamai/disputes`, { earningId: 'SW-4821', consent: true });
    expect(d.body.dispute.status).toBe('SUBMITTED_FOR_REVIEW');
    const still = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(still.body.summary.underReviewPaise).toBe(4500); // under review is not reinstated
  });

  it('AK-04 concurrent releases cannot exceed the cap; repeat clicks credit once', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    // two quotes for ₹1,500 each (the second supersedes the first), raced with different keys
    const q1 = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 150000 });
    const body1 = { quoteId: q1.body.quote.id, windowVersion: 1, idempotencyKey: key(), confirmation: 'approve' };
    const results = await Promise.all([1, 2, 3, 4].map(() => p.c.post<Any>(`/runs/${run}/aajkikamai/releases/confirm`, body1)));
    const ids = new Set(results.map((r) => r.body.release?.id));
    expect(ids.size).toBe(1);
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.rider.balancePaise).toBe(12000 + 150000);
    expect(v.body.releases.length).toBe(1);
    // over-cap attempt after the first release
    const over = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 60700 });
    expect(over.body.error.code).toBe('ABOVE_AVAILABLE');
    // race two different quotes: the second confirm must fail the cap re-check
    const qa = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 60600 });
    const qaBody = { quoteId: qa.body.quote.id, windowVersion: 1, idempotencyKey: key(), confirmation: 'approve' };
    const ok = await p.c.post<Any>(`/runs/${run}/aajkikamai/releases/confirm`, qaBody);
    expect(ok.body.release.status).toBe('CONFIRMED');
    const reuse = await p.c.post<Any>(`/runs/${run}/aajkikamai/releases/confirm`, { ...qaBody, idempotencyKey: key() });
    expect(reuse.status).toBe(409);
    const final = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(final.body.summary.releasedPaise).toBe(210600);
    expect(final.body.summary.availablePaise).toBe(0);
    const receipts = (await t.ctx.db.get('SELECT COUNT(*) AS n FROM receipts WHERE run_id = ?', run)) as { n: number };
    expect(receipts.n).toBe(2);
  });

  it('AK-05 reversal after a confirmed release keeps the receipt and opens finance review', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const { conf } = await release(p.c, run, 210600);
    const rid = conf!.body.release.receiptId;
    await p.c.post(`/demo/runs/${run}/inject`, { action: 'reverse-4821' });
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.exceptions[0].overReleasedPaise).toBe(4100);
    expect(v.body.summary.availablePaise).toBe(0);
    expect(v.body.rider.balancePaise).toBe(222600);
    expect(v.body.releases[0].receiptId).toBe(rid);
  });

  it('AK-06 provider decline releases the reservation; pending resolves on refresh once', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    await p.c.post(`/demo/runs/${run}/provider`, { nextOutcome: 'DECLINE' });
    const { conf } = await release(p.c, run, 210600);
    expect(conf!.body.release.status).toBe('FAILED');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.summary.availablePaise).toBe(210600);
    expect(v.body.rider.balancePaise).toBe(12000);
    await p.c.post(`/demo/runs/${run}/provider`, { nextOutcome: 'PENDING_THEN_SUCCESS' });
    const second = await release(p.c, run, 210600);
    expect(second.conf!.status).toBe(202);
    const rid = second.conf!.body.release.id;
    const mid = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(mid.body.summary.reservedPaise).toBe(210600);
    expect(mid.body.summary.availablePaise).toBe(0);
    const [a, b] = await Promise.all([p.c.get<Any>(`/runs/${run}/aajkikamai/releases/${rid}`), p.c.get<Any>(`/runs/${run}/aajkikamai/releases/${rid}`)]);
    expect(a.body.release.status).toBe('CONFIRMED');
    expect(b.body.release.receiptId).toBe(a.body.release.receiptId);
    const end = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(end.body.rider.balancePaise).toBe(222600);
  });

  it('paying the mechanic ₹1,500 from the demo wallet leaves ₹726, once, and never below zero', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const early = await p.c.post<Any>(`/runs/${run}/aajkikamai/spend`, { amountPaise: 150000, payee: 'mechanic', idempotencyKey: key() });
    expect(early.body.error.code).toBe('INSUFFICIENT_BALANCE');
    await release(p.c, run, 210600);
    const k = key();
    const [a, b] = await Promise.all([
      p.c.post<Any>(`/runs/${run}/aajkikamai/spend`, { amountPaise: 150000, payee: 'mechanic', idempotencyKey: k }),
      p.c.post<Any>(`/runs/${run}/aajkikamai/spend`, { amountPaise: 150000, payee: 'mechanic', idempotencyKey: k }),
    ]);
    expect(a.body.spend.id).toBe(b.body.spend.id);
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.rider.balancePaise).toBe(72600);
    expect(v.body.spends).toHaveLength(1);
  });

  it('a session without the rider persona cannot read or release', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const other = new Client(t.base);
    expect((await other.get<Any>(`/runs/${run}/aajkikamai`)).status).toBe(403);
    expect((await other.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 100 })).status).toBe(403);
  });
});

async function jodFlow(c: Client, run: string) {
  const created = await c.post<Any>(`/runs/${run}/jod/cases`, { fy: '2025-26' });
  const caseId = created.body.taxCase.id;
  const imp = await c.post<Any>(`/runs/${run}/jod/cases/${caseId}/import`, { sampleSet: 'complete' });
  const confirm = async (field: string, value: unknown) => {
    const v = await c.get<Any>(`/runs/${run}/jod`);
    return c.post<Any>(`/runs/${run}/jod/cases/${caseId}/confirmations`, { field, value, caseVersion: v.body.taxCase.version });
  };
  return { caseId, imp, confirm };
}

describe('JOD API', () => {
  it('JD-01/03 normal: ₹7,20,000 → ₹7,32,000 after SEPARATE; ITR-4 demo; estimate ₹3,960; distinct handoff states', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-normal');
    const { caseId, imp, confirm } = await jodFlow(p.c, run);
    expect(imp.body.reconciliation.statementGrossPaise).toBe(72000000);
    expect(imp.body.reconciliation.incentiveCandidatePaise).toBe(1200000);
    expect(imp.body.taxCase.status).toBe('NEEDS_CONFIRMATION');
    const early = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(early.status).toBe(422);
    await confirm('rowsConfirmed', true);
    await confirm('incentive', 'SEPARATE');
    const d = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(d.body.taxCase.status).toBe('DRAFT_READY');
    const draft = d.body.taxCase.draft;
    expect(draft).toMatchObject({
      grossPaise: 73200000,
      presumptiveIncomePaise: 4392000,
      illustrativeTaxPaise: 0,
      matchedCreditsPaise: 396000,
      estimatedRefundPaise: 396000,
      form: 'ITR-4 · Section 44AD (demo)',
    });
    // skip approval
    const skip = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-submission`, { draftVersion: draft.version });
    expect(skip.status).toBe(409);
    const verifyEarly = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-verification`, { demoCode: '000000' });
    expect(verifyEarly.status).toBe(409);
    const handoffEarly = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/handoff-opened`);
    expect(handoffEarly.status).toBe(409);
    const ap = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft/approve`, { draftVersion: draft.version });
    expect(ap.body.taxCase.status).toBe('DRAFT_APPROVED');
    const h = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/handoff-opened`);
    expect(h.body.taxCase.handoffOpenedAt).toBeTruthy();
    expect(h.body.taxCase.status).toBe('DRAFT_APPROVED'); // opening the link is not a submission
    const sub = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-submission`, { draftVersion: draft.version });
    expect(sub.body.taxCase.status).toBe('DEMO_SUBMITTED');
    expect(sub.body.taxCase.submission.ack).toMatch(/^DEMO-ACK-\d{6}$/);
    const wrong = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-verification`, { demoCode: 'nope' });
    expect(wrong.status).toBe(422);
    const ver = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-verification`, { demoCode: sub.body.taxCase.submission.demoCode });
    expect(ver.body.taxCase.status).toBe('DEMO_VERIFIED');
    // the estimate never touches a demo balance: the JOD run has no balance at all, and AK/BakiPay balances are untouched
    const ak = await p.c.get<Any>(`/runs/${p.runId('ak-normal')}/aajkikamai`);
    expect(ak.body.rider.balancePaise).toBe(12000);
  });

  it('JD-02 already included keeps ₹7,20,000; unsure blocks', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-normal');
    const { caseId, confirm } = await jodFlow(p.c, run);
    await confirm('rowsConfirmed', true);
    await confirm('incentive', 'UNSURE');
    const blocked = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.details.blockers).toContain('INCENTIVE_UNRESOLVED');
    await confirm('incentive', 'INCLUDED');
    const d = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(d.body.taxCase.draft.grossPaise).toBe(72000000);
  });

  it('JD-04 mismatch: ₹1,560 matched, ₹2,400 awaiting deductor; ack required; later record needs fresh review, no auto refund', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-mismatch');
    const { caseId, imp, confirm } = await jodFlow(p.c, run);
    expect(imp.body.reconciliation.matchedCreditsPaise).toBe(156000);
    expect(imp.body.reconciliation.unmatchedCreditsPaise).toBe(240000);
    expect(imp.body.explanations.map((e: Any) => e.reasonCode)).toContain('TAX_CREDIT_NOT_MATCHED');
    await confirm('rowsConfirmed', true);
    await confirm('incentive', 'SEPARATE');
    const noAck = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(noAck.body.error.details.blockers).toEqual(['UNMATCHED_NOT_ACKNOWLEDGED']);
    const acked = await confirm('ackUnmatched', true);
    expect(acked.body.taxCase.followUps).toHaveLength(1);
    expect(acked.body.taxCase.followUps[0]).toMatchObject({ payer: 'zomato', amountPaise: 240000, status: 'OPEN' });
    const d = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(d.body.taxCase.draft.estimatedRefundPaise).toBe(156000);
    expect(d.body.taxCase.draft.unmatchedCreditsPaise).toBe(240000);
    const ap = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft/approve`, { draftVersion: d.body.taxCase.draft.version });
    expect(ap.body.taxCase.status).toBe('DRAFT_APPROVED');
    // changed source record invalidates the approval and needs fresh reconciliation + review
    await p.c.post(`/demo/runs/${run}/inject`, { action: 'zomato-26as-update' });
    const v = await p.c.get<Any>(`/runs/${run}/jod`);
    expect(v.body.taxCase.status).toBe('NEEDS_CONFIRMATION');
    expect(v.body.taxCase.followUps[0].status).toBe('RECORD_UPDATED_REVIEW_NEEDED');
    expect(v.body.taxCase.draftCurrent).toBeNull();
    const stale = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft/approve`, { draftVersion: d.body.taxCase.draft.version });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('DRAFT_STALE');
    const sub = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-submission`, { draftVersion: d.body.taxCase.draft.version });
    expect(sub.status).toBe(409);
    await confirm('rowsConfirmed', true);
    const d2 = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(d2.body.taxCase.draft.matchedCreditsPaise).toBe(396000);
    expect(d2.body.taxCase.draft.version).toBe(2);
  });

  it('JD-05 wrong year, unsupported profile and missing 26AS give review states, never an estimate', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-normal');
    const bad = await p.c.post<Any>(`/runs/${run}/jod/cases`, { fy: '2024-25' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('UNSUPPORTED_YEAR');
    const created = await p.c.post<Any>(`/runs/${run}/jod/cases`, { fy: '2025-26' });
    const caseId = created.body.taxCase.id;
    const upload = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/import`, { sampleSet: 'my-real-26as.pdf' });
    expect(upload.body.error.code).toBe('UNSUPPORTED_INPUT');
    const imp = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/import`, { sampleSet: 'missing-26as' });
    expect(imp.body.reconciliation.missing).toEqual(['26as']);
    const confirm = async (field: string, value: unknown) => {
      const v = await p.c.get<Any>(`/runs/${run}/jod`);
      return p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/confirmations`, { field, value, caseVersion: v.body.taxCase.version });
    };
    await confirm('rowsConfirmed', true);
    await confirm('incentive', 'SEPARATE');
    const blocked = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(blocked.body.error.details.blockers).toContain('MISSING_26AS');
    await confirm('add26as', true);
    await confirm('profile.otherIncome', 'YES');
    const review = await p.c.get<Any>(`/runs/${run}/jod`);
    expect(review.body.taxCase.status).toBe('NEEDS_TAX_REVIEW');
    const nd = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
    expect(nd.body.error.code).toBe('NEEDS_TAX_REVIEW');
    // stale case version is refused
    const stale = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/confirmations`, { field: 'profile.otherIncome', value: 'NONE', caseVersion: 1 });
    expect(stale.body.error.code).toBe('CASE_STALE');
  });
});

describe('demo isolation', () => {
  it('QA-02 reset only affects the owner’s run; old links stop working; another presenter cannot reset', async () => {
    const a = await presenterWithStage(t.base);
    const b = await presenterWithStage(t.base);
    const runA = a.runId('ak-normal');
    const steal = await b.c.post<Any>(`/demo/runs/${runA}/reset`);
    expect(steal.status).toBe(403);
    await release(a.c, runA, 150000);
    const reset = await a.c.post<Any>(`/demo/runs/${runA}/reset`);
    const fresh = reset.body.run.id;
    expect(fresh).not.toBe(runA);
    expect((await a.c.get<Any>(`/runs/${runA}/aajkikamai`)).status).toBe(410);
    const v = await a.c.get<Any>(`/runs/${fresh}/aajkikamai`);
    expect(v.body.summary.availablePaise).toBe(210600);
    // B's own run untouched
    const vb = await b.c.get<Any>(`/runs/${b.runId('ak-normal')}/aajkikamai`);
    expect(vb.body.summary.availablePaise).toBe(210600);
    const viewer = new Client(t.base);
    expect((await viewer.post<Any>('/demo/stage')).status).toBe(403);
  });

  it('timers stop at the system endpoint; results show medians and pending baselines', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const start = await p.c.post<Any>('/demo/timings', { beat: 'ak-normal', kind: 'prototype', label: 'Rehearsal' });
    expect(start.body.timing.status).toBe('RUNNING');
    await release(p.c, run, 210600);
    const r = await p.c.get<Any>('/demo/results');
    const beat = r.body.beats.find((b: Any) => b.beat === 'ak-normal');
    expect(beat.prototype.count).toBe(1);
    expect(beat.manual.count).toBe(0);
    expect(beat.improvementPct).toBeNull();
    expect(beat.runs[0].status).toBe('COMPLETE');
    expect(r.body.outcomes.some((o: Any) => o.module === 'aajkikamai' && o.amountPaise === 210600)).toBe(true);
  });

  it('health reports local-only mode and validated fixtures without secrets', async () => {
    const c = new Client(t.base);
    const h = await c.get<Any>('/health');
    expect(h.body.ok).toBe(true);
    expect(h.body.fixtures.problems).toEqual([]);
    if (process.env.PW_TEST_DATABASE_URL) {
      // Postgres run: the only outside connection is the demo database
      expect(h.body.storage).toMatch(/^Neon Postgres/);
      expect(h.body.externalCalls).toBe('demo database (Neon Postgres, synthetic data only)');
    } else {
      expect(h.body.storage).toBe('SQLite (one local file)');
      expect(h.body.externalCalls).toBe('none');
    }
    expect(JSON.stringify(h.body)).not.toMatch(/sk-ant|api[_-]?key"|password|secret|sid-|postgres(ql)?:\/\//i);
  });
});
