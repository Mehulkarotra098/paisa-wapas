import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, key, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

describe('AI lines endpoint (canned mode, no key)', () => {
  it('returns the canned Hinglish suggestion with code-computed amounts, and the dispute ledger sentence', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('bakipay');
    const refs = Object.fromEntries(p.run('bakipay').checkouts.map((x: Any) => [x.customerId, x.ref]));
    const r = await p.c.post<Any>(`/runs/${run}/ai/line`, { decision: 'baki-suggest', ref: refs.ramesh });
    expect(r.body).toMatchObject({ path: 'canned', reason: 'disabled', line: 'Ramesh ji, aap hamesha poora clear karte ho — ₹1,240 ek saath kar dein?' });
    const s = await p.c.post<Any>(`/runs/${run}/ai/line`, { decision: 'baki-suggest', ref: refs.sunita });
    expect(s.body.line).toBe('₹500 abhi, baaki baad mein?');
    const d = await p.c.post<Any>(`/runs/${run}/bakipay/cash-reports`, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40', idempotencyKey: key('cash') });
    const line = await p.c.post<Any>(`/runs/${run}/ai/line`, { decision: 'baki-dispute', ref: d.body.report.id });
    expect(line.body.line).toBe('12 Nov: atta ₹450, 15 Nov: dal ₹320, 18 Nov: tel ₹380 — total ₹1,150.');
  });

  it('explains the release and the JOD findings with the fixture numbers', async () => {
    const p = await presenterWithStage(t.base);
    const morning = await p.c.post<Any>(`/runs/${p.runId('ak-normal')}/ai/line`, { decision: 'ak-release' });
    expect(morning.body.line).toBe('Zomato ₹1,480 aa gaya. CG ₹600 bheja gaya, bank confirmation baaki. XYZ ₹260 ka time nikal gaya, status check karein.');
    const ak = p.runId('ak-reversed');
    expect((await p.c.post<Any>(`/runs/${ak}/ai/line`, { decision: 'ak-release' })).body.line).toBeNull();
    const q = await p.c.post<Any>(`/runs/${ak}/aajkikamai/quotes`, { platform: 'zomato', amountPaise: 100000 });
    await p.c.post(`/runs/${ak}/aajkikamai/releases/confirm`, { quoteId: q.body.quote.id, payoutVersion: q.body.quote.payoutVersion, idempotencyKey: key(), confirmation: 'approve' });
    const rel = await p.c.post<Any>(`/runs/${ak}/ai/line`, { decision: 'ak-release' });
    expect(rel.body.line).toBe('₹1,000 abhi mil gaye. Kal Zomato se ₹480, kul ₹1,340 aana baaki.');
    const jod = p.runId('jod-mismatch');
    const c = await p.c.post<Any>(`/runs/${jod}/jod/cases`, { fy: '2025-26' });
    await p.c.post(`/runs/${jod}/jod/cases/${c.body.taxCase.id}/import`, { sampleSet: 'complete' });
    const m = await p.c.post<Any>(`/runs/${jod}/ai/line`, { decision: 'jod-match', ref: 'incentive' });
    expect(m.body.line).toBe("Rapido's AIS shows ₹1,32,000 — is this ₹12,000 separate, or already in the total?");
    const u = await p.c.post<Any>(`/runs/${jod}/ai/line`, { decision: 'jod-match', ref: 'unmatched' });
    expect(u.body.line).toBe("₹2,400 unmatched — Zomato hasn't reported it yet. Claiming the verified ₹1,560 now.");
    const pf = await p.c.post<Any>(`/runs/${jod}/ai/line`, { decision: 'jod-preflight' });
    expect(pf.body.line).toBe('PAN–Aadhaar linked. Bank ready for refund. All gold.');
  });

  it('refuses unknown decisions and other personas; health reports canned mode', async () => {
    const p = await presenterWithStage(t.base);
    const run = p.runId('ak-normal');
    expect((await p.c.post<Any>(`/runs/${run}/ai/line`, { decision: 'write-a-poem' })).status).toBe(400);
    const stranger = new Client(t.base);
    expect((await stranger.post<Any>(`/runs/${run}/ai/line`, { decision: 'ak-release' })).status).toBe(403);
    const h = await stranger.get<Any>('/health');
    expect(h.body.ai.path).toBe('canned');
  });
});
