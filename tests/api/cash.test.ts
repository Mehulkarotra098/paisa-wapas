import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, key, presenterWithStage, startServer, type Any, type TestServer } from './helpers';

/** BakiPay two-sided cash confirmation: the customer (or a cashier) reports cash, the shop confirms or disputes. */
let t: TestServer;
beforeAll(async () => {
  t = await startServer();
});
afterAll(async () => {
  await t.close();
});

async function setup(base = t.base) {
  const p = await presenterWithStage(base);
  const run = p.runId('bakipay');
  const refs: Record<string, string> = Object.fromEntries(p.run('bakipay').checkouts.map((x: Any) => [x.customerId, x.ref]));
  return { ...p, run, refs };
}
const report = (c: Client, run: string, body: Record<string, unknown>) => c.post<Any>(`/runs/${run}/bakipay/cash-reports`, { idempotencyKey: key('cash'), ...body });
const decide = (c: Client, run: string, id: string, body: Record<string, unknown>) =>
  c.post<Any>(`/runs/${run}/bakipay/cash-reports/${id}/decision`, { idempotencyKey: key('dec'), ...body });
const clock = (c: Client, run: string, step: '31m' | '2h' | '1d') => c.post<Any>(`/demo/runs/${run}/inject`, { action: `cash-clock-${step}` });
const IST = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (am|pm) IST$/;

describe('BakiPay cash reports', () => {
  it('customer reports cash → shop is notified and queued → confirm applies once and the reference becomes the receipt', async () => {
    const { c, run, refs } = await setup();
    const pv = await c.post<Any>(`/runs/${run}/bakipay/cash-reports/preview`, { checkoutRef: refs.ramesh, amountPaise: 30000 });
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.handoverSource).toBe('SERVER_TIME');
    expect(pv.body.allocations).toEqual([{ kind: 'CURRENT_BILL', amountPaise: 30000 }]);
    expect(pv.body.leftIfConfirmedPaise).toBe(94000);
    expect(pv.body.submittedBy).toMatchObject({ role: 'customer', name: 'Ramesh' });

    const k = key('cash');
    const r = await report(c, run, { checkoutRef: refs.ramesh, amountPaise: 30000, idempotencyKey: k });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const rep = r.body.report;
    expect(rep).toMatchObject({ id: 'DEMO-CASH-001', status: 'PENDING', amountPaise: 30000, handoverSource: 'SERVER_TIME', submittedBy: { role: 'customer', name: 'Ramesh' } });
    expect(Math.abs(Date.parse(rep.handoverAt) - Date.parse(rep.submittedAt))).toBeLessThan(2000);
    expect(rep.handoverLabel).toMatch(IST);
    expect(rep.submittedLabel).toMatch(IST);
    expect(rep.decidedAt).toBeUndefined();
    const again = await report(c, run, { checkoutRef: refs.ramesh, amountPaise: 30000, idempotencyKey: k });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ replayed: true, report: { id: rep.id } });

    // waiting cash: Due now unchanged, shown separately; today's bill is held so it can't be paid twice
    const co = await c.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(co.body.balance).toMatchObject({ dueNowPaise: 124000, cashAwaitingPaise: 30000, leftIfConfirmedPaise: 94000 });
    expect(co.body.cash.waiting[0].id).toBe(rep.id);
    expect(co.body.options.today.available).toBe(false);
    expect(co.body.options.full.available).toBe(false);
    const m = await c.get<Any>(`/runs/${run}/bakipay/merchant`);
    expect(m.body.cashQueue.map((x: Any) => x.id)).toEqual([rep.id]);
    expect(m.body.notifications[0]).toMatchObject({ kind: 'CASH_REPORTED', reportId: rep.id, by: 'Ramesh' });
    expect(m.body.customers.find((x: Any) => x.id === 'ramesh').balance).toEqual(co.body.balance);
    expect(m.body.summary).toMatchObject({ cashAwaitingPaise: 30000, cashAwaitingCount: 1, collectedTodayPaise: 0 });

    const kd = key('dec');
    const conf = await decide(c, run, rep.id, { decision: 'confirm', idempotencyKey: kd });
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    expect(conf.body.report).toMatchObject({ status: 'CONFIRMED', receiptId: rep.id, handoverAt: rep.handoverAt, submittedAt: rep.submittedAt });
    expect(conf.body.report.decidedLabel).toMatch(IST);
    expect(conf.body.report.decisions[0].by).toMatchObject({ role: 'merchant', name: 'Mr Sharma (owner)' });
    const replay = await decide(c, run, rep.id, { decision: 'confirm', idempotencyKey: kd });
    expect(replay.body.replayed).toBe(true);
    const second = await decide(c, run, rep.id, { decision: 'confirm' });
    expect(second.body.alreadyConfirmed).toBe(true);
    const n = (await t.ctx.db.get('SELECT COUNT(*) AS n FROM receipts WHERE run_id = ? AND id = ?', run, rep.id)) as { n: number };
    expect(n.n).toBe(1);
    const receipt = await c.get<Any>(`/runs/${run}/receipts/${rep.id}`);
    expect(receipt.body.receipt).toMatchObject({ method: 'CASH', amountPaise: 30000, customer: 'Ramesh' });

    const after = await c.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(after.body.ledger).toMatchObject({ openCurrentPaise: 0, openOldPaise: 94000 });
    expect(after.body.balance).toMatchObject({ dueNowPaise: 94000, cashAwaitingPaise: 0 });
    expect(after.body.notifications[0]).toMatchObject({ kind: 'CASH_CONFIRMED', reportId: rep.id });
    const m2 = await c.get<Any>(`/runs/${run}/bakipay/merchant`);
    expect(m2.body.summary).toMatchObject({ collectedTodayPaise: 0, cashConfirmedPaise: 30000, cashAwaitingPaise: 0 });
    expect(m2.body.merchant.balancePaise).toBe(0); // cash never enters the UPI balance
    expect(m2.body.cashQueue).toEqual([]);
    expect(m2.body.cashHistory[0].id).toBe(rep.id);
  });

  it('dispute needs a reason, keeps the report in the review queue and stops reminders; a final decline releases the hold', async () => {
    const { c, run, refs } = await setup();
    const r = (await report(c, run, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40' })).body.report;
    expect(r.handoverSource).toBe('ENTERED');
    expect(r.handoverLabel).toBe('Tue, 24 Nov 2026, 6:40 pm IST');
    expect(r.items.map((i: Any) => [i.itemId, i.amountPaise])).toEqual([
      ['S-OLD-1', 45000],
      ['S-OLD-2', 5000],
    ]);
    const noReason = await decide(c, run, r.id, { decision: 'dispute' });
    expect(noReason.status).toBe(422);
    const d = await decide(c, run, r.id, { decision: 'dispute', reason: "No cash entry in Tuesday's book" });
    expect(d.body.report).toMatchObject({ status: 'DISPUTED', lastReason: "No cash entry in Tuesday's book" });
    await clock(c, run, '1d');
    const m = await c.get<Any>(`/runs/${run}/bakipay/merchant`);
    const q = m.body.cashQueue.find((x: Any) => x.id === r.id);
    expect(q.status).toBe('DISPUTED');
    expect(q.reminders).toEqual([]);
    const co = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(co.body.balance).toMatchObject({ dueNowPaise: 133000, cashAwaitingPaise: 50000 });
    expect(co.body.notifications[0]).toMatchObject({ kind: 'CASH_DISPUTED', by: 'Mr Sharma (owner)' });
    const dec = await decide(c, run, r.id, { decision: 'decline', reason: 'Checked again: not received' });
    expect(dec.body.report.status).toBe('DECLINED');
    const after = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(after.body.balance).toMatchObject({ dueNowPaise: 133000, cashAwaitingPaise: 0 });
    expect(after.body.options.full.available).toBe(true);
    const late = await decide(c, run, r.id, { decision: 'confirm' });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('ALREADY_REVIEWED');
  });

  it('cashier: the same handover finds the existing report; a cashier can confirm a customer report but not their own', async () => {
    const { c, run, refs } = await setup();
    const r = (await report(c, run, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40' })).body.report;
    const dup = await report(c, run, { as: 'cashier', customerId: 'sunita', amountPaise: 50000, handoverAt: '2026-11-24T19:00' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'MATCHING_REPORT', details: { reportId: r.id, submittedBy: 'Sunita' } });
    const view = await c.get<Any>(`/runs/${run}/bakipay/cashier`);
    expect(view.body.queue.find((x: Any) => x.id === r.id).canConfirm).toBe(true);
    const ok = await decide(c, run, r.id, { decision: 'confirm', as: 'cashier' });
    expect(ok.body.report.decisions[0].by).toMatchObject({ role: 'cashier', name: 'Raju (cashier)' });
    const sunita = await c.get<Any>(`/checkouts/${refs.sunita}`);
    expect(sunita.body.notifications[0]).toMatchObject({ kind: 'CASH_CONFIRMED', by: 'Raju (cashier)' });
    expect(sunita.body.ledger.openOldPaise).toBe(65000);

    const own = await report(c, run, { as: 'cashier', customerId: 'anil', amountPaise: 20000 });
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    expect(own.body.report.submittedBy).toMatchObject({ role: 'cashier', name: 'Raju (cashier)' });
    const anil = await c.get<Any>(`/checkouts/${refs.anil}`);
    expect(anil.body.notifications[0]).toMatchObject({ kind: 'CASH_RECORDED_BY_STAFF', by: 'Raju (cashier)' });
    const self = await decide(c, run, own.body.report.id, { decision: 'confirm', as: 'cashier' });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('SAME_PERSON');
    const cashierDispute = await decide(c, run, own.body.report.id, { decision: 'dispute', reason: 'x', as: 'cashier' });
    expect(cashierDispute.body.error.code).toBe('OWNER_ONLY');
    const owner = await decide(c, run, own.body.report.id, { decision: 'confirm' });
    expect(owner.body.report.status).toBe('CONFIRMED');
    // a customer can't act as the cashier
    const stranger = new Client(t.base);
    const nope = await report(stranger, run, { as: 'cashier', customerId: 'anil', amountPaise: 10000 });
    expect(nope.status).toBe(403);
  });

  it('validates the handover time and what the cash can clear', async () => {
    const { c, run, refs } = await setup();
    const future = await report(c, run, { checkoutRef: refs.ramesh, amountPaise: 10000, handoverAt: '2030-01-01T10:00' });
    expect(future.body.error.code).toBe('HANDOVER_IN_FUTURE');
    const bad = await report(c, run, { checkoutRef: refs.ramesh, amountPaise: 10000, handoverAt: 'last Tuesday' });
    expect(bad.body.error.code).toBe('HANDOVER_INVALID');
    // Tuesday's cash can't clear Sunday's bill: Sunita owed ₹1,150 then
    const big = await report(c, run, { checkoutRef: refs.sunita, amountPaise: 133000, handoverAt: '2026-11-24T18:40' });
    expect(big.body.error).toMatchObject({ code: 'CASH_TOO_LARGE', details: { maxPaise: 115000 } });
    const frac = await report(c, run, { checkoutRef: refs.sunita, amountPaise: 12345 });
    expect(frac.body.error.code).toBe('AMOUNT_INVALID');
  });

  it('one server balance everywhere: checkout, merchant dashboard and cashier screen agree', async () => {
    const { c, run, refs } = await setup();
    await report(c, run, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40' });
    await report(c, run, { as: 'cashier', customerId: 'kavita', amountPaise: 40100 });
    const m = await c.get<Any>(`/runs/${run}/bakipay/merchant`);
    const cv = await c.get<Any>(`/runs/${run}/bakipay/cashier`);
    for (const id of ['ramesh', 'sunita', 'anil', 'kavita', 'amit']) {
      const co = await c.get<Any>(`/checkouts/${refs[id]}`);
      const fromMerchant = m.body.customers.find((x: Any) => x.id === id).balance;
      const fromCashier = cv.body.customers.find((x: Any) => x.id === id).balance;
      expect(fromMerchant, id).toEqual(co.body.balance);
      expect(fromCashier, id).toEqual(co.body.balance);
      expect(co.body.balance.dueNowPaise).toBe(co.body.ledger.totalPaise);
    }
  });
});

describe('BakiPay customer book', () => {
  it('32 customers: server-side search, filter chips, sort and totals; the morning totals are untouched', async () => {
    const { c, run, refs } = await setup();
    const all = (await c.get<Any>(`/runs/${run}/bakipay/customers`)).body;
    expect(all.book.customers).toBe(32);
    expect(all.counts).toMatchObject({ all: 32, owes: 25, paid: 7, stopped: 4, cash: 0 });
    expect(all.rows.reduce((n: number, r: Any) => n + r.balance.dueNowPaise, 0)).toBe(all.book.dueNowPaise);
    expect(all.book.todayPaise).toBe(30000 + 18000 + 20000 + 40100 + 15000); // only the five scripted customers have a bill today
    expect(all.rows[0].balance.dueNowPaise).toBeGreaterThanOrEqual(all.rows[1].balance.dueNowPaise);
    for (const r of all.rows) expect(r.phone).toMatch(/^\+91 XXXXX X\d{4}$/);
    const stopped = (await c.get<Any>(`/runs/${run}/bakipay/customers?filter=stopped&sort=name`)).body;
    expect(stopped.rows.map((r: Any) => r.name)).toEqual(['Amit', 'Imtiaz Ansari', 'Rekha Jadhav', 'Vikram Rathod']);
    const search = (await c.get<Any>(`/runs/${run}/bakipay/customers?q=sun`)).body;
    expect(search.rows.map((r: Any) => r.name).sort()).toEqual(['Sunil Yadav', 'Sunita']);
    const byPhone = (await c.get<Any>(`/runs/${run}/bakipay/customers?q=0021`)).body;
    expect(byPhone.rows.map((r: Any) => r.id)).toEqual(['sunita']);
    await report(c, run, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40' });
    const cash = (await c.get<Any>(`/runs/${run}/bakipay/customers?filter=cash`)).body;
    expect(cash.rows.map((r: Any) => r.id)).toEqual(['sunita']);
    expect(cash.shown).toMatchObject({ count: 1, dueNowPaise: 133000, cashAwaitingPaise: 50000 });
    const m = (await c.get<Any>(`/runs/${run}/bakipay/merchant`)).body;
    expect(m.summary).toMatchObject({ collectedTodayPaise: 0, oldDuesRecoveredPaise: 0, todaysPurchasesPaidPaise: 0, receiptCount: 0 });
  });

  it('customer detail: ledger lines, payments, cash reports and a plain-text statement', async () => {
    const { c, run, refs } = await setup();
    await report(c, run, { checkoutRef: refs.sunita, amountPaise: 50000, handoverAt: '2026-11-24T18:40' });
    const d = (await c.get<Any>(`/runs/${run}/bakipay/customers/sunita`)).body;
    expect(d.customer).toMatchObject({ name: 'Sunita', phone: '+91 XXXXX X0021', payerType: 'PARTS' });
    expect(d.balance).toMatchObject({ dueNowPaise: 133000, cashAwaitingPaise: 50000 });
    expect(d.lines.map((l: Any) => l.label)).toEqual(["Today's bill", 'Tel (cooking oil)', 'Dal', 'Atta']);
    expect(d.cashReports[0].id).toBe('DEMO-CASH-001');
    expect(d.statement.text).toContain('Sharma General Store · statement for Sunita (+91 XXXXX X0021)');
    expect(d.statement.text).toContain('Due now: ₹1,330');
    expect(d.statement.text).toContain('Cash awaiting confirmation: ₹500');
    expect(d.statement.text).toContain('Test mode · no real money moved');
    const other = (await c.get<Any>(`/runs/${run}/bakipay/customers/joseph`)).body;
    expect(other.lines.every((l: Any) => l.kind === 'OLD')).toBe(true);
    expect((await c.get<Any>(`/runs/${run}/bakipay/customers/nobody`)).status).toBe(404);
    expect((await new Client(t.base).get<Any>(`/runs/${run}/bakipay/customers`)).status).toBe(403);
  });
});

describe('BakiPay QR scan from a fresh phone', () => {
  it('no cookie: the checkout link shows only the shop until the customer confirms the bill is theirs, then pays and sees the receipt', async () => {
    const { refs, run } = await setup();
    const phone = new Client(t.base);
    const gate = await phone.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(gate.status).toBe(200);
    expect(gate.body).toMatchObject({ personaRequired: true, merchant: { name: 'Sharma General Store' }, personaOption: { name: 'Ramesh' } });
    expect(gate.body.ledger).toBeUndefined();
    expect(gate.body.balance).toBeUndefined();
    expect(phone.cookie).toMatch(/^pw_sid=sid-/);
    const g = await phone.post<Any>('/demo/session/persona', { checkoutRef: refs.ramesh });
    expect(g.body).toMatchObject({ runId: run, persona: 'customer:ramesh' });
    const view = await phone.get<Any>(`/checkouts/${refs.ramesh}`);
    expect(view.body).toMatchObject({ personaRequired: false, balance: { dueNowPaise: 124000 } });
    const q = await phone.post<Any>(`/runs/${run}/bakipay/quotes`, { checkoutRef: refs.ramesh, choice: 'FULL' });
    const conf = await phone.post<Any>(`/runs/${run}/bakipay/payments/confirm`, { quoteId: q.body.quote.id, quoteVersion: q.body.quote.quoteVersion, idempotencyKey: key('phone'), confirmation: 'approve' });
    expect(conf.body.payment).toMatchObject({ status: 'CONFIRMED', amountPaise: 124000 });
    const receipt = await phone.get<Any>(`/runs/${run}/receipts/${conf.body.payment.receiptId}`);
    expect(receipt.body.receipt.amountPaise).toBe(124000);
    // the customer phone gets nothing beyond its own bill
    expect((await phone.get<Any>(`/runs/${run}/bakipay/merchant`)).status).toBe(403);
    expect((await phone.get<Any>(`/checkouts/${refs.sunita}`)).body.personaRequired).toBe(true);
  });
});

describe('BakiPay cash reminders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pw-cash-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('sends 30 min, 2 h, then daily reminders once each, across refreshes and a server restart, and stops after confirmation', async () => {
    const file = join(dir, 'restart.db');
    const a = await startServer({ dbPath: file });
    const { c, run, refs } = await setup(a.base);
    const r = (await report(c, run, { checkoutRef: refs.ramesh, amountPaise: 30000 })).body.report;
    const reminders = async (cl: Client) => (await cl.get<Any>(`/runs/${run}/bakipay/merchant`)).body.cashQueue.find((x: Any) => x.id === r.id).reminders as Any[];
    const reminderNotices = async (cl: Client) => ((await cl.get<Any>(`/runs/${run}/bakipay/merchant`)).body.notifications as Any[]).filter((n) => n.kind === 'CASH_REMINDER');
    expect(await reminders(c)).toEqual([]);
    await clock(c, run, '31m');
    expect((await reminders(c)).map((x) => x.index)).toEqual([0]);
    expect((await reminders(c)).map((x) => x.index)).toEqual([0]); // refresh: nothing new
    await clock(c, run, '2h');
    expect((await reminders(c)).map((x) => x.index)).toEqual([0, 1]);
    await a.close();

    // restart: a new server on the same database file
    const b = await startServer({ dbPath: file });
    const c2 = new Client(b.base);
    c2.cookie = c.cookie;
    expect((await reminders(c2)).map((x) => x.index)).toEqual([0, 1]);
    await clock(c2, run, '1d');
    expect((await reminders(c2)).map((x) => x.index)).toEqual([0, 1, 2]);
    expect((await reminders(c2)).map((x) => x.index)).toEqual([0, 1, 2]);
    expect((await reminderNotices(c2)).map((n) => n.reminderIndex).sort()).toEqual([0, 1, 2]);
    const q = (await c2.get<Any>(`/runs/${run}/bakipay/merchant`)).body.cashQueue[0];
    expect(q.remindersSent).toBe(3);
    expect(q.nextReminderLabel).toMatch(/IST$/);
    await decide(c2, run, r.id, { decision: 'confirm' });
    await clock(c2, run, '1d');
    const done = (await c2.get<Any>(`/runs/${run}/bakipay/merchant`)).body.cashHistory.find((x: Any) => x.id === r.id);
    expect(done.reminders.map((x: Any) => x.index)).toEqual([0, 1, 2]);
    expect(done.nextReminderLabel).toBeNull();
    await b.close();
  });
});
