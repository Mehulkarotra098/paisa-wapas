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
export interface Dispute {
  id: string;
  customerId: string;
  customerName?: string;
  amountPaise: number;
  claimedDate: string;
  note: string;
  status: 'OPEN' | 'CONFIRMED' | 'REJECTED';
  createdAt: string;
  reviewedAt?: string;
  reason?: string;
  oldBeforePaise: number;
  oldAfterPaise?: number;
  oldAfterIfConfirmedPaise?: number;
}
export interface Correction {
  id: string;
  disputeId: string;
  customerId: string;
  customerName?: string;
  amountPaise: number;
  oldBeforePaise: number;
  oldAfterPaise: number;
  at: string;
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
      dispute: Dispute | null;
      lastDispute: Dispute | null;
      corrections: Correction[];
      activePayment: Payment | null;
      payments: Payment[];
      options: {
        today: { available: boolean; amountPaise: number };
        full: { available: boolean; amountPaise: number; requiresMerchantApproval: boolean };
        partial: { available: boolean; minPaise: number; maxPaise: number };
      };
      thresholdPaise: number;
      explanation: Explain;
    });

export interface MerchantView {
  runId: string;
  merchant: { name: string; balancePaise: number; openingBalancePaise: number };
  summary: { collectedTodayPaise: number; oldDuesRecoveredPaise: number; todaysPurchasesPaidPaise: number; correctionsPaise: number; receiptCount: number };
  receipts: Payment[];
  approvals: Payment[];
  otherPayments: Payment[];
  disputes: Dispute[];
  corrections: Correction[];
  customers: { id: string; name: string; openCurrentPaise: number; openOldPaise: number; payerType: 'FULL' | 'PARTS' | 'STOP'; lastPaid: string; disputed: boolean }[];
  thresholdPaise: number;
}
