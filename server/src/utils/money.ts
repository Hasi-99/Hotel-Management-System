// All money maths in the app is done in whole CENTS (integers), never in decimals.
// 0.1 + 0.2 is 0.30000000000000004 in JavaScript; 10 cents + 20 cents is always 30 cents.

// A Prisma Decimal (or anything with toFixed) -> cents.  "120.50" -> 12050
export function decimalToCents(value: { toFixed(digits: number): string }): number {
  return Number(value.toFixed(2).replace('.', ''));
}

// cents -> "120.50"  (a string, so it can never turn into 120.49999999999999)
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// `percent`% of an amount in cents, rounded half-up to a whole cent. `percent` may have 2 decimals.
// Example: 12.5% of 9999 cents (99.99) = 1249.875 -> 1250 cents.
// Uses BigInt so even the largest allowed prices can't overflow JavaScript's safe-integer range.
export function percentOfCents(cents: number, percent: number): number {
  const hundredths = Math.round(percent * 100); // 12.5 -> 1250
  return Number((BigInt(cents) * BigInt(hundredths) + 5000n) / 10000n);
}
