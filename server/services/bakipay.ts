import { AppError } from '../errors.js';
import { claimProviderEvent, insertReceipt, logEvent, nowIso, readState, tx, writeState } from '../db.js';
import { findCommand, hasGrant, requireGrant, saveCommand, validKey, type Persona, type Session } from '../infra.js';
import type { Ctx } from '../context.js';
import { activeRun, stampEndpoint } from './demo.js';
import {
  QUOTE_TTL_MS,
  allocate,
  applyAllocations,
  applyCashCorrection,
  inFlightPayment,
  isQuoteLive,
  merchantSummary,
  openCurrent,
  openDispute,
  openOld,
  requiresMerchantApproval,
  suggest,
  MERCHANT_APPROVAL_THRESHOLD_PAISE,
  type BakiState,
  type Choice,
  type Customer,
  type Payment,
  type Quote,
} from '../domain/bakipay.js';
import { explain } from '../adapters/explain.js';
import { assertPaise, rs } from '../../shared/money.js';

const M = 'bakipay';

async function checkoutRow(ctx: Ctx, ref: string) {
  const row = await ctx.db.get('SELECT run_id AS "runId", customer_id AS "customerId" FROM checkout_refs WHERE ref = ?', ref) as
    | { runId: string; customerId: string }
    | undefined;
  if (!row) throw new AppError('CHECKOUT_NOT_FOUND', 404, 'This QR code is not recognised. Ask the shop for a fresh one.');
  return row;
}

function customerPersona(id: string): Persona {
  return `customer:${id}` as Persona;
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
  const { doc } = await readState<BakiState>(ctx.db, runId, M);
  const co = doc.checkouts[ref];
  const c = doc.customers[customerId];
  const granted = hasGrant(s, runId, customerPersona(customerId));
  const base = { runId, checkoutRef: ref, merchant: { name: doc.merchant.name }, invoiceNo: co.invoiceNo, simulation: true };
  if (!granted) {
    // Shared or anonymous scan: merchant and invoice entry state only. No balances.
    return { ...base, personaRequired: true, personaOption: { id: c.id, name: c.name } };
  }
  const dispute = openDispute(doc, customerId);
  const lastDispute = Object.values(doc.disputes)
    .filter((d) => d.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const ledger = ledgerView(c);
  const payments = Object.values(doc.payments)
    .filter((p) => p.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = inFlightPayment(doc, customerId);
  const full = ledger.totalPaise;
  return {
    ...base,
    personaRequired: false,
    customer: { id: c.id, name: c.name, payerType: c.payerType },
    ledger,
    suggestion: suggest(c, Boolean(dispute), doc.corrections.some((x) => x.customerId === customerId)),
    dispute: dispute ?? null,
    lastDispute: lastDispute ?? null,
    corrections: doc.corrections.filter((x) => x.customerId === customerId),
    activePayment: active ? paymentView(active, doc) : null,
    payments: payments.map((p) => paymentView(p, doc)),
    options: {
      today: { available: ledger.openCurrentPaise > 0, amountPaise: ledger.openCurrentPaise },
      full: {
        available: !dispute && full > 0 && ledger.openOldPaise > 0,
        amountPaise: full,
        requiresMerchantApproval: requiresMerchantApproval(full),
      },
      partial: { available: !dispute && ledger.openOldPaise > 0, minPaise: ledger.openCurrentPaise, maxPaise: full },
    },
    thresholdPaise: MERCHANT_APPROVAL_THRESHOLD_PAISE,
    explanation: dispute
      ? explain('BAKI_DISPUTE_OPEN', { disputed: dispute.amountPaise, today: ledger.openCurrentPaise }, [dispute.id])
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
    const st = await readState<BakiState>(ctx.db, runId, M);
    const doc = st.doc;
    const c = doc.customers[row.customerId];
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'A payment is already being processed. Check its status first.', true);
    const a = allocate(c, choice, amount, Boolean(openDispute(doc, c.id)));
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
    const st = await readState<BakiState>(ctx.db, runId, M);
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
  const st = (await readState<BakiState>(ctx.db, runId, M)).doc;
  if (st.payments[created.paymentId].status === 'PROCESSING') await processPayment(ctx, runId, created.paymentId);
  return { replayed: created.replayed, payment: await currentPayment(ctx, runId, created.paymentId) };
}

async function currentPayment(ctx: Ctx, runId: string, paymentId: string) {
  const doc = (await readState<BakiState>(ctx.db, runId, M)).doc;
  return paymentView(doc.payments[paymentId], doc);
}

async function processPayment(ctx: Ctx, runId: string, paymentId: string) {
  const doc = (await readState<BakiState>(ctx.db, runId, M)).doc;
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
    const st = await readState<BakiState>(ctx.db, runId, M);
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
  let doc = (await readState<BakiState>(ctx.db, runId, M)).doc;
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
    doc = (await readState<BakiState>(ctx.db, runId, M)).doc;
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
    const st = await readState<BakiState>(ctx.db, runId, M);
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

export async function createDispute(ctx: Ctx, s: Session, runId: string, body: { checkoutRef?: unknown; amountPaise?: unknown; claimedDate?: unknown; note?: unknown }) {
  await activeRun(ctx.db, runId);
  if (typeof body.checkoutRef !== 'string') throw new AppError('BAD_REQUEST', 400, 'Missing checkout.');
  const row = await checkoutRow(ctx, body.checkoutRef);
  if (row.runId !== runId) throw new AppError('NOT_FOUND', 404, 'Checkout not found in this scene.');
  const persona = customerPersona(row.customerId);
  requireGrant(s, runId, persona);
  const amount = body.amountPaise;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0 || amount % 100 !== 0) {
    throw new AppError('AMOUNT_INVALID', 422, 'Enter the cash amount in whole rupees.');
  }
  const claimedDate = typeof body.claimedDate === 'string' ? body.claimedDate.slice(0, 40) : '';
  const note = typeof body.note === 'string' ? body.note.slice(0, 140) : '';
  const out = await tx(ctx.db, async () => {
    const st = await readState<BakiState>(ctx.db, runId, M);
    const doc = st.doc;
    const c = doc.customers[row.customerId];
    if (openDispute(doc, c.id)) throw new AppError('DISPUTE_ALREADY_OPEN', 409, 'The shop is already checking a cash payment for you.');
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'Wait for the current payment to finish.', true);
    const old = openOld(c);
    if (amount > old) throw new AppError('DISPUTE_TOO_LARGE', 422, 'That is more than your old balance.');
    doc.seq.dispute += 1;
    const d = {
      id: `DSP-${String(doc.seq.dispute).padStart(3, '0')}`,
      customerId: c.id,
      amountPaise: amount,
      claimedDate,
      note,
      status: 'OPEN' as const,
      createdAt: nowIso(),
      oldBeforePaise: old,
    };
    doc.disputes[d.id] = d;
    c.ledgerVersion += 1; // freezes the disputed portion: earlier quotes go stale
    for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    await writeState(ctx.db, runId, M, st.version, doc);
    await logEvent(ctx.db, runId, persona, 'CASH_DISPUTE_OPENED', { disputeId: d.id, amountPaise: amount, claimedDate });
    return d;
  });
  ctx.hub.notify(runId, M);
  return { dispute: out };
}

export async function reviewDispute(ctx: Ctx, s: Session, runId: string, disputeId: string, body: { decision?: unknown; reason?: unknown }) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, 'merchant:sharma');
  if (body.decision !== 'confirm' && body.decision !== 'reject') throw new AppError('BAD_REQUEST', 400, 'Confirm or reject the cash payment.');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 140) : '';
  if (body.decision === 'reject' && !reason) throw new AppError('REASON_REQUIRED', 422, 'Add a short reason so the customer knows what to do next.');
  const out = await tx(ctx.db, async () => {
    const st = await readState<BakiState>(ctx.db, runId, M);
    const doc = st.doc;
    const d = doc.disputes[disputeId];
    if (!d) throw new AppError('NOT_FOUND', 404, 'Dispute not found.');
    if (d.status !== 'OPEN') throw new AppError('ALREADY_REVIEWED', 409, 'This cash payment was already reviewed.');
    const c = doc.customers[d.customerId];
    if (inFlightPayment(doc, c.id)) throw new AppError('PAYMENT_IN_PROGRESS', 409, 'Wait for the customer’s current payment to finish.', true);
    d.reviewedAt = nowIso();
    if (body.decision === 'confirm') {
      const before = openOld(c);
      const items = applyCashCorrection(c, d.amountPaise);
      d.status = 'CONFIRMED';
      d.oldAfterPaise = openOld(c);
      doc.corrections.push({
        id: `COR-${String(doc.corrections.length + 1).padStart(3, '0')}`,
        disputeId: d.id,
        customerId: c.id,
        amountPaise: d.amountPaise,
        oldBeforePaise: before,
        oldAfterPaise: d.oldAfterPaise,
        items,
        at: d.reviewedAt,
      });
      await logEvent(ctx.db, runId, 'merchant:sharma', 'CASH_CORRECTION_RECORDED', { disputeId, amountPaise: d.amountPaise, oldBeforePaise: before, oldAfterPaise: d.oldAfterPaise });
    } else {
      d.status = 'REJECTED';
      d.reason = reason;
      c.ledgerVersion += 1;
      await logEvent(ctx.db, runId, 'merchant:sharma', 'CASH_CLAIM_REJECTED', { disputeId, reason });
    }
    for (const q of Object.values(doc.quotes)) if (q.customerId === c.id && q.status === 'OPEN') q.status = 'EXPIRED';
    await writeState(ctx.db, runId, M, st.version, doc);
    return d;
  });
  ctx.hub.notify(runId, M);
  return { dispute: out };
}

export async function merchantView(ctx: Ctx, s: Session, runId: string) {
  await activeRun(ctx.db, runId);
  requireGrant(s, runId, 'merchant:sharma');
  const { doc } = await readState<BakiState>(ctx.db, runId, M);
  const payments = Object.values(doc.payments).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    runId,
    merchant: doc.merchant,
    summary: merchantSummary(doc),
    receipts: payments.filter((p) => p.status === 'CONFIRMED').map((p) => paymentView(p, doc)),
    approvals: payments.filter((p) => p.status === 'AWAITING_MERCHANT').map((p) => ({ ...paymentView(p, doc), expiresAt: doc.quotes[p.quoteId].expiresAt })),
    otherPayments: payments.filter((p) => !['CONFIRMED', 'AWAITING_MERCHANT'].includes(p.status)).map((p) => paymentView(p, doc)),
    disputes: Object.values(doc.disputes)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => ({ ...d, customerName: doc.customers[d.customerId].name, oldAfterIfConfirmedPaise: d.oldBeforePaise - d.amountPaise })),
    corrections: doc.corrections.map((c) => ({ ...c, customerName: doc.customers[c.customerId].name })),
    customers: Object.values(doc.customers)
      .map((c) => ({
        id: c.id,
        name: c.name,
        openCurrentPaise: openCurrent(c),
        openOldPaise: openOld(c),
        ledgerVersion: c.ledgerVersion,
        payerType: c.payerType,
        lastPaid: c.lastPaid,
        disputed: Boolean(openDispute(doc, c.id)),
      }))
      .sort((a, b) => a.openOldPaise - b.openOldPaise || a.name.localeCompare(b.name)),
    thresholdPaise: MERCHANT_APPROVAL_THRESHOLD_PAISE,
  };
}

/** Presenter control: the shop adds a ₹50 line to Ramesh's old dues so an open quote goes stale. */
export async function injectBalanceChange(ctx: Ctx, runId: string) {
  await tx(ctx.db, async () => {
    const st = await readState<BakiState>(ctx.db, runId, M);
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
    s.grants.some((g) => g.runId === runId && (g.persona === 'merchant:sharma' || g.persona === 'rider:imran')) ||
    (row.module === 'bakipay' && s.grants.some((g) => g.runId === runId && g.persona === `customer:${String(doc.customer).toLowerCase()}`));
  if (!allowed) throw new AppError('FORBIDDEN', 403, 'This receipt belongs to a different persona.');
  return { receipt: { ...doc, id: row.id, module: row.module, amountPaise: row.amountPaise, createdAt: row.createdAt } };
}

async function getRunForReceipt(ctx: Ctx, runId: string) {
  const run = await ctx.db.get('SELECT id FROM runs WHERE id = ?', runId);
  if (!run) throw new AppError('RUN_NOT_FOUND', 404, 'Scene not found.');
}
