import { AppError } from '../errors.js';
import { claimProviderEvent, insertReceipt, logEvent, nowIso, readState, tx, writeState } from '../db.js';
import { fmtIST, istDate, parseISTLocal } from '../../shared/time.js';
import { findCommand, hasGrant, requireGrant, saveCommand, validKey, type Persona, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun, stampEndpoint } from './demo.js';
import {
  QUOTE_TTL_MS,
  allocate,
  activeCash,
  allocateCash,
  applyAllocations,
  balanceOf,
  cashHeld,
  customerBook,
  ensureShape,
  inFlightPayment,
  isQuoteLive,
  merchantSummary,
  nextReminder,
  openCurrent,
  openOld,
  remindersDue,
  requiresMerchantApproval,
  suggest,
  syncReminders,
  unreservedCustomer,
  MERCHANT_APPROVAL_THRESHOLD_PAISE,
  type Actor,
  type BakiState,
  type BookFilter,
  type BookSort,
  type CashDeciderRole,
  type CashReport,
  type CashSubmitterRole,
  type Choice,
  type Customer,
  type Payment,
  type Quote,
  type ShopNotice,
} from '../domain/bakipay.js';
import { explain } from '../adapters/explain.js';
import { assertPaise, formatINR, rs } from '../../shared/money.js';

const M = 'bakipay';

async function readBaki(ctx: Ctx, runId: string) {
  const st = await readState<BakiState>(ctx.db, runId, M);
  ensureShape(st.doc);
  return st;
}

async function checkoutRow(ctx: Ctx, ref: string) {
  const row = await ctx.db.get('SELECT run_id AS "runId", customer_id AS "customerId" FROM checkout_refs WHERE ref = ?', ref) as
    | { runId: string; customerId: string }
    | undefined;
  if (!row) throw new AppError('CHECKOUT_NOT_FOUND', 404, 'This QR code is not recognised. Ask the shop for a fresh one.');
  return row;
}

function customerPersona(id: string): `customer:${string}` {
  return `customer:${id}`;
}

function paymentView(p: Payment, s: BakiState) {
  return {
    id: p.id,
    customerId: p.customerId,
    customerName: s.customers[p.customerId].name,
    amountPaise: p.amountPaise,
    allocations: p.allocations,
    items: p.items,
    status: p.status,
    receiptId: p.receiptId ?? null,
    failureCode: p.failureCode ?? null,
    merchantDecision: p.merchantDecision ?? null,
    createdAt: p.createdAt,
    confirmedAt: p.confirmedAt ?? null,
    simulation: true,
    merchantName: s.merchant.name,
  };
}

function ledgerView(c: Customer) {
  const items = [...c.items].sort((a, b) => (a.kind === b.kind ? a.date.localeCompare(b.date) || a.seq - b.seq : a.kind === 'CURRENT' ? -1 : 1));
  return {
    ledgerVersion: c.ledgerVersion,
    current: items.filter((i) => i.kind === 'CURRENT'),
    old: items.filter((i) => i.kind === 'OLD'),
    openCurrentPaise: openCurrent(c),
    openOldPaise: openOld(c),
    totalPaise: openCurrent(c) + openOld(c),
  };
}

export async function getCheckout(ctx: Ctx, s: Session, ref: string) {
  const { runId, customerId } = await checkoutRow(ctx, ref);
  await activeRun(ctx.db, runId);
  const granted = hasGrant(s, runId, customerPersona(customerId));
  if (granted) await syncDueReminders(ctx, runId);
  const { doc } = await readBaki(ctx, runId);
  const co = doc.checkouts[ref];
  const c = doc.customers[customerId];
  const base = { runId, checkoutRef: ref, merchant: { name: doc.merchant.name }, invoiceNo: co.invoiceNo, simulation: true };
  if (!granted) {
    // Shared or anonymous scan: merchant and invoice entry state only. No balances.
    return { ...base, personaRequired: true, personaOption: { id: c.id, name: c.name } };
  }
  const held = cashHeld(doc, customerId);
  const free = unreservedCustomer(doc, c);
  const ledger = ledgerView(c);
  const payments = Object.values(doc.payments)
    .filter((p) => p.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const reports = Object.values(doc.cashReports)
    .filter((r) => r.customerId === customerId)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  const waiting = activeCash(doc, customerId);
  const lastConfirmedCash = reports.find((r) => r.status === 'CONFIRMED');
  const active = inFlightPayment(doc, customerId);
  const full = ledger.totalPaise;
  const freeToday = openCurrent(free);
  return {
    ...base,
    personaRequired: false,
    customer: { id: c.id, name: c.name, payerType: c.payerType },
    ledger,
    balance: balanceOf(doc, customerId),
    suggestion: suggest(free, held, Boolean(lastConfirmedCash)),
    cash: {
      waiting: waiting.map((r) => cashView(r, doc)),
      reports: reports.map((r) => cashView(r, doc)),
      lastConfirmed: lastConfirmedCash ? cashView(lastConfirmedCash, doc) : null,
    },
    notifications: doc.notifications
      .filter((n) => n.to === customerPersona(customerId))
      .slice(-6)
      .reverse()
      .map((n) => noticeView(n, doc)),
    serverNow: { iso: nowIso(), label: fmtIST(nowIso()) },
    activePayment: active ? paymentView(active, doc) : null,
    payments: payments.map((p) => paymentView(p, doc)),
    options: {
      today: { available: freeToday > 0, amountPaise: freeToday },
      full: {
        available: !held && full > 0 && ledger.openOldPaise > 0,
        amountPaise: full,
        requiresMerchantApproval: requiresMerchantApproval(full),
      },
      partial: { available: !held && ledger.openOldPaise > 0, minPaise: ledger.openCurrentPaise, maxPaise: full },
      cash: { available: full > 0 && !active },
    },
    thresholdPaise: MERCHANT_APPROVAL_THRESHOLD_PAISE,
    explanation: held
      ? explain('BAKI_DISPUTE_OPEN', { disputed: balanceOf(doc, customerId).cashAwaitingPaise, today: freeToday }, waiting.map((r) => r.id))
      : explain(
          'BAKI_SPLIT',
          { today: ledger.openCurrentPaise, old: ledger.openOldPaise, total: full, lines: ledger.old.filter((i) => i.openPaise > 0).length },
          ledger.old.filter((i) => i.openPaise > 0).map((i) => i.id),
        ),
  };
}

export async function createQuote(ctx: Ctx, s: Session, runId: string, body: { checkoutRef?: unknown; choice?: unknown; amountPaise?: unknown }) {
  await activeRun(ctx.db, runId);
  if (typeof body.checkoutRef !== 'string') throw new AppError('BAD_REQUEST', 400, 'Missing checkout.');
  const row = await checkoutRow(ctx, body.checkoutRef);
  if (row.runId !== runId) throw new AppError('NOT_FOUND', 404, 'Checkout not found in this scene.');
  requireGrant(s, runId, customerPersona(row.customerId));
  const choice = body.choice as Choice;
  if (!['TODAY', 'FULL', 'PARTIAL'].includes(choice)) throw new AppError('BAD_REQUEST', 400, 'Choose what to pay.');
  let amount: number | undefined;
  if (choice === 'PARTIAL') {
    if (typeof body.amountPaise !== 'number') throw new AppError('AMOUNT_REQUIRED', 400, 'Enter an amount.');
    try {
      assertPaise(body.amountPaise);
    } catch {
      throw new AppError('AMOUNT_INVALID', 422, 'Enter a whole rupee amount above zero.');
    }
    amount = body.amountPaise;
  }
  return await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const c = doc.customers[row.customerId];
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'A payment is already being processed. Check its status first.', true);
    const a = allocate(unreservedCustomer(doc, c), choice, amount, cashHeld(doc, c.id));
    // expire older open quotes for this customer
    for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    doc.seq.quote += 1;
    const now = Date.now();
    const q: Quote = {
      id: `QT-${String(doc.seq.quote).padStart(3, '0')}`,
      customerId: c.id,
      checkoutRef: body.checkoutRef as string,
      choice,
      ...a,
      quoteVersion: c.ledgerVersion,
      requiresMerchantApproval: requiresMerchantApproval(a.amountPaise),
      status: 'OPEN',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + QUOTE_TTL_MS).toISOString(),
    };
    doc.quotes[q.id] = q;
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, customerPersona(c.id), 'QUOTE_CREATED', { quoteId: q.id, amountPaise: q.amountPaise, choice, quoteVersion: q.quoteVersion });
    return {
      quote: q,
      merchantName: doc.merchant.name,
      explanation: explain(q.requiresMerchantApproval ? 'BAKI_NEEDS_MERCHANT' : 'BAKI_QUOTE', {
        total: q.amountPaise,
        today: q.allocations.find((x) => x.kind === 'CURRENT_BILL')?.amountPaise ?? 0,
        old: q.allocations.find((x) => x.kind === 'OLD_DUES')?.amountPaise ?? 0,
        remainingOld: q.remainingOldPaise,
        threshold: MERCHANT_APPROVAL_THRESHOLD_PAISE,
      }),
    };
  });
}

export async function confirmPayment(ctx: Ctx, s: Session, runId: string, body: Record<string, unknown>) {
  await activeRun(ctx.db, runId);
  const { quoteId, quoteVersion, idempotencyKey, confirmation } = body;
  if (typeof quoteId !== 'string' || typeof quoteVersion !== 'number' || !validKey(idempotencyKey) || confirmation !== 'approve') {
    throw new AppError('BAD_REQUEST', 400, 'Review the amount and confirm again.');
  }
  const payload = { quoteId, quoteVersion, confirmation };
  const created = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const q = doc.quotes[quoteId];
    if (!q) throw new AppError('QUOTE_NOT_FOUND', 404, 'This quote was not found. Review the amount again.');
    const persona = customerPersona(q.customerId);
    requireGrant(s, runId, persona);
    const replay = await findCommand(ctx.db, runId, 'bakipay.confirm', idempotencyKey, payload);
    if (replay) return { paymentId: replay, replayed: true };
    const c = doc.customers[q.customerId];
    if (q.quoteVersion !== quoteVersion || !isQuoteLive(q, c, Date.now())) {
      throw new AppError('QUOTE_STALE', 409, 'This balance changed. Review the updated amount.', true);
    }
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'A payment is already being processed.', true);
    doc.seq.payment += 1;
    const p: Payment = {
      id: `PAY-${String(doc.seq.payment).padStart(3, '0')}`,
      customerId: c.id,
      quoteId: q.id,
      quoteVersion: q.quoteVersion,
      amountPaise: q.amountPaise,
      allocations: q.allocations,
      items: q.items,
      status: q.requiresMerchantApproval ? 'AWAITING_MERCHANT' : 'PROCESSING',
      createdAt: nowIso(),
    };
    p.providerRef = `MOCKUPI-${runId}-${p.id}`;
    q.status = 'USED';
    doc.payments[p.id] = p;
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'bakipay.confirm', idempotencyKey, persona, payload, p.id);
    await logEvent(ctx.db, runId, persona, 'PAYMENT_APPROVED_BY_CUSTOMER', { paymentId: p.id, amountPaise: p.amountPaise, quoteId: q.id });
    if (p.status === 'AWAITING_MERCHANT') await logEvent(ctx.db, runId, 'system', 'MERCHANT_APPROVAL_REQUIRED', { paymentId: p.id });
    return { paymentId: p.id, replayed: false };
  });
  ctx.hub.notify(runId, M);
  const st = (await readBaki(ctx, runId)).doc;
  if (st.payments[created.paymentId].status === 'PROCESSING') await processPayment(ctx, runId, created.paymentId);
  return { replayed: created.replayed, payment: await currentPayment(ctx, runId, created.paymentId) };
}

async function currentPayment(ctx: Ctx, runId: string, paymentId: string) {
  const doc = (await readBaki(ctx, runId)).doc;
  return paymentView(doc.payments[paymentId], doc);
}

async function processPayment(ctx: Ctx, runId: string, paymentId: string) {
  const doc = (await readBaki(ctx, runId)).doc;
  const p = doc.payments[paymentId];
  if (p.status !== 'PROCESSING' || !p.providerRef) return;
  let outcome: 'SUCCESS' | 'PENDING' | 'FAILED' | 'TIMEOUT';
  let amount = p.amountPaise;
  try {
    const res = await ctx.rail.submit({ runId, rail: 'MOCK_UPI_COLLECT', providerRef: p.providerRef, amountPaise: p.amountPaise });
    outcome = res.outcome;
    amount = res.amountPaise;
  } catch {
    outcome = 'TIMEOUT';
  }
  await applyProviderResult(ctx, runId, paymentId, outcome, amount);
}

export async function applyProviderResult(ctx: Ctx, runId: string, paymentId: string, outcome: string, providerAmount: number) {
  if (outcome !== 'SUCCESS' && outcome !== 'FAILED') {
    await tx(ctx.db, async () => await logEvent(ctx.db, runId, 'mock-upi', outcome === 'PENDING' ? 'PROVIDER_PENDING' : 'PROVIDER_TIMEOUT', { paymentId }));
    ctx.hub.notify(runId, M);
    return;
  }
  await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const p = doc.payments[paymentId];
    if (p.status !== 'PROCESSING' || !p.providerRef) return;
    if (!await claimProviderEvent(ctx.db, runId, p.providerRef, outcome)) return; // already applied once
    if (outcome === 'FAILED') {
      p.status = 'FAILED';
      p.failureCode = 'PROVIDER_DECLINED';
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, 'mock-upi', 'PAYMENT_FAILED', { paymentId });
      return;
    }
    if (providerAmount !== p.amountPaise) {
      p.status = 'NEEDS_REVIEW';
      p.failureCode = 'AMOUNT_MISMATCH';
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, 'mock-upi', 'SETTLEMENT_FACTS_INCONSISTENT', { paymentId });
      return;
    }
    const c = doc.customers[p.customerId];
    applyAllocations(c, p.items);
    doc.merchant.balancePaise += p.amountPaise;
    doc.seq.receipt += 1;
    p.receiptId = `DEMO-BK-${String(doc.seq.receipt).padStart(3, '0')}`;
    p.status = 'CONFIRMED';
    p.confirmedAt = nowIso();
    c.lastPaid = p.confirmedAt.slice(0, 10);
    for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    await writeState(ctx.db, runId, M, st.version, doc);
    await insertReceipt(ctx.db, runId, p.receiptId, M, p.id, p.amountPaise, {
      receiptId: p.receiptId,
      merchant: doc.merchant.name,
      customer: c.name,
      amountPaise: p.amountPaise,
      allocations: p.allocations,
      items: p.items,
      confirmedAt: p.confirmedAt,
      simulation: true,
    });
    await logEvent(ctx.db, runId, 'mock-upi', 'PAYMENT_CONFIRMED', { paymentId, receiptId: p.receiptId, amountPaise: p.amountPaise });
    if (c.id === 'ramesh') await stampEndpoint(ctx.db, runId, 'bakipay-normal');
    if (c.id === 'sunita') await stampEndpoint(ctx.db, runId, 'bakipay-exception');
  });
  ctx.hub.notify(runId, M);
}

/** Safe after timeouts or reconnects: a processing payment is resolved by querying the rail with our own reference. */
export async function getPayment(ctx: Ctx, s: Session, runId: string, paymentId: string) {
  await activeRun(ctx.db, runId);
  let doc = (await readBaki(ctx, runId)).doc;
  const p = doc.payments[paymentId];
  if (!p) throw new AppError('NOT_FOUND', 404, 'Payment not found.');
  if (!hasGrant(s, runId, customerPersona(p.customerId)) && !hasGrant(s, runId, 'merchant:sharma')) {
    throw new AppError('FORBIDDEN', 403, 'This payment belongs to a different persona.');
  }
  if (p.status === 'PROCESSING' && p.providerRef) {
    const res = await ctx.rail.query(runId, p.providerRef);
    if (!res) {
      await processPayment(ctx, runId, paymentId); // submit never reached the rail (e.g. restart): resubmit with the same reference
    } else {
      await applyProviderResult(ctx, runId, paymentId, res.outcome, res.amountPaise);
    }
    doc = (await readBaki(ctx, runId)).doc;
  }
  return { payment: paymentView(doc.payments[paymentId], doc) };
}

export async function merchantReview(ctx: Ctx, s: Session, runId: string, paymentId: string, body: { decision?: unknown; reason?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, 'merchant:sharma');
  if (body.decision !== 'approve' && body.decision !== 'reject') throw new AppError('BAD_REQUEST', 400, 'Approve or reject this payment.');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 140) : '';
  if (body.decision === 'reject' && !reason) throw new AppError('REASON_REQUIRED', 422, 'Add a short reason so the customer knows what to do next.');
  const next = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const p = doc.payments[paymentId];
    if (!p) throw new AppError('NOT_FOUND', 404, 'Payment not found.');
    if (p.status !== 'AWAITING_MERCHANT') throw new AppError('ALREADY_REVIEWED', 409, 'This payment was already reviewed.');
    const q = doc.quotes[p.quoteId];
    const c = doc.customers[p.customerId];
    const stillValid = c.ledgerVersion === p.quoteVersion && Date.parse(q.expiresAt) > Date.now();
    p.merchantDecision = { decision: body.decision as 'approve' | 'reject', at: nowIso(), ...(reason ? { reason } : {}) };
    if (!stillValid) {
      p.status = 'EXPIRED';
      await writeState(ctx.db, runId, M, st.version, doc);
      await logEvent(ctx.db, runId, 'merchant:sharma', 'MERCHANT_APPROVAL_EXPIRED', { paymentId });
      return 'expired' as const;
    }
    p.status = body.decision === 'approve' ? 'PROCESSING' : 'REJECTED';
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, 'merchant:sharma', body.decision === 'approve' ? 'MERCHANT_APPROVED_QUOTE' : 'MERCHANT_REJECTED_QUOTE', {
      paymentId,
      amountPaise: p.amountPaise,
      quoteId: p.quoteId,
      reason,
    });
    return p.status;
  });
  ctx.hub.notify(runId, M);
  if (next === 'expired') throw new AppError('QUOTE_EXPIRED', 409, 'This quote expired before approval. The customer needs to review a fresh amount.', true);
  if (next === 'PROCESSING') await processPayment(ctx, runId, paymentId);
  return { payment: await currentPayment(ctx, runId, paymentId) };
}

/* ---------------- cash reports: customer or cashier reports, the shop confirms or disputes ---------------- */
const CASHIER = 'cashier:raju' as Persona;
const MERCHANT = 'merchant:sharma' as Persona;
const SHOP_NAMES = { merchant: 'Mr Sharma (owner)', cashier: 'Raju (cashier)' } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOCK_STEPS: Record<string, number> = { 'cash-clock-31m': 31 * 60 * 1000, 'cash-clock-2h': 2 * 60 * 60 * 1000, 'cash-clock-1d': DAY_MS };

const demoNow = (doc: BakiState) => Date.now() + (doc.clock?.offsetMs ?? 0);
function noticeId(doc: BakiState) {
  doc.seq.notice += 1;
  return `NTF-${String(doc.seq.notice).padStart(3, '0')}`;
}

function cashView(r: CashReport, doc: BakiState) {
  const next = nextReminder(r);
  return {
    ...r,
    customerName: doc.customers[r.customerId].name,
    handoverLabel: fmtIST(r.handoverAt),
    submittedLabel: fmtIST(r.submittedAt),
    decidedLabel: r.decidedAt ? fmtIST(r.decidedAt) : null,
    decisions: r.decisions.map((d) => ({ ...d, atLabel: fmtIST(d.at) })),
    reminders: r.reminders.map((x) => ({ ...x, dueLabel: fmtIST(x.dueAt), sentLabel: fmtIST(x.sentAt) })),
    remindersSent: r.reminders.filter((x) => !x.superseded).length,
    nextReminderLabel: next ? fmtIST(next.dueAt) : null,
    lastReason: [...r.decisions].reverse().find((d) => d.reason)?.reason ?? null,
    simulation: true,
  };
}
export type CashView = ReturnType<typeof cashView>;

function noticeView(n: ShopNotice, doc: BakiState) {
  const r = doc.cashReports[n.reportId];
  return { ...n, atLabel: fmtIST(n.at), customerName: r ? doc.customers[r.customerId].name : '', amountPaise: r?.amountPaise ?? 0, reportStatus: r?.status ?? null };
}

/** Records reminders that have fallen due. Only takes the write lock when one actually is due. */
async function syncDueReminders(ctx: Ctx, runId: string) {
  const peek = (await readBaki(ctx, runId)).doc;
  if (!remindersDue(peek, demoNow(peek))) return;
  const sent = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const before = st.doc.notifications.length;
    if (!syncReminders(st.doc, demoNow(st.doc), () => noticeId(st.doc))) return 0;
    await writeState(ctx.db, runId, M, st.version, st.doc);
    const fresh = st.doc.notifications.slice(before);
    await logEvent(ctx.db, runId, 'system', 'CASH_REMINDERS_SENT', { reminders: fresh.map((n) => `${n.reportId}#${n.reminderIndex}`) });
    return fresh.length;
  });
  if (sent) ctx.hub.notify(runId, M);
}

function parseHandover(v: unknown, now: number): { at: string; source: CashReport['handoverSource'] } {
  if (v === undefined || v === null || v === '') return { at: new Date(now).toISOString(), source: 'SERVER_TIME' };
  if (typeof v !== 'string') throw new AppError('HANDOVER_INVALID', 422, 'Enter the date and time the cash was handed over.');
  const iso = parseISTLocal(v);
  if (!iso) throw new AppError('HANDOVER_INVALID', 422, 'Enter the date and time the cash was handed over.');
  const t = Date.parse(iso);
  if (t > now + 60_000) throw new AppError('HANDOVER_IN_FUTURE', 422, "The handover time can't be in the future.");
  if (t < now - 90 * DAY_MS) throw new AppError('HANDOVER_TOO_OLD', 422, 'This demo accepts cash handed over in the last 90 days.');
  return { at: iso, source: 'ENTERED' };
}

interface CashBody {
  as?: unknown;
  checkoutRef?: unknown;
  customerId?: unknown;
  amountPaise?: unknown;
  handoverAt?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
}

/** Who is reporting: the customer (from their checkout) or the authorised cashier (for a named customer). */
async function resolveSubmitter(ctx: Ctx, s: Session, runId: string, body: CashBody): Promise<{ customerId: string; role: CashSubmitterRole }> {
  if (body.as === 'cashier') {
    requireGrant(s, runId, CASHIER);
    if (typeof body.customerId !== 'string') throw new AppError('BAD_REQUEST', 400, 'Choose the customer who handed over the cash.');
    return { customerId: body.customerId, role: 'cashier' };
  }
  if (typeof body.checkoutRef !== 'string') throw new AppError('BAD_REQUEST', 400, 'Missing checkout.');
  const row = await checkoutRow(ctx, body.checkoutRef);
  if (row.runId !== runId) throw new AppError('NOT_FOUND', 404, 'Checkout not found in this scene.');
  requireGrant(s, runId, customerPersona(row.customerId));
  return { customerId: row.customerId, role: 'customer' };
}

function submitterActor(role: CashSubmitterRole, c: Customer): Actor<CashSubmitterRole> {
  return role === 'cashier' ? { role, persona: CASHIER, name: SHOP_NAMES.cashier } : { role, persona: customerPersona(c.id), name: c.name };
}

function cashAmount(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0 || v % 100 !== 0) throw new AppError('AMOUNT_INVALID', 422, 'Enter the cash amount in whole rupees.');
  return v;
}

/** The same customer, amount and handover day already waiting: that is the same handover, not a new one. */
function matchingReport(doc: BakiState, customerId: string, amountPaise: number, handoverAt: string) {
  return activeCash(doc, customerId).find((r) => r.amountPaise === amountPaise && istDate(r.handoverAt) === istDate(handoverAt));
}

function customerOf(doc: BakiState, id: string): Customer {
  const c = doc.customers[id];
  if (!c) throw new AppError('NOT_FOUND', 404, 'Customer not found in this shop.');
  return c;
}

/** Review step: how the reported cash would be applied. Nothing is saved. */
export async function previewCash(ctx: Ctx, s: Session, runId: string, body: CashBody) {
  await activeRun(ctx.db, runId);
  const who = await resolveSubmitter(ctx, s, runId, body);
  const amount = cashAmount(body.amountPaise);
  const handover = parseHandover(body.handoverAt, Date.now());
  const { doc } = await readBaki(ctx, runId);
  const c = customerOf(doc, who.customerId);
  const a = allocateCash(unreservedCustomer(doc, c), amount, handover.at);
  const bal = balanceOf(doc, c.id);
  const match = matchingReport(doc, c.id, amount, handover.at);
  return {
    customer: { id: c.id, name: c.name },
    amountPaise: amount,
    allocations: a.allocations,
    items: a.items,
    handoverAt: handover.at,
    handoverSource: handover.source,
    handoverLabel: fmtIST(handover.at),
    submittedBy: submitterActor(who.role, c),
    balance: bal,
    leftIfConfirmedPaise: bal.leftIfConfirmedPaise - amount,
    matchingReport: match ? cashView(match, doc) : null,
    simulation: true,
  };
}

export async function createCashReport(ctx: Ctx, s: Session, runId: string, body: CashBody) {
  await activeRun(ctx.db, runId);
  const who = await resolveSubmitter(ctx, s, runId, body);
  const amount = cashAmount(body.amountPaise);
  if (!validKey(body.idempotencyKey)) throw new AppError('BAD_REQUEST', 400, 'Review the cash report and send it again.');
  const key = body.idempotencyKey;
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 140) : '';
  const payload = { customerId: who.customerId, role: who.role, amountPaise: amount, handoverAt: body.handoverAt ?? null, note };
  const out = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const replay = await findCommand(ctx.db, runId, 'bakipay.cash.report', key, payload);
    if (replay) return { report: cashView(doc.cashReports[replay], doc), replayed: true };
    const c = customerOf(doc, who.customerId);
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'Wait for the current payment to finish.', true);
    const now = Date.now();
    const handover = parseHandover(body.handoverAt, now);
    const match = matchingReport(doc, c.id, amount, handover.at);
    if (match) {
      throw new AppError('MATCHING_REPORT', 409, 'This handover is already reported. Confirm the existing report instead of adding a second one.', false, {
        reportId: match.id,
        submittedBy: match.submittedBy.name,
        handoverLabel: fmtIST(match.handoverAt),
      });
    }
    const a = allocateCash(unreservedCustomer(doc, c), amount, handover.at);
    doc.seq.cash += 1;
    const actor = submitterActor(who.role, c);
    const r: CashReport = {
      id: `DEMO-CASH-${String(doc.seq.cash).padStart(3, '0')}`,
      customerId: c.id,
      amountPaise: amount,
      allocations: a.allocations,
      items: a.items,
      handoverAt: handover.at,
      handoverSource: handover.source,
      submittedAt: new Date(now).toISOString(),
      submittedBy: actor,
      note,
      status: 'PENDING',
      decisions: [],
      reminders: [],
      currentBeforePaise: openCurrent(c),
      oldBeforePaise: openOld(c),
    };
    doc.cashReports[r.id] = r;
    // the reported lines are now reserved: quotes made before this no longer match what can be paid
    c.ledgerVersion += 1;
    for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    doc.notifications.push({ id: noticeId(doc), to: 'shop', kind: 'CASH_REPORTED', reportId: r.id, at: r.submittedAt, by: actor.name });
    if (who.role === 'cashier') doc.notifications.push({ id: noticeId(doc), to: customerPersona(c.id), kind: 'CASH_RECORDED_BY_STAFF', reportId: r.id, at: r.submittedAt, by: actor.name });
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'bakipay.cash.report', key, actor.persona, payload, r.id);
    await logEvent(ctx.db, runId, actor.persona, 'CASH_REPORTED', { reportId: r.id, amountPaise: amount, handoverAt: r.handoverAt, handoverSource: r.handoverSource, submittedBy: who.role });
    return { report: cashView(r, doc), replayed: false };
  });
  ctx.hub.notify(runId, M);
  return out;
}

export async function decideCashReport(ctx: Ctx, s: Session, runId: string, reportId: string, body: { decision?: unknown; reason?: unknown; as?: unknown; idempotencyKey?: unknown }) {
  await activeRun(ctx.db, runId);
  const decision = body.decision;
  if (decision !== 'confirm' && decision !== 'dispute' && decision !== 'decline') throw new AppError('BAD_REQUEST', 400, 'Confirm the cash or dispute it.');
  const role: CashDeciderRole = body.as === 'cashier' ? 'cashier' : 'merchant';
  requireGrant(s, runId, role === 'cashier' ? CASHIER : MERCHANT);
  if (role === 'cashier' && decision !== 'confirm') throw new AppError('OWNER_ONLY', 403, 'Only the shop owner can dispute or decline a cash report.');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 140) : '';
  if (decision !== 'confirm' && !reason) throw new AppError('REASON_REQUIRED', 422, 'Add a short reason so the customer knows what to do next.');
  if (!validKey(body.idempotencyKey)) throw new AppError('BAD_REQUEST', 400, 'Reload and try again.');
  const key = body.idempotencyKey;
  const by: Actor<CashDeciderRole> = { role, persona: role === 'cashier' ? CASHIER : MERCHANT, name: SHOP_NAMES[role] };
  const payload = { reportId, decision, reason, role };
  const out = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const doc = st.doc;
    const r = doc.cashReports[reportId];
    if (!r) throw new AppError('NOT_FOUND', 404, 'Cash report not found.');
    const replay = await findCommand(ctx.db, runId, 'bakipay.cash.decide', key, payload);
    if (replay) return { report: cashView(r, doc), replayed: true, alreadyConfirmed: false };
    // a second person tapping "Confirm" on a report that is already confirmed: same outcome, nothing applied twice
    if (decision === 'confirm' && r.status === 'CONFIRMED') return { report: cashView(r, doc), replayed: false, alreadyConfirmed: true };
    if (r.status === 'CONFIRMED' || r.status === 'DECLINED') throw new AppError('ALREADY_REVIEWED', 409, 'This cash report was already resolved.');
    if (decision === 'dispute' && r.status === 'DISPUTED') throw new AppError('ALREADY_DISPUTED', 409, 'This cash report is already disputed.');
    if (role === 'cashier' && r.submittedBy.persona === CASHIER) {
      throw new AppError('SAME_PERSON', 403, 'You recorded this cash yourself. The owner must confirm it.');
    }
    const c = doc.customers[r.customerId];
    const at = nowIso();
    if (decision === 'confirm') {
      if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'Wait for the customer’s current payment to finish.', true);
      applyAllocations(c, r.items); // the lines were reserved, so they are still open
      r.status = 'CONFIRMED';
      r.receiptId = r.id; // the shared reference becomes the receipt
      r.oldAfterPaise = openOld(c);
      const handoverDay = istDate(r.handoverAt);
      if (handoverDay > c.lastPaid) c.lastPaid = handoverDay;
      for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
      await insertReceipt(ctx.db, runId, r.id, M, r.id, r.amountPaise, {
        receiptId: r.id,
        method: 'CASH',
        merchant: doc.merchant.name,
        customer: c.name,
        amountPaise: r.amountPaise,
        allocations: r.allocations,
        items: r.items,
        handoverAt: r.handoverAt,
        handoverLabel: fmtIST(r.handoverAt),
        submittedAt: r.submittedAt,
        submittedLabel: fmtIST(r.submittedAt),
        submittedBy: r.submittedBy,
        confirmedAt: at,
        confirmedLabel: fmtIST(at),
        confirmedBy: by,
        simulation: true,
      });
    } else if (decision === 'dispute') {
      r.status = 'DISPUTED'; // stays in the review queue; the lines stay reserved; reminders stop
    } else {
      r.status = 'DECLINED'; // final: the reserved lines are released
      c.ledgerVersion += 1;
      for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    }
    r.decidedAt = at;
    r.decisions.push({ decision, at, by, ...(reason ? { reason } : {}) });
    const kind = decision === 'confirm' ? 'CASH_CONFIRMED' : decision === 'dispute' ? 'CASH_DISPUTED' : 'CASH_DECLINED';
    doc.notifications.push({ id: noticeId(doc), to: customerPersona(c.id), kind, reportId: r.id, at, by: by.name });
    await writeState(ctx.db, runId, M, st.version, doc);
    await saveCommand(ctx.db, runId, 'bakipay.cash.decide', key, by.persona, payload, r.id);
    await logEvent(ctx.db, runId, by.persona, kind, { reportId: r.id, amountPaise: r.amountPaise, reason });
    return { report: cashView(r, doc), replayed: false, alreadyConfirmed: false };
  });
  ctx.hub.notify(runId, M);
  return out;
}

/** Presenter control: move the demo clock forward to show the reminder schedule (30 min, 2 h, daily). */
export async function advanceClock(ctx: Ctx, runId: string, action: string) {
  const step = CLOCK_STEPS[action];
  if (!step) throw new AppError('BAD_REQUEST', 400, 'Unknown clock step.');
  const out = await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    st.doc.clock.offsetMs += step;
    syncReminders(st.doc, demoNow(st.doc), () => noticeId(st.doc));
    await writeState(ctx.db, runId, M, st.version, st.doc);
    await logEvent(ctx.db, runId, 'presenter', 'DEMO_CLOCK_ADVANCED', { stepMs: step, offsetMs: st.doc.clock.offsetMs });
    return st.doc.clock.offsetMs;
  });
  ctx.hub.notify(runId, M);
  return { offsetMs: out };
}

function customerRows(doc: BakiState) {
  return Object.values(doc.customers)
    .map((c) => ({
      id: c.id,
      name: c.name,
      openCurrentPaise: openCurrent(c),
      openOldPaise: openOld(c),
      ledgerVersion: c.ledgerVersion,
      payerType: c.payerType,
      lastPaid: c.lastPaid,
      balance: balanceOf(doc, c.id),
      disputed: cashHeld(doc, c.id),
    }))
    .sort((a, b) => a.openOldPaise - b.openOldPaise || a.name.localeCompare(b.name));
}

function shopCash(doc: BakiState) {
  const all = Object.values(doc.cashReports);
  return {
    cashQueue: all
      .filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED')
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
      .map((r) => cashView(r, doc)),
    cashHistory: all
      .filter((r) => r.status === 'CONFIRMED' || r.status === 'DECLINED')
      .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
      .map((r) => cashView(r, doc)),
    notifications: doc.notifications
      .filter((n) => n.to === 'shop')
      .slice(-12)
      .reverse()
      .map((n) => noticeView(n, doc)),
    clock: { offsetMs: doc.clock.offsetMs, nowLabel: fmtIST(new Date(demoNow(doc)).toISOString()) },
  };
}

export async function merchantView(ctx: Ctx, s: Session, runId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, MERCHANT);
  await syncDueReminders(ctx, runId);
  const { doc } = await readBaki(ctx, runId);
  const payments = Object.values(doc.payments).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    runId,
    merchant: doc.merchant,
    summary: merchantSummary(doc),
    receipts: payments.filter((p) => p.status === 'CONFIRMED').map((p) => paymentView(p, doc)),
    approvals: payments.filter((p) => p.status === 'AWAITING_MERCHANT').map((p) => ({ ...paymentView(p, doc), expiresAt: doc.quotes[p.quoteId].expiresAt })),
    otherPayments: payments.filter((p) => !['CONFIRMED', 'AWAITING_MERCHANT'].includes(p.status)).map((p) => paymentView(p, doc)),
    ...shopCash(doc),
    customers: customerRows(doc),
    thresholdPaise: MERCHANT_APPROVAL_THRESHOLD_PAISE,
  };
}

/** The authorised cashier's counter screen: record cash for a customer, or find and confirm an existing report. */
export async function cashierView(ctx: Ctx, s: Session, runId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, CASHIER);
  await syncDueReminders(ctx, runId);
  const { doc } = await readBaki(ctx, runId);
  const cash = shopCash(doc);
  return {
    runId,
    merchant: { name: doc.merchant.name },
    cashier: { persona: CASHIER, name: SHOP_NAMES.cashier },
    customers: customerRows(doc).sort((a, b) => a.name.localeCompare(b.name)),
    queue: cash.cashQueue.map((r) => ({ ...r, canConfirm: r.submittedBy.persona !== CASHIER })),
    recorded: Object.values(doc.cashReports)
      .filter((r) => r.submittedBy.persona === CASHIER)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .slice(0, 6)
      .map((r) => cashView(r, doc)),
    notifications: cash.notifications,
    clock: cash.clock,
  };
}

/** Presenter control: the shop adds a ₹50 line to Ramesh's old dues so an open quote goes stale. */
export async function injectBalanceChange(ctx: Ctx, runId: string) {
  await tx(ctx.db, async () => {
    const st = await readBaki(ctx, runId);
    const c = st.doc.customers.ramesh;
    if (inFlightPayment(st.doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'A payment is processing.');
    const n = c.items.length + 1;
    c.items.push({ id: `R-OLD-X${n}`, kind: 'OLD', label: 'Biscuits (added by shop)', date: '2026-11-28', amountPaise: rs(50), openPaise: rs(50), seq: 20 + n });
    c.ledgerVersion += 1;
    await writeState(ctx.db, runId, M, st.version, st.doc);
    await logEvent(ctx.db, runId, 'presenter', 'LEDGER_EDITED_BY_SHOP', { customerId: 'ramesh', amountPaise: rs(50) });
  });
  ctx.hub.notify(runId, M);
}

export async function getReceipt(ctx: Ctx, s: Session, runId: string, receiptId: string) {
  await getRunForReceipt(ctx, runId);
  const row = await ctx.db.get('SELECT id, module, source_id AS "sourceId", amount_paise AS "amountPaise", doc, created_at AS "createdAt" FROM receipts WHERE run_id = ? AND id = ?', runId, receiptId) as
    | { id: string; module: string; sourceId: string; amountPaise: number; doc: string; createdAt: string }
    | undefined;
  if (!row) throw new AppError('NOT_FOUND', 404, 'Receipt not found.');
  const doc = JSON.parse(row.doc) as Record<string, unknown>;
  const allowed =
    s.grants.some((g) => g.runId === runId && (g.persona === 'merchant:sharma' || g.persona === 'cashier:raju' || g.persona === 'rider:imran')) ||
    (row.module === 'bakipay' && s.grants.some((g) => g.runId === runId && g.persona === `customer:${String(doc.customer).toLowerCase()}`));
  if (!allowed) throw new AppError('FORBIDDEN', 403, 'This receipt belongs to a different persona.');
  return { receipt: { ...doc, id: row.id, module: row.module, amountPaise: row.amountPaise, createdAt: row.createdAt } };
}

async function getRunForReceipt(ctx: Ctx, runId: string) {
  const run = await ctx.db.get('SELECT id FROM runs WHERE id = ?', runId);
  if (!run) throw new AppError('RUN_NOT_FOUND', 404, 'Scene not found.');
}

/* ---------------- customer book (merchant) ---------------- */
export async function customerBookView(ctx: Ctx, s: Session, runId: string, query: { q?: unknown; filter?: unknown; sort?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, MERCHANT);
  const { doc } = await readBaki(ctx, runId);
  return {
    runId,
    ...customerBook(doc, {
      q: typeof query.q === 'string' ? query.q : '',
      filter: typeof query.filter === 'string' ? (query.filter as BookFilter) : 'all',
      sort: typeof query.sort === 'string' ? (query.sort as BookSort) : 'owed',
    }),
  };
}

function statementText(doc: BakiState, c: Customer, nowIsoStr: string) {
  const b = balanceOf(doc, c.id);
  const L: string[] = [];
  L.push(`${doc.merchant.name} · statement for ${c.name}${c.phone ? ` (${c.phone})` : ''}`);
  L.push(fmtIST(nowIsoStr));
  L.push('');
  L.push(`Due now: ${formatINR(b.dueNowPaise)}`);
  const open = c.items.filter((i) => i.openPaise > 0).sort((x, y) => (x.kind === y.kind ? x.date.localeCompare(y.date) : x.kind === 'CURRENT' ? -1 : 1));
  for (const i of open) L.push(`  ${istDayLabel(i.date)}  ${i.kind === 'CURRENT' ? "Today's bill" : i.label}  ${formatINR(i.openPaise)}${i.openPaise !== i.amountPaise ? ` (of ${formatINR(i.amountPaise)})` : ''}`);
  if (b.cashAwaitingPaise > 0) {
    L.push('');
    L.push(`Cash awaiting confirmation: ${formatINR(b.cashAwaitingPaise)}`);
    for (const r of activeCash(doc, c.id)) L.push(`  ${r.id}  ${formatINR(r.amountPaise)}  handed over ${fmtIST(r.handoverAt)}`);
  }
  const paid = [
    ...Object.values(doc.payments)
      .filter((p) => p.customerId === c.id && p.status === 'CONFIRMED' && p.receiptId)
      .map((p) => ({ at: p.confirmedAt ?? p.createdAt, line: `  ${p.receiptId}  ${formatINR(p.amountPaise)}  UPI  ${fmtIST(p.confirmedAt ?? p.createdAt)}` })),
    ...Object.values(doc.cashReports)
      .filter((r) => r.customerId === c.id && r.status === 'CONFIRMED')
      .map((r) => ({ at: r.decidedAt ?? r.submittedAt, line: `  ${r.id}  ${formatINR(r.amountPaise)}  Cash  handed over ${fmtIST(r.handoverAt)}` })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  if (paid.length) {
    L.push('');
    L.push('Payments received:');
    for (const x of paid) L.push(x.line);
  }
  L.push('');
  L.push(`Last paid: ${istDayLabel(c.lastPaid)}`);
  L.push('Test mode · no real money moved');
  return L.join('\n');
}
const istDayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

export async function customerDetail(ctx: Ctx, s: Session, runId: string, customerId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, MERCHANT);
  const { doc } = await readBaki(ctx, runId);
  const c = customerOf(doc, customerId);
  const now = nowIso();
  return {
    runId,
    customer: { id: c.id, name: c.name, phone: c.phone ?? '', payerType: c.payerType, lastPaid: c.lastPaid, lastPaidLabel: istDayLabel(c.lastPaid) },
    balance: balanceOf(doc, c.id),
    lines: [...c.items]
      .sort((x, y) => (x.kind === y.kind ? y.date.localeCompare(x.date) : x.kind === 'CURRENT' ? -1 : 1))
      .map((i) => ({ id: i.id, kind: i.kind, label: i.label, date: i.date, dateLabel: istDayLabel(i.date), amountPaise: i.amountPaise, openPaise: i.openPaise, paidPaise: i.amountPaise - i.openPaise })),
    payments: Object.values(doc.payments)
      .filter((p) => p.customerId === c.id)
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      .map((p) => ({ ...paymentView(p, doc), atLabel: fmtIST(p.confirmedAt ?? p.createdAt) })),
    cashReports: Object.values(doc.cashReports)
      .filter((r) => r.customerId === c.id)
      .sort((x, y) => y.submittedAt.localeCompare(x.submittedAt))
      .map((r) => cashView(r, doc)),
    statement: { text: statementText(doc, c, now), generatedAt: now, generatedLabel: fmtIST(now) },
  };
}
