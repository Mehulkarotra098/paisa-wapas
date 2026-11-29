import { rs, sumPaise, wholeRupeePercentFloor, assertPaise, type Paise } from '../../shared/money.js';
import { AppError } from '../errors.js';

export const RELEASE_PCT = 90;
export const RELEASE_QUOTE_TTL_MS = Number(process.env.PW_QUOTE_TTL_MS ?? 10 * 60 * 1000);

export type PlatformId = 'swiggy' | 'rapido';
export interface Earning {
  id: string;
  platform: PlatformId;
  ref: string;
  date: string;
  amountPaise: Paise;
  state: 'ELIGIBLE' | 'REVERSED';
  reversal?: { at: string; reason: string; windowVersion: number };
}
export interface ReleaseQuote {
  id: string;
  amountPaise: Paise;
  feePaise: Paise;
  windowVersion: number;
  capPaise: Paise;
  availableBeforePaise: Paise;
  availableAfterPaise: Paise;
  underReviewPaise: Paise;
  verifiedPaise: Paise;
  earningIds: string[];
  destination: string;
  status: 'OPEN' | 'USED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}
export type ReleaseStatus = 'PROCESSING' | 'CONFIRMED' | 'FAILED';
export interface Release {
  id: string;
  quoteId: string;
  amountPaise: Paise;
  feePaise: Paise;
  status: ReleaseStatus;
  providerRef?: string;
  receiptId?: string;
  failureCode?: string;
  createdAt: string;
  confirmedAt?: string;
  balanceAfterPaise?: Paise;
}
export interface RiderDispute {
  id: string;
  earningId: string;
  amountPaise: Paise;
  evidenceRefs: string[];
  status: 'SUBMITTED_FOR_REVIEW';
  createdAt: string;
}
export interface ReconException {
  id: string;
  earningId: string;
  overReleasedPaise: Paise;
  status: 'FINANCE_REVIEW';
  createdAt: string;
  note: string;
}
export interface Spend {
  id: string;
  payee: 'mechanic';
  amountPaise: Paise;
  receiptId: string;
  createdAt: string;
  balanceAfterPaise: Paise;
}
export interface AkState {
  variant: 'normal' | 'reversed';
  rider: { id: 'imran'; name: string; balancePaise: Paise; openingBalancePaise: Paise; needPaise: Paise };
  window: { id: string; version: number; label: string; nextSettlement: string };
  earnings: Earning[];
  quotes: Record<string, ReleaseQuote>;
  releases: Record<string, Release>;
  disputes: RiderDispute[];
  exceptions: ReconException[];
  spends: Spend[];
  seq: { quote: number; release: number; receipt: number; dispute: number; exception: number; spend: number };
}

/** Deterministic, slightly varied per-trip amounts that sum exactly to `totalRupees`. */
function splitTrips(totalRupees: number, count: number, salt: number): number[] {
  const base = Math.floor(totalRupees / count);
  const out = Array.from({ length: count }, () => base);
  let rest = totalRupees - base * count;
  for (let i = 0; rest > 0; i = (i + 1) % count, rest--) out[i] += 1;
  // vary while keeping the sum: move ₹k between pairs
  for (let i = 0; i + 1 < count; i += 2) {
    const k = ((i * 7 + salt) % 9) - 4;
    if (out[i] + k > 10 && out[i + 1] - k > 10) {
      out[i] += k;
      out[i + 1] -= k;
    }
  }
  return out;
}

const DAYS = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];

export const REVERSED_ORDER_REF = '#4821';

export function seedAk(variant: 'normal' | 'reversed'): AkState {
  const earnings: Earning[] = [];
  // Swiggy: 38 deliveries = ₹1,480, including order #4821 worth ₹45.
  const swiggyOthers = splitTrips(1480 - 45, 37, 3);
  let k = 0;
  for (let i = 0; i < 38; i++) {
    const n = 4800 + i;
    if (n === 4821) {
      earnings.push({
        id: 'SW-4821',
        platform: 'swiggy',
        ref: REVERSED_ORDER_REF,
        date: '2026-11-26',
        amountPaise: rs(45),
        state: variant === 'reversed' ? 'REVERSED' : 'ELIGIBLE',
        ...(variant === 'reversed'
          ? { reversal: { at: '2026-11-27T19:40:00.000Z', reason: 'Delivery marked reversed by platform fixture', windowVersion: 1 } }
          : {}),
      });
    } else {
      earnings.push({ id: `SW-${n}`, platform: 'swiggy', ref: `#${n}`, date: DAYS[i % 7], amountPaise: rs(swiggyOthers[k++]), state: 'ELIGIBLE' });
    }
  }
  // Rapido: 22 rides = ₹860.
  splitTrips(860, 22, 5).forEach((r, i) =>
    earnings.push({ id: `RP-${7100 + i}`, platform: 'rapido', ref: `R${7100 + i}`, date: DAYS[(i + 2) % 7], amountPaise: rs(r), state: 'ELIGIBLE' }),
  );
  return {
    variant,
    rider: { id: 'imran', name: 'Imran', balancePaise: rs(120), openingBalancePaise: rs(120), needPaise: rs(1500) },
    window: { id: 'PW-W48', version: 1, label: 'Mon 23 Nov – Sun 29 Nov', nextSettlement: 'Tue 1 Dec (fixture schedule)' },
    earnings,
    quotes: {},
    releases: {},
    disputes: [],
    exceptions: [],
    spends: [],
    seq: { quote: 0, release: 0, receipt: 0, dispute: 0, exception: 0, spend: 0 },
  };
}

export interface AkSummary {
  grossPaise: Paise;
  verifiedPaise: Paise;
  underReviewPaise: Paise;
  capPaise: Paise;
  releasedPaise: Paise;
  reservedPaise: Paise;
  availablePaise: Paise;
  /** verified − released: what the rider still has coming in total */
  remainingVerifiedPaise: Paise;
  /** verified − cap: verified earnings that always wait for the scheduled settlement */
  outsideCapPaise: Paise;
  /** remainingVerified − available − reserved, never negative */
  retainedForSettlementPaise: Paise;
  byPlatform: { platform: PlatformId; count: number; grossPaise: Paise; verifiedPaise: Paise; underReviewPaise: Paise }[];
}

export function summary(s: AkState): AkSummary {
  const gross = sumPaise(s.earnings.map((e) => e.amountPaise));
  const verified = sumPaise(s.earnings.filter((e) => e.state === 'ELIGIBLE').map((e) => e.amountPaise));
  const underReview = gross - verified;
  const cap = wholeRupeePercentFloor(verified, RELEASE_PCT);
  const releases = Object.values(s.releases);
  const released = sumPaise(releases.filter((r) => r.status === 'CONFIRMED').map((r) => r.amountPaise));
  const reserved = sumPaise(releases.filter((r) => r.status === 'PROCESSING').map((r) => r.amountPaise));
  const available = Math.max(0, cap - released - reserved);
  const remainingVerified = Math.max(0, verified - released);
  const byPlatform = (['swiggy', 'rapido'] as PlatformId[]).map((p) => {
    const list = s.earnings.filter((e) => e.platform === p);
    const g = sumPaise(list.map((e) => e.amountPaise));
    const v = sumPaise(list.filter((e) => e.state === 'ELIGIBLE').map((e) => e.amountPaise));
    return { platform: p, count: list.length, grossPaise: g, verifiedPaise: v, underReviewPaise: g - v };
  });
  return {
    grossPaise: gross,
    verifiedPaise: verified,
    underReviewPaise: underReview,
    capPaise: cap,
    releasedPaise: released,
    reservedPaise: reserved,
    availablePaise: available,
    remainingVerifiedPaise: remainingVerified,
    outsideCapPaise: verified - cap,
    retainedForSettlementPaise: Math.max(0, remainingVerified - available - reserved),
    byPlatform,
  };
}

export function validateReleaseAmount(s: AkState, amountPaise: Paise): void {
  assertPaise(amountPaise);
  if (amountPaise <= 0) throw new AppError('AMOUNT_TOO_LOW', 422, 'Enter an amount above zero.');
  if (amountPaise % 100 !== 0) throw new AppError('WHOLE_RUPEES_ONLY', 422, 'Enter a whole rupee amount.');
  const sum = summary(s);
  if (amountPaise > sum.availablePaise) {
    throw new AppError('ABOVE_AVAILABLE', 422, 'That is more than is available to release right now.', false, {
      availablePaise: sum.availablePaise,
    });
  }
}

/** A reversal arriving after money was already released never debits the rider: it raises a finance exception. */
export function applyReversal(s: AkState, earningId: string, at: string): { exception?: ReconException } {
  const e = s.earnings.find((x) => x.id === earningId);
  if (!e) throw new AppError('EARNING_NOT_FOUND', 404, 'Earning record not found.');
  if (e.state === 'REVERSED') throw new AppError('ALREADY_REVERSED', 409, 'This earning is already reversed.');
  s.window.version += 1;
  e.state = 'REVERSED';
  e.reversal = { at, reason: 'Delivery marked reversed by platform fixture', windowVersion: s.window.version };
  for (const q of Object.values(s.quotes)) if (q.status === 'OPEN') q.status = 'EXPIRED';
  const sum = summary(s);
  if (sum.releasedPaise > sum.capPaise) {
    s.seq.exception += 1;
    const ex: ReconException = {
      id: `RECON-${String(s.seq.exception).padStart(3, '0')}`,
      earningId,
      overReleasedPaise: sum.releasedPaise - sum.capPaise,
      status: 'FINANCE_REVIEW',
      createdAt: at,
      note: 'Reversal received after a confirmed release. Receipt kept; no automatic debit.',
    };
    s.exceptions.push(ex);
    return { exception: ex };
  }
  return {};
}

export function checkAkInvariants(s: AkState): string[] {
  const out: string[] = [];
  const sum = summary(s);
  const spent = sumPaise(s.spends.map((x) => x.amountPaise));
  if (s.rider.balancePaise !== s.rider.openingBalancePaise + sum.releasedPaise - spent) out.push('rider balance ≠ opening + released − spent');
  if (sum.availablePaise < 0) out.push('negative available');
  const receipts = Object.values(s.releases).filter((r) => r.receiptId).map((r) => r.receiptId);
  if (new Set(receipts).size !== receipts.length) out.push('duplicate receipt');
  return out;
}
