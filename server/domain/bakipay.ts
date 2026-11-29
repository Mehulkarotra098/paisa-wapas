import { assertPaise, rs, sumPaise, type Paise } from '../../shared/money.js';
import { AppError } from '../errors.js';

/** Product fixture: payments strictly above ₹2,000 need the merchant to approve the exact quote. */
export const MERCHANT_APPROVAL_THRESHOLD_PAISE = rs(2000);
export const QUOTE_TTL_MS = Number(process.env.PW_QUOTE_TTL_MS ?? 10 * 60 * 1000);
export const FIXTURE_DATE = '2026-11-29';

export type ItemKind = 'CURRENT' | 'OLD';
export interface LedgerItem {
  id: string;
  kind: ItemKind;
  label: string;
  date: string;
  amountPaise: Paise;
  openPaise: Paise;
  seq: number;
}
export type PayerType = 'FULL' | 'PARTS' | 'STOP';
export interface Customer {
  id: string;
  name: string;
  ledgerVersion: number;
  items: LedgerItem[];
  stageNote?: string;
  payerType: PayerType;
  lastPaid: string;
}
export interface Checkout {
  ref: string;
  customerId: string;
  invoiceNo: string;
}
export type Choice = 'TODAY' | 'FULL' | 'PARTIAL';
export interface ItemAllocation {
  itemId: string;
  kind: ItemKind;
  label: string;
  date: string;
  amountPaise: Paise;
}
export interface Allocation {
  kind: 'CURRENT_BILL' | 'OLD_DUES';
  amountPaise: Paise;
}
export interface Quote {
  id: string;
  customerId: string;
  checkoutRef: string;
  choice: Choice;
  amountPaise: Paise;
  allocations: Allocation[];
  items: ItemAllocation[];
  remainingOldPaise: Paise;
  remainingCurrentPaise: Paise;
  quoteVersion: number; // = customer ledger version the quote was computed from
  requiresMerchantApproval: boolean;
  status: 'OPEN' | 'USED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}
export type PaymentStatus = 'AWAITING_MERCHANT' | 'PROCESSING' | 'CONFIRMED' | 'FAILED' | 'REJECTED' | 'EXPIRED' | 'NEEDS_REVIEW';
export interface Payment {
  id: string;
  customerId: string;
  quoteId: string;
  quoteVersion: number;
  amountPaise: Paise;
  allocations: Allocation[];
  items: ItemAllocation[];
  status: PaymentStatus;
  providerRef?: string;
  receiptId?: string;
  failureCode?: string;
  merchantDecision?: { decision: 'approve' | 'reject'; at: string; reason?: string };
  createdAt: string;
  confirmedAt?: string;
}
export type DisputeStatus = 'OPEN' | 'CONFIRMED' | 'REJECTED';
export interface Dispute {
  id: string;
  customerId: string;
  amountPaise: Paise;
  claimedDate: string;
  note: string;
  status: DisputeStatus;
  createdAt: string;
  reviewedAt?: string;
  reason?: string;
  oldBeforePaise: Paise;
  oldAfterPaise?: Paise;
}
export interface Correction {
  id: string;
  disputeId: string;
  customerId: string;
  amountPaise: Paise;
  oldBeforePaise: Paise;
  oldAfterPaise: Paise;
  items: ItemAllocation[];
  at: string;
}
export interface BakiState {
  merchant: { id: string; name: string; balancePaise: Paise; openingBalancePaise: Paise };
  customers: Record<string, Customer>;
  checkouts: Record<string, Checkout>;
  quotes: Record<string, Quote>;
  payments: Record<string, Payment>;
  disputes: Record<string, Dispute>;
  corrections: Correction[];
  seq: { quote: number; payment: number; receipt: number; dispute: number };
}

export const CUSTOMER_IDS = ['ramesh', 'sunita', 'anil', 'kavita', 'amit'] as const;
/** Fixture: a customer who usually pays in parts is offered ₹500 at a time. */
export const PART_SUGGESTION_PAISE = rs(500);
export type CustomerId = (typeof CUSTOMER_IDS)[number];

function item(id: string, kind: ItemKind, label: string, date: string, rupees: number, seq: number): LedgerItem {
  const amountPaise = rs(rupees);
  return { id, kind, label, date, amountPaise, openPaise: amountPaise, seq };
}

/** Seed for the morning scene. `refs` are opaque random checkout locators made by the caller. */
export function seedBakiPay(refs: Record<CustomerId, string>): BakiState {
  const customers: Record<string, Customer> = {
    ramesh: {
      id: 'ramesh',
      name: 'Ramesh',
      ledgerVersion: 1,
      items: [
        item('R-CUR-1', 'CURRENT', "Today's bill", FIXTURE_DATE, 300, 10),
        item('R-OLD-1', 'OLD', 'Atta', '2026-10-12', 450, 1),
        item('R-OLD-2', 'OLD', 'Dal', '2026-10-18', 320, 2),
        item('R-OLD-3', 'OLD', 'Tel (cooking oil)', '2026-10-24', 170, 3),
      ],
      payerType: 'FULL',
      lastPaid: '2026-10-30',
    },
    sunita: {
      id: 'sunita',
      name: 'Sunita',
      ledgerVersion: 1,
      items: [
        item('S-CUR-1', 'CURRENT', "Today's bill", FIXTURE_DATE, 180, 10),
        item('S-OLD-1', 'OLD', 'Atta', '2026-11-12', 450, 1),
        item('S-OLD-2', 'OLD', 'Dal', '2026-11-15', 320, 2),
        item('S-OLD-3', 'OLD', 'Tel (cooking oil)', '2026-11-18', 380, 3),
      ],
      stageNote: 'Says ₹500 was paid in cash on Tuesday',
      payerType: 'PARTS',
      lastPaid: '2026-11-10',
    },
    anil: {
      id: 'anil',
      name: 'Anil',
      ledgerVersion: 1,
      items: [
        item('A-CUR-1', 'CURRENT', "Today's bill", FIXTURE_DATE, 200, 10),
        item('A-OLD-1', 'OLD', 'Monthly ration', '2026-11-01', 1800, 1),
      ],
      stageNote: 'Threshold test: full balance exactly ₹2,000',
      payerType: 'FULL',
      lastPaid: '2026-10-28',
    },
    kavita: {
      id: 'kavita',
      name: 'Kavita',
      ledgerVersion: 1,
      items: [
        item('K-CUR-1', 'CURRENT', "Today's bill", FIXTURE_DATE, 401, 10),
        item('K-OLD-1', 'OLD', 'Monthly ration', '2026-11-01', 1600, 1),
      ],
      stageNote: 'Threshold test: full balance ₹2,001 needs merchant approval',
      payerType: 'PARTS',
      lastPaid: '2026-11-03',
    },
    amit: {
      id: 'amit',
      name: 'Amit',
      ledgerVersion: 1,
      items: [item('M-CUR-1', 'CURRENT', "Today's bill", FIXTURE_DATE, 150, 10), item('M-OLD-1', 'OLD', 'Monthly ration', '2026-09-05', 2100, 1)],
      stageNote: 'Shop has paused credit',
      payerType: 'STOP',
      lastPaid: '2026-09-15',
    },
  };
  const checkouts: Record<string, Checkout> = {};
  let n = 101;
  for (const id of CUSTOMER_IDS) {
    checkouts[refs[id]] = { ref: refs[id], customerId: id, invoiceNo: `INV-${n++}` };
  }
  return {
    merchant: { id: 'sharma', name: 'Sharma General Store', balancePaise: 0, openingBalancePaise: 0 },
    customers,
    checkouts,
    quotes: {},
    payments: {},
    disputes: {},
    corrections: [],
    seq: { quote: 0, payment: 0, receipt: 0, dispute: 0 },
  };
}

export function openCurrent(c: Customer): Paise {
  return sumPaise(c.items.filter((i) => i.kind === 'CURRENT').map((i) => i.openPaise));
}
export function openOld(c: Customer): Paise {
  return sumPaise(c.items.filter((i) => i.kind === 'OLD').map((i) => i.openPaise));
}
export function openDispute(s: BakiState, customerId: string): Dispute | undefined {
  return Object.values(s.disputes).find((d) => d.customerId === customerId && d.status === 'OPEN');
}
export function inFlightPayment(s: BakiState, customerId: string): Payment | undefined {
  return Object.values(s.payments).find(
    (p) => p.customerId === customerId && (p.status === 'PROCESSING' || p.status === 'AWAITING_MERCHANT'),
  );
}

/** Items in allocation order: today's bill first, then old dues oldest first. */
function allocationOrder(c: Customer): LedgerItem[] {
  const current = c.items.filter((i) => i.kind === 'CURRENT').sort((a, b) => a.seq - b.seq);
  const old = c.items.filter((i) => i.kind === 'OLD').sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  return [...current, ...old];
}

export interface AllocationResult {
  amountPaise: Paise;
  allocations: Allocation[];
  items: ItemAllocation[];
  remainingOldPaise: Paise;
  remainingCurrentPaise: Paise;
}

/**
 * Server-side allocation. Partials go to today's bill first, then the oldest old-dues line.
 * Amounts below today's bill, zero, negative and overpayment are rejected.
 * While a dispute is open only today's bill can be paid (the disputed old balance is frozen).
 */
export function allocate(c: Customer, choice: Choice, requestedPaise: Paise | undefined, disputeOpen: boolean): AllocationResult {
  const cur = openCurrent(c);
  const old = openOld(c);
  const total = cur + old;
  let amount: Paise;
  if (choice === 'TODAY') {
    if (cur === 0) throw new AppError('NOTHING_DUE_TODAY', 422, "Today's bill is already paid.");
    amount = cur;
  } else {
    if (disputeOpen) {
      throw new AppError('DISPUTE_OPEN', 422, 'Part of the old balance is being checked by the shop. You can pay today\'s bill now.');
    }
    if (choice === 'FULL') {
      if (total === 0) throw new AppError('NOTHING_DUE', 422, 'Nothing is due.');
      amount = total;
    } else {
      if (requestedPaise === undefined) throw new AppError('AMOUNT_REQUIRED', 400, 'Enter an amount.');
      assertPaise(requestedPaise);
      if (requestedPaise % 100 !== 0) throw new AppError('WHOLE_RUPEES_ONLY', 422, 'Enter a whole rupee amount.');
      if (requestedPaise <= 0) throw new AppError('AMOUNT_TOO_LOW', 422, 'Enter an amount above zero.');
      if (requestedPaise < cur) {
        throw new AppError('PARTIAL_BELOW_TODAY', 422, "A custom amount must cover today's bill first.");
      }
      if (requestedPaise > total) throw new AppError('OVERPAYMENT', 422, 'That is more than the open balance.');
      amount = requestedPaise;
    }
  }
  let left = amount;
  const items: ItemAllocation[] = [];
  for (const i of allocationOrder(c)) {
    if (left === 0) break;
    if (i.openPaise === 0) continue;
    if (choice === 'TODAY' && i.kind !== 'CURRENT') continue;
    const take = Math.min(left, i.openPaise);
    items.push({ itemId: i.id, kind: i.kind, label: i.label, date: i.date, amountPaise: take });
    left -= take;
  }
  if (left !== 0) throw new AppError('ALLOCATION_FAILED', 500, 'Could not allocate the amount.');
  const curPaid = sumPaise(items.filter((x) => x.kind === 'CURRENT').map((x) => x.amountPaise));
  const oldPaid = sumPaise(items.filter((x) => x.kind === 'OLD').map((x) => x.amountPaise));
  const allocations: Allocation[] = [];
  if (curPaid) allocations.push({ kind: 'CURRENT_BILL', amountPaise: curPaid });
  if (oldPaid) allocations.push({ kind: 'OLD_DUES', amountPaise: oldPaid });
  return { amountPaise: amount, allocations, items, remainingOldPaise: old - oldPaid, remainingCurrentPaise: cur - curPaid };
}

export interface Suggestion {
  choice: Choice;
  amountPaise: Paise;
  reasonCode: 'SUGGEST_FULL_HABIT' | 'SUGGEST_PART' | 'SUGGEST_PART_AFTER_CORRECTION' | 'SUGGEST_TODAY_WHILE_HELD' | 'SUGGEST_TODAY_STOP_CREDIT';
}
/** Code picks the suggested amount from the payer's fixture habit and the open balance. The customer can always choose otherwise. */
export function suggest(c: Customer, disputeOpen: boolean, corrected: boolean): Suggestion | null {
  const cur = openCurrent(c);
  const old = openOld(c);
  const total = cur + old;
  if (total === 0) return null;
  if (disputeOpen || c.payerType === 'STOP' || old === 0) {
    if (cur === 0) return null;
    return { choice: 'TODAY', amountPaise: cur, reasonCode: disputeOpen ? 'SUGGEST_TODAY_WHILE_HELD' : c.payerType === 'STOP' ? 'SUGGEST_TODAY_STOP_CREDIT' : 'SUGGEST_FULL_HABIT' };
  }
  if (c.payerType === 'FULL') return { choice: 'FULL', amountPaise: total, reasonCode: 'SUGGEST_FULL_HABIT' };
  const part = Math.min(total, Math.max(cur, PART_SUGGESTION_PAISE));
  return {
    choice: part === total ? 'FULL' : part === cur ? 'TODAY' : 'PARTIAL',
    amountPaise: part,
    reasonCode: corrected ? 'SUGGEST_PART_AFTER_CORRECTION' : 'SUGGEST_PART',
  };
}

export function requiresMerchantApproval(amountPaise: Paise): boolean {
  return amountPaise > MERCHANT_APPROVAL_THRESHOLD_PAISE;
}

export function isQuoteLive(q: Quote, c: Customer, now: number): boolean {
  return q.status === 'OPEN' && q.quoteVersion === c.ledgerVersion && Date.parse(q.expiresAt) > now;
}

/** Apply a confirmed payment's item allocations to the ledger. Throws if the ledger no longer supports it. */
export function applyAllocations(c: Customer, items: ItemAllocation[]): void {
  for (const a of items) {
    const li = c.items.find((i) => i.id === a.itemId);
    if (!li || li.openPaise < a.amountPaise) {
      throw new AppError('LEDGER_CONFLICT', 409, 'The ledger changed while this payment was processing.');
    }
  }
  for (const a of items) {
    const li = c.items.find((i) => i.id === a.itemId)!;
    li.openPaise -= a.amountPaise;
  }
  c.ledgerVersion += 1;
}

/** A confirmed historical cash payment reduces old dues oldest-first and records a correction (not a collection). */
export function applyCashCorrection(c: Customer, amountPaise: Paise): ItemAllocation[] {
  const old = openOld(c);
  if (amountPaise > old) throw new AppError('CORRECTION_TOO_LARGE', 422, 'The correction is larger than the old balance.');
  let left = amountPaise;
  const out: ItemAllocation[] = [];
  for (const i of allocationOrder(c)) {
    if (i.kind !== 'OLD' || i.openPaise === 0 || left === 0) continue;
    const take = Math.min(left, i.openPaise);
    i.openPaise -= take;
    left -= take;
    out.push({ itemId: i.id, kind: i.kind, label: i.label, date: i.date, amountPaise: take });
  }
  c.ledgerVersion += 1;
  return out;
}

export interface MerchantSummary {
  collectedTodayPaise: Paise;
  oldDuesRecoveredPaise: Paise;
  todaysPurchasesPaidPaise: Paise;
  correctionsPaise: Paise;
  receiptCount: number;
}
/** Merchant counters count confirmed payments only. Historical cash corrections are listed separately. */
export function merchantSummary(s: BakiState): MerchantSummary {
  const confirmed = Object.values(s.payments).filter((p) => p.status === 'CONFIRMED');
  const byKind = (k: Allocation['kind']) =>
    sumPaise(confirmed.flatMap((p) => p.allocations.filter((a) => a.kind === k).map((a) => a.amountPaise)));
  return {
    collectedTodayPaise: sumPaise(confirmed.map((p) => p.amountPaise)),
    oldDuesRecoveredPaise: byKind('OLD_DUES'),
    todaysPurchasesPaidPaise: byKind('CURRENT_BILL'),
    correctionsPaise: sumPaise(s.corrections.map((c) => c.amountPaise)),
    receiptCount: confirmed.length,
  };
}

/** Invariant check used by tests and the readiness probe. */
export function checkInvariants(s: BakiState): string[] {
  const problems: string[] = [];
  const sum = merchantSummary(s);
  if (sum.collectedTodayPaise !== sum.oldDuesRecoveredPaise + sum.todaysPurchasesPaidPaise) problems.push('collected ≠ old + current');
  if (s.merchant.balancePaise !== s.merchant.openingBalancePaise + sum.collectedTodayPaise) problems.push('merchant balance ≠ opening + collected');
  for (const c of Object.values(s.customers)) {
    for (const i of c.items) if (i.openPaise < 0 || i.openPaise > i.amountPaise) problems.push(`item ${i.id} out of range`);
  }
  const receipts = Object.values(s.payments).filter((p) => p.receiptId).map((p) => p.receiptId);
  if (new Set(receipts).size !== receipts.length) problems.push('duplicate receipt id');
  return problems;
}
