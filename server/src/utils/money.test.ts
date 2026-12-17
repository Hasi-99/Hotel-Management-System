import { describe, expect, it } from 'vitest';
import { decimalToCents, formatCents, percentOfCents } from './money';

describe('formatCents', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [99, '0.99'],
    [100, '1.00'],
    [12050, '120.50'],
    [249_999_999_975, '2499999999.75'],
    [-5, '-0.05'],
  ])('%i cents -> %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });
});

describe('decimalToCents', () => {
  it('converts a Decimal-like value', () => {
    expect(decimalToCents({ toFixed: () => '120.50' })).toBe(12050);
    expect(decimalToCents({ toFixed: () => '0.07' })).toBe(7);
  });
});

describe('percentOfCents', () => {
  it('rounds half-up to a whole cent', () => {
    expect(percentOfCents(9999, 12.5)).toBe(1250); // 1249.875
    expect(percentOfCents(10000, 33.33)).toBe(3333);
    expect(percentOfCents(1, 50)).toBe(1); // 0.5 -> 1
    expect(percentOfCents(3, 10)).toBe(0); // 0.3 -> 0
  });
  it('handles 0% and 100%', () => {
    expect(percentOfCents(12345, 0)).toBe(0);
    expect(percentOfCents(12345, 100)).toBe(12345);
  });
});
