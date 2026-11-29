import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, key, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

const inject = (c: Client, runId: string, action: string) => c.post<Any>(`/demo/runs/${runId}/inject`, { action });
const rowOf = (v: Any, platform: string) => v.body.payouts.find((p: Any) => p.platform === platform);

async function release(c: Client, runId: string, amountPaise: number, k = key()) {
  const q = await c.post<Any>(`/runs/${runId}/aajkikamai/quotes`, { platform: 'zomato', amountPaise });
  if (q.status !== 201) return { q, conf: null };
  const conf = await c.post<Any>(`/runs/${runId}/aajkikamai/releases/confirm`, {
    quoteId: q.body.quote.id,
    payoutVersion: q.body.quote.payoutVersion,
    idempotencyKey: k,
    confirmation: 'approve',
  });
  return { q, conf };
}

describe('AajKiKamai API (next-morning payout tracking)', () => {
  it('AK-01 12:05 pm fixture: ₹2,340 expected, ₹1,480 confirmed, ₹860 outstanding; Zomato credited, CG sent, XYZ window passed; all to Bank A ••4821', async () => {
    const p = await presenterWithStage(t.base);
    const v = await p.c.get<Any>(`/runs/${p.runId('ak-normal')}/aajkikamai`);
    expect(v.status).toBe(200);
    expect(v.body.scenario).toBe('morning');
    expect(v.body.clock.label).toBe('Mon 30 Nov · 12:05 pm IST');
    expect(v.body.summary).toMatchObject({ expectedPaise: 234000, confirmedPaise: 148000, outstandingPaise: 86000, sentAwaitingPaise: 60000 });
    expect(v.body.payouts.map((x: Any) => [x.platformName, x.expectedPaise, x.display, x.destination.masked])).toEqual([
      ['Zomato', 148000, 'CREDITED', 'Bank A ••4821'],
      ['CG', 60000, 'SENT', 'Bank A ••4821'],
      ['XYZ', 26000, 'OVERDUE', 'Bank A ••4821'],
    ]);
    expect(rowOf(v, 'zomato')).toMatchObject({ creditEvidence: 'BANK_RECORD_MATCHED', transferRef: 'UTR-ZMT-3011-0042', nextAction: 'NONE' });
    expect(rowOf(v, 'cg')).toMatchObject({ creditEvidence: null, transferRef: 'UTR-CG-3011-7781', nextAction: 'WAIT_CREDIT' });
    expect(rowOf(v, 'xyz')).toMatchObject({ transferRef: null, nextAction: 'CHECK_STATUS', attention: true });
    expect(v.body.payouts.map((x: Any) => x.window.label)).toEqual(['10:00 am–11:00 am IST', '10:00 am–12:00 pm IST', '10:30 am–11:30 am IST']);
    expect(v.body.groups).toHaveLength(1);
    expect(v.body.groups[0]).toMatchObject({ masked: 'Bank A ••4821', allPlatforms: true });
    expect(v.body.earlyRelease).toBeNull();
    expect(v.body.rider.balancePaise).toBe(148000);
    // the deliveries behind each payout, summed by the server, equal the payout exactly
    expect(v.body.payouts.map((x: Any) => [x.trips.length, x.tripsTotalPaise])).toEqual([
      [21, 148000],
      [9, 60000],
      [6, 26000],
    ]);
    expect(v.body.history).toHaveLength(5);
    expect(v.body.history[0]).toMatchObject({ date: '2026-11-29', totalPaise: 220000, masked: 'Bank A ••4821' });
    const noRelease = await p.c.post<Any>(`/runs/${p.runId('ak-normal')}/aajkikamai/quotes`, { platform: 'zomato', amountPaise: 100000 });
    expect(noRelease.body.error.code).toBe('EARLY_RELEASE_UNAVAILABLE');
  });

  it('AK-02 a later CG credit confirmation updates the CG row and the summary exactly once (duplicates and racing repeats ignored)', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const results = await Promise.all([1, 2, 3].map(() => inject(p.c, run, 'cg-credit-confirmed')));
    expect(results.filter((r) => r.body.result.applied).length).toBe(1);
    expect(results.filter((r) => r.body.result.duplicate).length).toBe(2);
    const again = await inject(p.c, run, 'cg-credit-confirmed');
    expect(again.body.result).toMatchObject({ applied: false, duplicate: true });
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'cg')).toMatchObject({ display: 'CREDITED', creditEvidence: 'PLATFORM_CREDIT_CONFIRMATION' });
    expect(rowOf(v, 'zomato').display).toBe('CREDITED');
    expect(rowOf(v, 'xyz').display).toBe('OVERDUE');
    expect(v.body.summary).toMatchObject({ confirmedPaise: 208000, outstandingPaise: 26000 });
    // the bank record of the same transfer arrives later: still counted once
    await inject(p.c, run, 'cg-bank-record');
    const w = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(w.body.summary).toMatchObject({ confirmedPaise: 208000, outstandingPaise: 26000 });
    const events = await p.c.get<Any>(`/demo/runs/${run}/events`);
    expect(events.body.events.filter((e: Any) => e.type === 'AK_CREDIT_CONFIRMED')).toHaveLength(1);
  });

  it('AK-03 a ₹600 loan credit into Bank B never counts as gig earnings, even though CG is also ₹600', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const before = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    // the 12:05 statement already has a ₹600 UPI credit with no payout reference and a ₹600 loan credit in Bank B
    expect(before.body.bankLines.map((c: Any) => [c.masked, c.amountPaise, c.classification, c.matchedPlatformName])).toEqual([
      ['Bank A ••4821', 148000, 'EARNINGS_MATCHED', 'Zomato'],
      ['Bank A ••4821', 60000, 'UNMATCHED', null],
      ['Bank B ••7730', 60000, 'NOT_EARNINGS_LOAN', null],
    ]);
    expect(rowOf(before, 'cg').display).toBe('SENT');
    await inject(p.c, run, 'loan-credit-bank-b');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'cg').display).toBe('SENT');
    expect(v.body.summary).toMatchObject({ confirmedPaise: 148000, outstandingPaise: 86000 });
    expect(v.body.bankLines).toHaveLength(4);
    expect(v.body.bankLines[3]).toMatchObject({ masked: 'Bank B ••7730', amountPaise: 60000, classification: 'NOT_EARNINGS_LOAN', purpose: 'LOAN' });
    expect(v.body.rider.balancePaise).toBe(148000);
  });

  it('AK-04 missing destination and pending bank change: "unconfirmed", settings route, refresh when the platform confirms; a different account gets its own group', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    await inject(p.c, run, 'xyz-dest-missing');
    let v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'xyz')).toMatchObject({ display: 'UNCONFIRMED', nextAction: 'OPEN_SETTINGS', settingsPath: 'XYZ driver app → Earnings → Payout account' });
    expect(rowOf(v, 'xyz').destination).toMatchObject({ status: 'MISSING', masked: null });
    expect(v.body.groups.map((g: Any) => g.masked)).toEqual(['Bank A ••4821', null]);
    const still = await p.c.post<Any>(`/runs/${run}/aajkikamai/payouts/PO-XYZ-1130/refresh-destination`);
    expect(still.body.payout.destination.status).toBe('MISSING');
    await inject(p.c, run, 'xyz-bank-change-pending');
    v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'xyz')).toMatchObject({ display: 'UNCONFIRMED' });
    expect(rowOf(v, 'xyz').destination).toMatchObject({ status: 'CHANGE_PENDING', pendingMasked: 'Bank C ••3306' });
    await inject(p.c, run, 'xyz-dest-confirmed');
    v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'xyz')).toMatchObject({ display: 'OVERDUE' });
    expect(rowOf(v, 'xyz').destination.masked).toBe('Bank A ••4821');
    expect(v.body.groups).toHaveLength(1);
    await inject(p.c, run, 'xyz-registered-bank-c');
    v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.groups.map((g: Any) => [g.masked, g.platformNames])).toEqual([
      ['Bank A ••4821', ['Zomato', 'CG']],
      ['Bank C ••3306', ['XYZ']],
    ]);
    expect(v.body.summary.expectedPaise).toBe(234000);
  });

  it('AK-05 an overdue window prompts a status check, not a failure; a later dispatch shows Sent, never Credited', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const chk = await p.c.post<Any>(`/runs/${run}/aajkikamai/payouts/PO-XYZ-1130/check`);
    expect(chk.body.check.result).toBe('PROCESSING');
    expect(chk.body.check.note).toMatch(/not failed/);
    expect(chk.body.payout).toMatchObject({ display: 'OVERDUE', status: 'EXPECTED' });
    await inject(p.c, run, 'xyz-sent');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(rowOf(v, 'xyz')).toMatchObject({ display: 'SENT', transferRef: 'UTR-XYZ-3011-0907' });
    expect(v.body.summary).toMatchObject({ confirmedPaise: 148000, outstandingPaise: 86000 });
  });

  it('AK-06 tonight: confirmed ₹1,000 early release from Zomato → Zomato tomorrow ₹480, CG ₹600, XYZ ₹260, total ₹1,340; applied once', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-reversed');
    const before = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(before.body.scenario).toBe('tonight');
    expect(before.body.earlyRelease).toMatchObject({ platform: 'zomato', maxPaise: 133200, expectedPaise: 148000, destination: 'Bank A ••4821' });
    const q = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { platform: 'zomato', amountPaise: 100000 });
    expect(q.status).toBe(201);
    expect(q.body.quote).toMatchObject({ platformTomorrowBeforePaise: 148000, platformTomorrowAfterPaise: 48000, totalTomorrowBeforePaise: 234000, totalTomorrowAfterPaise: 134000, feePaise: 0 });
    // nothing is deducted by a quote
    expect((await p.c.get<Any>(`/runs/${run}/aajkikamai`)).body.summary.expectedPaise).toBe(234000);
    const body = { quoteId: q.body.quote.id, payoutVersion: q.body.quote.payoutVersion, idempotencyKey: key(), confirmation: 'approve' };
    const confs = await Promise.all([1, 2, 3].map(() => p.c.post<Any>(`/runs/${run}/aajkikamai/releases/confirm`, body)));
    expect(new Set(confs.map((c) => c.body.release.id)).size).toBe(1);
    expect(confs.some((c) => c.body.release.status === 'CONFIRMED')).toBe(true);
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.payouts.map((x: Any) => x.expectedPaise)).toEqual([48000, 60000, 26000]);
    expect(v.body.summary).toMatchObject({ expectedPaise: 134000, earlyReleasedPaise: 100000 });
    expect(v.body.releases).toHaveLength(1);
    expect(v.body.releases[0]).toMatchObject({ receiptId: 'DEMO-AK-001', platformTomorrowAfterPaise: 48000, totalTomorrowAfterPaise: 134000 });
    expect(v.body.earlyRelease).toBeNull();
    const second = await p.c.post<Any>(`/runs/${run}/aajkikamai/quotes`, { platform: 'zomato', amountPaise: 10000 });
    expect(second.body.error.code).toBe('EARLY_RELEASE_UNAVAILABLE');
    const receipts = (await t.ctx.db.get('SELECT COUNT(*) AS n FROM receipts WHERE run_id = ?', run)) as { n: number };
    expect(receipts.n).toBe(1);
    const over = await release(p.c, p.runId('ak-reversed'), 133300);
    expect(over.q.status).toBe(422);
  });

  it('AK-07 a declined early release deducts nothing; pending resolves once on refresh', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-reversed');
    await p.c.post(`/demo/runs/${run}/provider`, { nextOutcome: 'DECLINE' });
    const { conf } = await release(p.c, run, 100000);
    expect(conf!.body.release.status).toBe('FAILED');
    const v = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(v.body.summary.expectedPaise).toBe(234000);
    expect(v.body.earlyRelease.maxPaise).toBe(133200);
    await p.c.post(`/demo/runs/${run}/provider`, { nextOutcome: 'PENDING_THEN_SUCCESS' });
    const second = await release(p.c, run, 100000);
    expect(second.conf!.status).toBe(202);
    const mid = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(mid.body.summary.expectedPaise).toBe(234000); // only after confirmation
    const rid = second.conf!.body.release.id;
    const [a, b] = await Promise.all([p.c.get<Any>(`/runs/${run}/aajkikamai/releases/${rid}`), p.c.get<Any>(`/runs/${run}/aajkikamai/releases/${rid}`)]);
    expect(a.body.release.status).toBe('CONFIRMED');
    expect(b.body.release.receiptId).toBe(a.body.release.receiptId);
    const end = await p.c.get<Any>(`/runs/${run}/aajkikamai`);
    expect(end.body.summary.expectedPaise).toBe(134000);
  });

  it('a session without the rider persona cannot read, open, check or release; only the presenter can send events', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const other = new Client(t.base);
    expect((await other.get<Any>(`/runs/${run}/aajkikamai`)).status).toBe(403);
    expect((await other.post<Any>(`/runs/${run}/aajkikamai/payouts/PO-XYZ-1130/open`)).status).toBe(403);
    expect((await other.post<Any>(`/runs/${run}/aajkikamai/payouts/PO-XYZ-1130/check`)).status).toBe(403);
    expect((await other.post<Any>(`/runs/${run}/aajkikamai/quotes`, { amountPaise: 100 })).status).toBe(403);
    expect((await inject(other, run, 'cg-credit-confirmed')).status).toBe(403);
    expect((await inject(p.c, run, 'not-a-thing')).status).toBe(400);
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
    expect(ak.body.summary.expectedPaise).toBe(234000); // JOD never touches AajKiKamai money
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
    await inject(a.c, runA, 'cg-credit-confirmed');
    expect((await a.c.get<Any>(`/runs/${runA}/aajkikamai`)).body.summary.confirmedPaise).toBe(208000);
    const reset = await a.c.post<Any>(`/demo/runs/${runA}/reset`);
    const fresh = reset.body.run.id;
    expect(fresh).not.toBe(runA);
    expect((await a.c.get<Any>(`/runs/${runA}/aajkikamai`)).status).toBe(410);
    const v = await a.c.get<Any>(`/runs/${fresh}/aajkikamai`);
    expect(v.body.summary.confirmedPaise).toBe(148000);
    // the same event id is new in the fresh run
    expect((await inject(a.c, fresh, 'cg-credit-confirmed')).body.result.applied).toBe(true);
    // B's own run untouched
    const vb = await b.c.get<Any>(`/runs/${b.runId('ak-normal')}/aajkikamai`);
    expect(vb.body.summary.confirmedPaise).toBe(148000);
    const viewer = new Client(t.base);
    expect((await viewer.post<Any>('/demo/stage')).status).toBe(403);
  });

  it('timers stop when the rider opens the payout that needs attention; results show the outstanding amount found', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    const start = await p.c.post<Any>('/demo/timings', { beat: 'ak-normal', kind: 'prototype', label: 'Rehearsal' });
    expect(start.body.timing.status).toBe('RUNNING');
    await p.c.post(`/runs/${run}/aajkikamai/payouts/PO-ZOMATO-1130/open`); // credited row: not the stopping point
    let r = await p.c.get<Any>('/demo/results');
    expect(r.body.beats.find((b: Any) => b.beat === 'ak-normal').runs[0].status).toBe('RUNNING');
    await p.c.post(`/runs/${run}/aajkikamai/payouts/PO-XYZ-1130/open`);
    r = await p.c.get<Any>('/demo/results');
    const beat = r.body.beats.find((b: Any) => b.beat === 'ak-normal');
    expect(beat.prototype.count).toBe(1);
    expect(beat.manual.count).toBe(0);
    expect(beat.improvementPct).toBeNull();
    expect(beat.runs[0].status).toBe('COMPLETE');
    expect(r.body.outcomes.some((o: Any) => o.module === 'aajkikamai' && o.scene === 'ak-normal' && o.amountPaise === 86000)).toBe(true);
    // tonight's beat stops at the early-release receipt
    const t2 = await p.c.post<Any>('/demo/timings', { beat: 'ak-reversed', kind: 'prototype', label: 'Rehearsal' });
    expect(t2.body.timing.status).toBe('RUNNING');
    await release(p.c, p.runId('ak-reversed'), 100000);
    r = await p.c.get<Any>('/demo/results');
    expect(r.body.beats.find((b: Any) => b.beat === 'ak-reversed').runs[0].status).toBe('COMPLETE');
    expect(r.body.outcomes.some((o: Any) => o.module === 'aajkikamai' && o.scene === 'ak-reversed' && o.amountPaise === 100000)).toBe(true);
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
