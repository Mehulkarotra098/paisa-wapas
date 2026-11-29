export interface Explain {
  path: string;
  reasonCode: string;
  params: Record<string, number | string>;
  evidenceIds: string[];
}
export interface LedgerItem {
  id: string;
  kind: 'CURRENT' | 'OLD';
  label: string;
  date: string;
  amountPaise: number;
  openPaise: number;
}
export interface ItemAllocation {
  itemId: string;
  kind: 'CURRENT' | 'OLD';
  label: string;
  date: string;
  amountPaise: number;
}
export interface Allocation {
  kind: 'CURRENT_BILL' | 'OLD_DUES';
  amountPaise: number;
}
export interface Quote {
  id: string;
  choice: 'TODAY' | 'FULL' | 'PARTIAL';
  amountPaise: number;
  allocations: Allocation[];
  items: ItemAllocation[];
  remainingOldPaise: number;
  remainingCurrentPaise: number;
  quoteVersion: number;
  requiresMerchantApproval: boolean;
  expiresAt: string;
}
export interface Payment {
  id: string;
  customerId: string;
  customerName: string;
  amountPaise: number;
  allocations: Allocation[];
  items: ItemAllocation[];
  status: 'AWAITING_MERCHANT' | 'PROCESSING' | 'CONFIRMED' | 'FAILED' | 'REJECTED' | 'EXPIRED' | 'NEEDS_REVIEW';
  receiptId: string | null;
  failureCode: string | null;
  merchantDecision: { decision: string; at: string; reason?: string } | null;
  createdAt: string;
  confirmedAt: string | null;
  merchantName: string;
  expiresAt?: string;
}
export interface CashActor {
  role: 'customer' | 'cashier' | 'merchant';
  persona: string;
  name: string;
}
export type CashStatus = 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'DECLINED';
export interface CashReport {
  id: string;
  customerId: string;
  customerName: string;
  amountPaise: number;
  allocations: Allocation[];
  items: ItemAllocation[];
  handoverAt: string;
  handoverSource: 'SERVER_TIME' | 'ENTERED';
  handoverLabel: string;
  submittedAt: string;
  submittedLabel: string;
  submittedBy: CashActor;
  note: string;
  status: CashStatus;
  decisions: { decision: 'confirm' | 'dispute' | 'decline'; at: string; atLabel: string; by: CashActor; reason?: string }[];
  decidedAt?: string;
  decidedLabel: string | null;
  receiptId?: string;
  reminders: { index: number; dueAt: string; sentAt: string; dueLabel: string; sentLabel: string; superseded?: boolean }[];
  remindersSent: number;
  nextReminderLabel: string | null;
  lastReason: string | null;
  currentBeforePaise: number;
  oldBeforePaise: number;
  oldAfterPaise?: number;
  canConfirm?: boolean;
}
export type NoticeKind = 'CASH_REPORTED' | 'CASH_RECORDED_BY_STAFF' | 'CASH_REMINDER' | 'CASH_CONFIRMED' | 'CASH_DISPUTED' | 'CASH_DECLINED';
export interface ShopNotice {
  id: string;
  kind: NoticeKind;
  reportId: string;
  at: string;
  atLabel: string;
  by?: string;
  reminderIndex?: number;
  customerName: string;
  amountPaise: number;
  reportStatus: CashStatus | null;
}
export interface Balance {
  dueNowPaise: number;
  todayPaise: number;
  oldPaise: number;
  cashAwaitingPaise: number;
  cashAwaitingCount: number;
  leftIfConfirmedPaise: number;
}
export interface CashPreview {
  customer: { id: string; name: string };
  amountPaise: number;
  allocations: Allocation[];
  items: ItemAllocation[];
  handoverAt: string;
  handoverSource: 'SERVER_TIME' | 'ENTERED';
  handoverLabel: string;
  submittedBy: CashActor;
  balance: Balance;
  leftIfConfirmedPaise: number;
  matchingReport: CashReport | null;
}
export interface Clock {
  offsetMs: number;
  nowLabel: string;
}
interface Base {
  runId: string;
  checkoutRef: string;
  merchant: { name: string };
  invoiceNo: string;
}
export type Checkout =
  | (Base & { personaRequired: true; personaOption: { id: string; name: string } })
  | (Base & {
      personaRequired: false;
      customer: { id: string; name: string; payerType: 'FULL' | 'PARTS' | 'STOP' };
      suggestion: { choice: 'TODAY' | 'FULL' | 'PARTIAL'; amountPaise: number; reasonCode: string } | null;
      ledger: { ledgerVersion: number; current: LedgerItem[]; old: LedgerItem[]; openCurrentPaise: number; openOldPaise: number; totalPaise: number };
      balance: Balance;
      cash: { waiting: CashReport[]; reports: CashReport[]; lastConfirmed: CashReport | null };
      notifications: ShopNotice[];
      serverNow: { iso: string; label: string };
      activePayment: Payment | null;
      payments: Payment[];
      options: {
        today: { available: boolean; amountPaise: number };
        full: { available: boolean; amountPaise: number; requiresMerchantApproval: boolean };
        partial: { available: boolean; minPaise: number; maxPaise: number };
        cash: { available: boolean };
      };
      thresholdPaise: number;
      explanation: Explain;
    });

export interface MerchantView {
  runId: string;
  merchant: { name: string; balancePaise: number; openingBalancePaise: number };
  summary: {
    collectedTodayPaise: number;
    oldDuesRecoveredPaise: number;
    todaysPurchasesPaidPaise: number;
    cashConfirmedPaise: number;
    cashAwaitingPaise: number;
    cashAwaitingCount: number;
    receiptCount: number;
  };
  receipts: Payment[];
  approvals: Payment[];
  otherPayments: Payment[];
  cashQueue: CashReport[];
  cashHistory: CashReport[];
  notifications: ShopNotice[];
  clock: Clock;
  customers: CustomerRow[];
  thresholdPaise: number;
}
export interface CustomerRow {
  id: string;
  name: string;
  openCurrentPaise: number;
  openOldPaise: number;
  payerType: 'FULL' | 'PARTS' | 'STOP';
  lastPaid: string;
  balance: Balance;
  disputed: boolean;
}
export interface CashierView {
  runId: string;
  merchant: { name: string };
  cashier: { persona: string; name: string };
  customers: CustomerRow[];
  queue: CashReport[];
  recorded: CashReport[];
  notifications: ShopNotice[];
  clock: Clock;
}
