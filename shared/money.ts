/**
 * Money is always an integer number of paise. ₹1 = 100 paise.
 * Nothing in the app stores rupees as floats.
 */
export type Paise = number;

export const PAISE_PER_RUPEE = 100;

export function isPaise(value: unknown): value is Paise {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function assertPaise(value: unknown, label = 'amount'): asserts value is Paise {
  if (!isPaise(value)) {
    throw new RangeError(`${label} must be a non-negative safe integer number of paise`);
  }
}

/** Fixture helper: whole rupees → paise. Only accepts integers. */
export function rs(rupees: number): Paise {
  if (!Number.isSafeInteger(rupees)) throw new RangeError('rs() takes whole rupees only');
  return rupees * PAISE_PER_RUPEE;
}

export function sumPaise(values: readonly Paise[]): Paise {
  let total = 0;
  for (const v of values) {
    assertPaise(v);
    total += v;
    if (!Number.isSafeInteger(total)) throw new RangeError('sum overflow');
  }
  return total;
}

/**
 * Whole-rupee floor of a percentage, computed with BigInt so it is exact.
 * capPaise = floor(verifiedPaise * pct / 100 / 100) * 100
 * e.g. 229500 paise (₹2,295) at 90% → ₹2,065.50 → floored to 206500 paise (₹2,065).
 */
export function wholeRupeePercentFloor(verifiedPaise: Paise, pct: number): Paise {
  assertPaise(verifiedPaise, 'verifiedPaise');
  if (!Number.isSafeInteger(pct) || pct < 0 || pct > 100) throw new RangeError('pct must be an integer 0–100');
  const rupeesFloor = (BigInt(verifiedPaise) * BigInt(pct)) / 10000n;
  const result = rupeesFloor * 100n;
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('cap overflow');
  return Number(result);
}

/** Basis-point percentage of an amount, floored to the paisa (used for the 6% presumptive figure). */
export function percentOfPaise(amountPaise: Paise, pct: number): Paise {
  assertPaise(amountPaise);
  return Number((BigInt(amountPaise) * BigInt(pct)) / 100n);
}

const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const inrPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹1,240 or ₹2,065.50 — paise only shown when the amount has them. Indian digit grouping. */
export function formatINR(paise: Paise): string {
  assertPaise(paise);
  const rupees = paise / PAISE_PER_RUPEE;
  return (paise % 100 === 0 ? inrWhole : inrPaise).format(rupees);
}

/** Signed variant for before/after deltas. */
export function formatSignedINR(paise: number): string {
  if (paise < 0) return `−${formatINR(-paise)}`;
  return formatINR(paise);
}

/** Text for assistive tech: "1,240 rupees" / "2,065 rupees 50 paise". */
export function spokenINR(paise: Paise): string {
  assertPaise(paise);
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const r = new Intl.NumberFormat('en-IN').format(rupees);
  return p ? `${r} rupees ${p} paise` : `${r} rupees`;
}

/** Parse a user-typed whole-rupee string ("1,500", "₹1500") to paise. Returns null if not a whole positive rupee amount. */
export function parseWholeRupees(input: string): Paise | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d{1,9}$/.test(cleaned)) return null;
  const rupees = Number(cleaned);
  if (!Number.isSafeInteger(rupees) || rupees <= 0) return null;
  return rupees * PAISE_PER_RUPEE;
}
