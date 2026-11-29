import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, key, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

async function setup() {
  const p = await presenterWithStage(t.base);
  const runId = p.runId('bakipay');
  const refs = Object.fromEntries(p.run('bakipay').checkouts.map((x: Any) => [x.customerId, x.ref]));
  return { ...p, bakiRun: runId, refs };
}

async function quoteAndPay(c: Client, runId: string, ref: string, choice: string, amountPaise?: number) {
  const q = await c.post<Any>(`/runs/${runId}/bakipay/quotes`, { checkoutRef: ref, choice, amountPaise });
  expect(q.status, JSON.stringify(q.body)).toBe(201);
  const conf = await c.post<Any>(`/runs/${runId}/bakipay/payments/confirm`, {
    quoteId: q.body.quote.id,
    quoteVersion: q.body.quote.quoteVersion,
    idempotencyKey: key(),
    confirmation: 'approve',
  });
  return { q: q.body.quote, conf };
}

describe('BakiPay API', () => {
  it('BK-01 combined checkout confirms ₹1,240 once and customer + merchant see the same receipt', async () => {
    const { c, bakiRun, refs } = await setup();
    const view = await c.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(view.body.ledger.openCurrentPaise).toBe(30000);
    expect(view.body.ledger.openOldPaise).toBe(94000);
    const { q, conf } = await quoteAndPay(c, bakiRun, refs.ramesh, 'FULL');
    expect(q.amountPaise).toBe(124000);
    expect(q.allocations).toEqual([
      { kind: 'CURRENT_BILL', amountPaise: 30000 },
      { kind: 'OLD_DUES', amountPaise: 94000 },
    ]);
    expect(conf.status).toBe(201);
    expect(conf.body.payment.status).toBe('CONFIRMED');
    const receiptId = conf.body.payment.receiptId;
    expect(receiptId).toBe('DEMO-BK-001');
    const after = await c.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(after.body.ledger.openOldPaise).toBe(0);
    const m = await c.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(m.body.receipts[0].receiptId).toBe(receiptId);
    expect(m.body.receipts[0].amountPaise).toBe(124000);
    expect(m.body.summary.collectedTodayPaise).toBe(124000);
    const r = await c.get<Any>(`/runs/${bakiRun}/receipts/${receiptId}`);
    expect(r.body.receipt.amountPaise).toBe(124000);
  });

  it('BK-02 today only pays ₹300 and keeps ₹940', async () => {
    const { c, bakiRun, refs } = await setup();
    const { conf } = await quoteAndPay(c, bakiRun, refs.ramesh, 'TODAY');
    expect(conf.body.payment.amountPaise).toBe(30000);
    const after = await c.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(after.body.ledger.openOldPaise).toBe(94000);
    expect(after.body.ledger.openCurrentPaise).toBe(0);
  });

  it('BK-03/04 Sunita reports ₹500 cash (Tuesday) → shop confirms → ₹500 payment; merchant totals ₹1,740 / ₹1,260 / ₹480', async () => {
    const { c, bakiRun, refs } = await setup();
    await quoteAndPay(c, bakiRun, refs.ramesh, 'FULL');
    const d = await c.post<Any>(`/runs/${bakiRun}/bakipay/cash-reports`, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40', note: 'Paid cash at the counter', idempotencyKey: key('cash') });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.report.status).toBe('PENDING');
    // while it waits: no full / partial; today-only still available
    const blocked = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.sunita, choice: 'FULL' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('CASH_PENDING');
    const today = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.sunita, choice: 'TODAY' });
    expect(today.body.quote.amountPaise).toBe(18000);
    // the shop confirms
    const rev = await c.post<Any>(`/runs/${bakiRun}/bakipay/cash-reports/${d.body.report.id}/decision`, { decision: 'confirm', idempotencyKey: key('dec') });
    expect(rev.body.report.oldAfterPaise).toBe(65000);
    expect(rev.body.report.receiptId).toBe(d.body.report.id);
    // the old today-only quote is now stale
    const stale = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, {
      quoteId: today.body.quote.id,
      quoteVersion: today.body.quote.quoteVersion,
      idempotencyKey: key(),
      confirmation: 'approve',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('QUOTE_STALE');
    const { q, conf } = await quoteAndPay(c, bakiRun, refs.sunita, 'PARTIAL', 50000);
    expect(q.allocations).toEqual([
      { kind: 'CURRENT_BILL', amountPaise: 18000 },
      { kind: 'OLD_DUES', amountPaise: 32000 },
    ]);
    expect(conf.body.payment.status).toBe('CONFIRMED');
    const after = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(after.body.ledger.openOldPaise).toBe(33000);
    const m = await c.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(m.body.summary).toMatchObject({
      collectedTodayPaise: 174000,
      oldDuesRecoveredPaise: 126000,
      todaysPurchasesPaidPaise: 48000,
      cashConfirmedPaise: 50000,
      receiptCount: 2,
    });
    expect(m.body.merchant.balancePaise).toBe(174000);
  });

  it('a declined cash report keeps its history and releases the held balance', async () => {
    const { c, bakiRun, refs } = await setup();
    const d = await c.post<Any>(`/runs/${bakiRun}/bakipay/cash-reports`, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40', idempotencyKey: key('cash') });
    const noReason = await c.post<Any>(`/runs/${bakiRun}/bakipay/cash-reports/${d.body.report.id}/decision`, { decision: 'decline', idempotencyKey: key('dec') });
    expect(noReason.status).toBe(422);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const rej = await c.post<Any>(`/runs/${bakiRun}/bakipay/cash-reports/${d.body.report.id}/decision`, { decision: 'decline', reason: 'No cash entry that day', idempotencyKey: key('dec') });
    expect(rej.body.report.status).toBe('DECLINED');
    const v = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(v.body.ledger.openOldPaise).toBe(115000);
    expect(v.body.cash.reports[0].lastReason).toBe('No cash entry that day');
    expect(v.body.balance.cashAwaitingPaise).toBe(0);
    expect(v.body.options.full.available).toBe(true);
  });

  it('BK-05 ₹2,000 flows normally; ₹2,001 waits for merchant approval of the exact quote', async () => {
    const { c, bakiRun, refs } = await setup();
    const a = await quoteAndPay(c, bakiRun, refs.anil, 'FULL');
    expect(a.q.amountPaise).toBe(200000);
    expect(a.q.requiresMerchantApproval).toBe(false);
    expect(a.conf.body.payment.status).toBe('CONFIRMED');
    const k = await quoteAndPay(c, bakiRun, refs.kavita, 'FULL');
    expect(k.q.requiresMerchantApproval).toBe(true);
    expect(k.conf.status).toBe(202);
    expect(k.conf.body.payment.status).toBe('AWAITING_MERCHANT');
    const pid = k.conf.body.payment.id;
    const m = await c.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(m.body.approvals.map((x: Any) => x.id)).toContain(pid);
    // a customer-only session cannot approve
    const stranger = new Client(t.base);
    await stranger.post('/demo/session/persona', { checkoutRef: refs.kavita });
    const denied = await stranger.post<Any>(`/runs/${bakiRun}/bakipay/payments/${pid}/merchant-review`, { decision: 'approve' });
    expect(denied.status).toBe(403);
    const ok = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/${pid}/merchant-review`, { decision: 'approve' });
    expect(ok.body.payment.status).toBe('CONFIRMED');
    const again = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/${pid}/merchant-review`, { decision: 'approve' });
    expect(again.status).toBe(409);
  });

  it('BK-06 replaying the same key returns the same payment and a single receipt; a changed payload is a conflict', async () => {
    const { c, bakiRun, refs } = await setup();
    const q = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' });
    const body = { quoteId: q.body.quote.id, quoteVersion: q.body.quote.quoteVersion, idempotencyKey: key(), confirmation: 'approve' };
    const [a, b] = await Promise.all([c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, body), c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, body)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 201]);
    expect(a.body.payment.id).toBe(b.body.payment.id);
    const r3 = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, body);
    expect(r3.status).toBe(200);
    expect(r3.body.payment.receiptId).toBe('DEMO-BK-001');
    const conflict = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, { ...body, quoteVersion: body.quoteVersion + 5 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    // a fresh key on the used quote cannot collect twice
    const second = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, { ...body, idempotencyKey: key() });
    expect(second.status).toBe(409);
    const m = await c.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(m.body.summary.receiptCount).toBe(1);
    expect(m.body.summary.collectedTodayPaise).toBe(124000);
    const receipts = (await t.ctx.db.get('SELECT COUNT(*) AS n FROM receipts WHERE run_id = ?', bakiRun)) as { n: number };
    expect(receipts.n).toBe(1);
  });

  it('BK-06 stale quote after the shop edits the ledger needs a fresh review', async () => {
    const { c, bakiRun, refs } = await setup();
    const q = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' });
    await c.post(`/demo/runs/${bakiRun}/inject`, { action: 'ramesh-balance-change' });
    const res = await c.post<Any>(`/runs/${bakiRun}/bakipay/payments/confirm`, {
      quoteId: q.body.quote.id,
      quoteVersion: q.body.quote.quoteVersion,
      idempotencyKey: key(),
      confirmation: 'approve',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('QUOTE_STALE');
    expect(res.body.error.message).toBe('This balance changed. Review the updated amount.');
    const fresh = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' });
    expect(fresh.body.quote.amountPaise).toBe(129000);
  });

  it('BK-06 timeout → "checking" → safe refresh resolves once; decline leaves the ledger untouched', async () => {
    const { c, bakiRun, refs } = await setup();
    await c.post(`/demo/runs/${bakiRun}/provider`, { nextOutcome: 'TIMEOUT_THEN_SUCCESS' });
    const { conf } = await quoteAndPay(c, bakiRun, refs.ramesh, 'FULL');
    expect(conf.status).toBe(202);
    expect(conf.body.payment.status).toBe('PROCESSING');
    const pid = conf.body.payment.id;
    // no new quote while processing
    const blocked = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'TODAY' });
    expect(blocked.body.error.code).toBe('PAYMENT_IN_PROGRESS');
    const [g1, g2] = await Promise.all([c.get<Any>(`/runs/${bakiRun}/bakipay/payments/${pid}`), c.get<Any>(`/runs/${bakiRun}/bakipay/payments/${pid}`)]);
    expect(g1.body.payment.status).toBe('CONFIRMED');
    expect(g2.body.payment.receiptId).toBe(g1.body.payment.receiptId);
    const m = await c.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(m.body.summary.collectedTodayPaise).toBe(124000);

    await c.post(`/demo/runs/${bakiRun}/provider`, { nextOutcome: 'DECLINE' });
    const declined = await quoteAndPay(c, bakiRun, refs.sunita, 'TODAY');
    expect(declined.conf.body.payment.status).toBe('FAILED');
    const sv = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(sv.body.ledger.openCurrentPaise).toBe(18000);
    const retry = await quoteAndPay(c, bakiRun, refs.sunita, 'TODAY');
    expect(retry.conf.body.payment.status).toBe('CONFIRMED');
  });

  it('BK-07 a shared or anonymous scan sees no balances; a wrong persona cannot quote', async () => {
    const { bakiRun, refs } = await setup();
    const anon = new Client(t.base);
    const v = await anon.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(v.status).toBe(200);
    expect(v.body.personaRequired).toBe(true);
    expect(v.body.ledger).toBeUndefined();
    expect(JSON.stringify(v.body)).not.toMatch(/94000|Atta|ledger/);
    const q = await anon.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' });
    expect(q.status).toBe(403);
    // Sunita's session cannot see or pay Ramesh's dues
    await anon.post('/demo/session/persona', { checkoutRef: refs.sunita });
    const cross = await anon.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(cross.body.personaRequired).toBe(true);
    const crossQ = await anon.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'TODAY' });
    expect(crossQ.status).toBe(403);
    const merchant = await anon.get<Any>(`/runs/${bakiRun}/bakipay/merchant`);
    expect(merchant.status).toBe(403);
  });

  it('rejects partial below today and overpayment server-side', async () => {
    const { c, bakiRun, refs } = await setup();
    const low = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'PARTIAL', amountPaise: 20000 });
    expect(low.body.error.code).toBe('PARTIAL_BELOW_TODAY');
    const high = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'PARTIAL', amountPaise: 999900 });
    expect(high.body.error.code).toBe('OVERPAYMENT');
    const neg = await c.post<Any>(`/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'PARTIAL', amountPaise: -100 });
    expect(neg.status).toBe(422);
  });

  it('blocks cross-site writes without the demo header', async () => {
    const { c, bakiRun, refs } = await setup();
    const res = await c.req<Any>('POST', `/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' }, { 'x-pw-demo': '0' });
    expect(res.status).toBe(403);
    const res2 = await c.req<Any>('POST', `/runs/${bakiRun}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' }, { origin: 'http://evil.example' });
    expect(res2.status).toBe(403);
  });
});
