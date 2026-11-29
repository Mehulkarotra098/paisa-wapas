import { assertPaise, rs, sumPaise, type Paise } from '../../shared/money.js';
import { AppError } from '../errors.js';
import { istDate } from '../../shared/time.js';
import { SCRIPTED_PHONES, maskPhone, seedCustomerBook } from './customer-book.js';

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
  /** masked, e.g. +91 XXXXX X1234 */
  phone?: string;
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
/* ---------------- cash reports (two-sided confirmation) ---------------- */
export type CashStatus = 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'DECLINED';
export type CashSubmitterRole = 'customer' | 'cashier';
export type CashDeciderRole = 'merchant' | 'cashier';
export interface Actor<R extends string = string> {
  role: R;
  persona: string;
  name: string;
}
export interface CashDecision {
  decision: 'confirm' | 'dispute' | 'decline';
  /** server time of the decision */
  at: string;
  by: Actor<CashDeciderRole>;
  reason?: string;
}
export interface CashReminder {
  /** 0 = 30 min, 1 = 2 h, 2+ = daily */
  index: number;
  dueAt: string;
  /** when the app first saw it due (demo clock) */
  sentAt: string;
  /** several fell due at once: only the latest was announced */
  superseded?: boolean;
}
export interface CashReport {
  /** shared reference: shown on the report and reused as the confirmed receipt id */
  id: string;
  customerId: string;
  amountPaise: Paise;
  allocations: Allocation[];
  items: ItemAllocation[];
  /** when the cash changed hands, as reported (server time by default, or an entered earlier time) */
  handoverAt: string;
  handoverSource: 'SERVER_TIME' | 'ENTERED';
  /** when the report reached the server (never edited) */
  submittedAt: string;
  submittedBy: Actor<CashSubmitterRole>;
  note: string;
  status: CashStatus;
  decisions: CashDecision[];
  /** time of the latest shop decision */
  decidedAt?: string;
  receiptId?: string;
  reminders: CashReminder[];
  currentBeforePaise: Paise;
  oldBeforePaise: Paise;
  oldAfterPaise?: Paise;
}
export type NoticeKind = 'CASH_REPORTED' | 'CASH_RECORDED_BY_STAFF' | 'CASH_REMINDER' | 'CASH_CONFIRMED' | 'CASH_DISPUTED' | 'CASH_DECLINED';
/** In-app notification. `to` is 'shop' (owner and authorised cashiers) or a customer persona. */
export interface ShopNotice {
  id: string;
  to: 'shop' | `customer:${string}`;
  kind: NoticeKind;
  reportId: string;
  at: string;
  by?: string;
  reminderIndex?: number;
}
export interface BakiState {
  merchant: { id: string; name: string; balancePaise: Paise; openingBalancePaise: Paise };
  customers: Record<string, Customer>;
  checkouts: Record<string, Checkout>;
  quotes: Record<string, Quote>;
  payments: Record<string, Payment>;
  cashReports: Record<string, CashReport>;
  notifications: ShopNotice[];
  /** demo clock offset (presenter control) used only to show the reminder schedule; real times are never changed */
  clock: { offsetMs: number };
  seq: { quote: number; payment: number; receipt: number; cash: number; notice: number };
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
  for (const id of CUSTOMER_IDS) customers[id].phone = maskPhone(SCRIPTED_PHONES[id]);
  // the rest of the shop's book: no activity today, so today's totals are unchanged
  Object.assign(customers, seedCustomerBook());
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
    cashReports: {},
    notifications: [],
    clock: { offsetMs: 0 },
    seq: { quote: 0, payment: 0, receipt: 0, cash: 0, notice: 0 },
  };
}

export function openCurrent(c: Customer): Paise {
  return sumPaise(c.items.filter((i) => i.kind === 'CURRENT').map((i) => i.openPaise));
}
export function openOld(c: Customer): Paise {
  return sumPaise(c.items.filter((i) => i.kind === 'OLD').map((i) => i.openPaise));
}
/** Older stored runs (before cash reports) get the new fields. */
export function ensureShape(s: BakiState): BakiState {
  s.cashReports ??= {};
  s.notifications ??= [];
  s.clock ??= { offsetMs: 0 };
  s.seq.cash ??= 0;
  s.seq.notice ??= 0;
  return s;
}
/** Cash reports still waiting for the shop (pending or disputed). Their ledger lines are reserved. */
export function activeCash(s: BakiState, customerId: string): CashReport[] {
  return Object.values(s.cashReports)
    .filter((r) => r.customerId === customerId && (r.status === 'PENDING' || r.status === 'DISPUTED'))
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}
export function cashHeld(s: BakiState, customerId: string): boolean {
  return activeCash(s, customerId).length > 0;
}
/** A copy of the customer with reserved (reported, unconfirmed cash) amounts taken out of each open line. */
export function unreservedCustomer(s: BakiState, c: Customer): Customer {
  const res = new Map<string, Paise>();
  for (const r of activeCash(s, c.id)) for (const i of r.items) res.set(i.itemId, (res.get(i.itemId) ?? 0) + i.amountPaise);
  return { ...c, items: c.items.map((i) => ({ ...i, openPaise: Math.max(0, i.openPaise - (res.get(i.id) ?? 0)) })) };
}
export interface Balance {
  /** the ledger as it stands: what is owed right now */
  dueNowPaise: Paise;
  todayPaise: Paise;
  oldPaise: Paise;
  /** cash reported but not yet confirmed by the shop (does not reduce Due now) */
  cashAwaitingPaise: Paise;
  cashAwaitingCount: number;
  /** what would still be owed if every waiting report is confirmed */
  leftIfConfirmedPaise: Paise;
}
/** The one balance used by checkout, the customer ledger, the cashier screen and the merchant dashboard. */
export function balanceOf(s: BakiState, customerId: string): Balance {
  const c = s.customers[customerId];
  const today = openCurrent(c);
  const old = openOld(c);
  const waiting = activeCash(s, customerId);
  const awaiting = sumPaise(waiting.map((r) => r.amountPaise));
  return {
    dueNowPaise: today + old,
    todayPaise: today,
    oldPaise: old,
    cashAwaitingPaise: awaiting,
    cashAwaitingCount: waiting.length,
    leftIfConfirmedPaise: today + old - awaiting,
  };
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
 * While reported cash is waiting for the shop only today's bill can be paid (the rest is held until the shop decides).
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
      throw new AppError('CASH_PENDING', 422, 'Part of your balance is waiting for the shop to confirm your cash. You can pay today\'s bill now.');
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

/**
 * How reported cash would be applied: today's bill first, then old dues oldest first, using only lines that
 * existed on the handover date (cash handed over on Tuesday can't pay a bill from Sunday) and only amounts
 * not already reserved by another waiting report. Pass the unreserved customer.
 */
export function allocateCash(c: Customer, amountPaise: Paise, handoverAt: string): AllocationResult {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new AppError('AMOUNT_INVALID', 422, 'Enter the cash amount in whole rupees.');
  if (amountPaise % 100 !== 0) throw new AppError('WHOLE_RUPEES_ONLY', 422, 'Enter a whole rupee amount.');
  const day = istDate(handoverAt);
  const eligible = allocationOrder(c).filter((i) => i.openPaise > 0 && i.date <= day);
  const room = sumPaise(eligible.map((i) => i.openPaise));
  if (room === 0) throw new AppError('NOTHING_OPEN_THEN', 422, 'Nothing was owed on that date, so there is nothing for this cash to clear.');
  if (amountPaise > room) throw new AppError('CASH_TOO_LARGE', 422, 'That is more than was owed on that date.', false, { maxPaise: room });
  let left = amountPaise;
  const items: ItemAllocation[] = [];
  for (const i of eligible) {
    if (left === 0) break;
    const take = Math.min(left, i.openPaise);
    items.push({ itemId: i.id, kind: i.kind, label: i.label, date: i.date, amountPaise: take });
    left -= take;
  }
  const curPaid = sumPaise(items.filter((x) => x.kind === 'CURRENT').map((x) => x.amountPaise));
  const oldPaid = sumPaise(items.filter((x) => x.kind === 'OLD').map((x) => x.amountPaise));
  const allocations: Allocation[] = [];
  if (curPaid) allocations.push({ kind: 'CURRENT_BILL', amountPaise: curPaid });
  if (oldPaid) allocations.push({ kind: 'OLD_DUES', amountPaise: oldPaid });
  return { amountPaise, allocations, items, remainingOldPaise: openOld(c) - oldPaid, remainingCurrentPaise: openCurrent(c) - curPaid };
}

/* ---------------- reminders: 30 min, 2 h, then daily while pending ---------------- */
const MIN = 60_000;
const HOUR = 60 * MIN;
export function reminderDueAt(submittedAt: string, index: number): string {
  const offset = index === 0 ? 30 * MIN : index === 1 ? 2 * HOUR : (index - 1) * 24 * HOUR;
  return new Date(Date.parse(submittedAt) + offset).toISOString();
}
/** The next reminder still to come for a pending report (null once it is confirmed, disputed or declined). */
export function nextReminder(r: CashReport): { index: number; dueAt: string } | null {
  if (r.status !== 'PENDING') return null;
  const index = r.reminders.length ? Math.max(...r.reminders.map((x) => x.index)) + 1 : 0;
  return { index, dueAt: reminderDueAt(r.submittedAt, index) };
}
export function remindersDue(s: BakiState, nowMs: number): boolean {
  return Object.values(s.cashReports ?? {}).some((r) => {
    const n = nextReminder(r);
    return n !== null && Date.parse(n.dueAt) <= nowMs;
  });
}
/**
 * Records every reminder that has fallen due, once. Keyed by report + index, so a refresh, a second server
 * instance or a restart can never send the same reminder twice. Several due at once (nobody opened the app)
 * are all recorded but announced as one notification. Returns true if anything changed.
 */
export function syncReminders(s: BakiState, nowMs: number, newId: () => string): boolean {
  let changed = false;
  for (const r of Object.values(s.cashReports)) {
    const fresh: CashReminder[] = [];
    for (let guard = 0; guard < 400; guard++) {
      const n = nextReminder(r);
      if (!n || Date.parse(n.dueAt) > nowMs) break;
      const rem: CashReminder = { index: n.index, dueAt: n.dueAt, sentAt: new Date(nowMs).toISOString() };
      r.reminders.push(rem);
      fresh.push(rem);
    }
    if (!fresh.length) continue;
    changed = true;
    for (const f of fresh.slice(0, -1)) f.superseded = true;
    const last = fresh[fresh.length - 1];
    s.notifications.push({ id: newId(), to: 'shop', kind: 'CASH_REMINDER', reportId: r.id, at: last.sentAt, reminderIndex: last.index });
  }
  return changed;
}

export interface MerchantSummary {
  collectedTodayPaise: Paise;
  oldDuesRecoveredPaise: Paise;
  todaysPurchasesPaidPaise: Paise;
  /** cash confirmed by the shop (any handover date): never mixed into the UPI totals above */
  cashConfirmedPaise: Paise;
  cashAwaitingPaise: Paise;
  cashAwaitingCount: number;
  receiptCount: number;
}
/** Merchant counters count confirmed UPI payments only. Confirmed cash is listed separately. */
export function merchantSummary(s: BakiState): MerchantSummary {
  const confirmed = Object.values(s.payments).filter((p) => p.status === 'CONFIRMED');
  const byKind = (k: Allocation['kind']) =>
    sumPaise(confirmed.flatMap((p) => p.allocations.filter((a) => a.kind === k).map((a) => a.amountPaise)));
  return {
    collectedTodayPaise: sumPaise(confirmed.map((p) => p.amountPaise)),
    oldDuesRecoveredPaise: byKind('OLD_DUES'),
    todaysPurchasesPaidPaise: byKind('CURRENT_BILL'),
    cashConfirmedPaise: sumPaise(Object.values(s.cashReports).filter((r) => r.status === 'CONFIRMED').map((r) => r.amountPaise)),
    cashAwaitingPaise: sumPaise(Object.values(s.cashReports).filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED').map((r) => r.amountPaise)),
    cashAwaitingCount: Object.values(s.cashReports).filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED').length,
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
  for (const c of Object.values(s.customers)) {
    for (const i of c.items) {
      const reserved = sumPaise(activeCash(s, c.id).flatMap((r) => r.items.filter((x) => x.itemId === i.id).map((x) => x.amountPaise)));
      if (reserved > i.openPaise) problems.push(`item ${i.id} reserved beyond its open amount`);
    }
  }
  const receipts = [
    ...Object.values(s.payments).filter((p) => p.receiptId).map((p) => p.receiptId),
    ...Object.values(s.cashReports).filter((r) => r.receiptId).map((r) => r.receiptId),
  ];
  if (new Set(receipts).size !== receipts.length) problems.push('duplicate receipt id');
  for (const r of Object.values(s.cashReports)) {
    if ((r.status === 'CONFIRMED') !== Boolean(r.receiptId)) problems.push(`cash ${r.id} receipt/status mismatch`);
    if (r.receiptId && r.receiptId !== r.id) problems.push(`cash ${r.id} receipt does not reuse the shared reference`);
    if (sumPaise(r.items.map((i) => i.amountPaise)) !== r.amountPaise) problems.push(`cash ${r.id} allocation ≠ amount`);
  }
  return problems;
}

/* ---------------- customer book (merchant) ---------------- */
export type BookFilter = 'all' | 'owes' | 'paid' | 'stopped' | 'cash';
export type BookSort = 'owed' | 'name' | 'lastPaid';
export const BOOK_FILTERS: BookFilter[] = ['all', 'owes', 'paid', 'stopped', 'cash'];
export const BOOK_SORTS: BookSort[] = ['owed', 'name', 'lastPaid'];

function bookMatches(s: BakiState, c: Customer, f: BookFilter): boolean {
  const b = balanceOf(s, c.id);
  if (f === 'owes') return b.dueNowPaise > 0;
  if (f === 'paid') return b.dueNowPaise === 0;
  if (f === 'stopped') return c.payerType === 'STOP';
  if (f === 'cash') return b.cashAwaitingCount > 0;
  return true;
}

/** Search, filter and sort the book on the server; every count and total is computed here. */
export function customerBook(s: BakiState, opts: { q?: string; filter?: BookFilter; sort?: BookSort }) {
  const filter = opts.filter && BOOK_FILTERS.includes(opts.filter) ? opts.filter : 'all';
  const sort = opts.sort && BOOK_SORTS.includes(opts.sort) ? opts.sort : 'owed';
  const q = (opts.q ?? '').trim().toLowerCase().slice(0, 40);
  const all = Object.values(s.customers);
  const searched = q ? all.filter((c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').replace(/\D/g, '').endsWith(q.replace(/\D/g, '') || '§')) : all;
  const counts = Object.fromEntries(BOOK_FILTERS.map((f) => [f, searched.filter((c) => bookMatches(s, c, f)).length])) as Record<BookFilter, number>;
  const rows = searched
    .filter((c) => bookMatches(s, c, filter))
    .map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? '', payerType: c.payerType, lastPaid: c.lastPaid, balance: balanceOf(s, c.id) }))
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'lastPaid'
          ? a.lastPaid.localeCompare(b.lastPaid) || a.name.localeCompare(b.name)
          : b.balance.dueNowPaise - a.balance.dueNowPaise || a.name.localeCompare(b.name),
    );
  const sumOf = (list: { balance: Balance }[], k: keyof Balance) => sumPaise(list.map((r) => r.balance[k] as number));
  const everyone = all.map((c) => ({ balance: balanceOf(s, c.id) }));
  return {
    q,
    filter,
    sort,
    counts,
    rows,
    shown: { count: rows.length, dueNowPaise: sumOf(rows, 'dueNowPaise'), cashAwaitingPaise: sumOf(rows, 'cashAwaitingPaise') },
    book: {
      customers: all.length,
      dueNowPaise: sumOf(everyone, 'dueNowPaise'),
      oldPaise: sumOf(everyone, 'oldPaise'),
      todayPaise: sumOf(everyone, 'todayPaise'),
      cashAwaitingPaise: sumOf(everyone, 'cashAwaitingPaise'),
      owing: everyone.filter((r) => r.balance.dueNowPaise > 0).length,
    },
  };
}
