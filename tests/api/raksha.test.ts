import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

/** Runs a JOD scene up to the demo e-verification. Returns the case id. */
async function toVerified(c: Client, run: string, mismatch: boolean, stopBeforeVerification = false) {
  const created = await c.post<Any>(`/runs/${run}/jod/cases`, { fy: '2025-26' });
  const caseId = created.body.taxCase.id;
  await c.post(`/runs/${run}/jod/cases/${caseId}/import`, { sampleSet: 'complete' });
  const confirm = async (field: string, value: unknown) => {
    const v = await c.get<Any>(`/runs/${run}/jod`);
    return c.post<Any>(`/runs/${run}/jod/cases/${caseId}/confirmations`, { field, value, caseVersion: v.body.taxCase.version });
  };
  await confirm('rowsConfirmed', true);
  await confirm('incentive', 'SEPARATE');
  if (mismatch) await confirm('ackUnmatched', true);
  const d = await c.post<Any>(`/runs/${run}/jod/cases/${caseId}/draft`);
  const draftVersion = d.body.taxCase.draft.version;
  await c.post(`/runs/${run}/jod/cases/${caseId}/draft/approve`, { draftVersion });
  const sub = await c.post<Any>(`/runs/${run}/jod/cases/${caseId}/demo-submission`, { draftVersion });
  if (!stopBeforeVerification) {
    await c.post(`/runs/${run}/jod/cases/${caseId}/demo-verification`, { demoCode: sub.body.taxCase.submission.demoCode });
  }
  return caseId as string;
}

describe('Raksha (refund becomes cover, demo insurer)', () => {
  it('normal: offer is ₹10 lakh for ₹999 with ₹2,961 to the bank; refused before verification; confirm is idempotent', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-normal');
    const caseId = await toVerified(p.c, run, false, true);
    const early = await p.c.get<Any>(`/runs/${run}/jod`);
    expect(early.body.rakshaOffer).toBeNull();
    const refused = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, { confirm: true });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('VERIFICATION_REQUIRED');

    const v0 = await p.c.get<Any>(`/runs/${run}/jod`);
    await p.c.post(`/runs/${run}/jod/cases/${caseId}/demo-verification`, { demoCode: v0.body.taxCase.submission.demoCode });
    const v = await p.c.get<Any>(`/runs/${run}/jod`);
    expect(v.body.rakshaOffer).toMatchObject({
      plan: '10L',
      coverPaise: 100000000,
      premiumPaise: 99900,
      toBankPaise: 296100,
      estimatePaise: 396000,
      upgradeQueued: null,
      nominee: { name: 'Ammi', relation: 'mother', phoneMasked: '+91 XXXXX•••21' },
    });
    const noConfirm = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, {});
    expect(noConfirm.status).toBe(400);
    const a = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, { confirm: true });
    expect(a.status).toBe(200);
    expect(a.body.raksha).toMatchObject({ plan: '10L', premiumPaise: 99900, toBankPaise: 296100 });
    expect(a.body.rakshaOffer).toBeNull();
    const firstAt = a.body.raksha.at;
    const b = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, { confirm: true });
    expect(b.status).toBe(200);
    expect(b.body.raksha.at).toBe(firstAt);
    // a cover never touches any demo balance
    const ak = await p.c.get<Any>(`/runs/${p.runId('ak-normal')}/aajkikamai`);
    expect(ak.body.summary.expectedPaise).toBe(234000); // JOD never touches AajKiKamai money
  });

  it('exception: matched ₹1,560 → ₹5 lakh for ₹499, ₹1,061 to the bank, upgrade to ₹10 lakh queued (₹500 more, ₹1,900 more to bank)', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-mismatch');
    const caseId = await toVerified(p.c, run, true);
    const v = await p.c.get<Any>(`/runs/${run}/jod`);
    expect(v.body.rakshaOffer).toMatchObject({
      plan: '5L',
      coverPaise: 50000000,
      premiumPaise: 49900,
      toBankPaise: 106100,
      estimatePaise: 156000,
      upgradeQueued: { coverPaise: 100000000, extraPremiumPaise: 50000, extraToBankPaise: 190000, trigger: 'when the ₹2,400 is confirmed and claimed' },
    });
    const off = v.body.rakshaOffer;
    expect(off.toBankPaise + off.upgradeQueued.extraToBankPaise).toBe(296100);
    const r = await p.c.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, { confirm: true });
    expect(r.body.raksha.plan).toBe('5L');
    expect(r.body.raksha.upgradeQueued.extraPremiumPaise).toBe(50000);
  });

  it('a session without the rider persona cannot record a cover', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('jod-normal');
    const caseId = await toVerified(p.c, run, false);
    const stranger = new Client(t.base);
    const res = await stranger.post<Any>(`/runs/${run}/jod/cases/${caseId}/raksha`, { confirm: true });
    expect(res.status).toBe(403);
  });
});
