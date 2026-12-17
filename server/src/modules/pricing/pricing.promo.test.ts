import { describe, expect, it } from 'vitest';
import { applyPromo, PROMO_NOT_VALID, type PromoRule } from './pricing.promo';

const NOW = new Date('2026-12-16T10:00:00Z');
const promo = (o: Partial<PromoRule> = {}): PromoRule => ({
  code: 'SUMMER10',
  discountType: 'PERCENTAGE',
  discountValue: 10,
  minNights: null,
  validFrom: new Date('2026-12-01T00:00:00Z'),
  validUntil: new Date('2026-12-31T23:59:59.999Z'),
  maxUses: null,
  usedCount: 0,
  isActive: true,
  ...o,
});
const apply = (p: PromoRule | null, o: { nights?: number; subtotalCents?: number; now?: Date } = {}) =>
  applyPromo(p, { nights: 3, subtotalCents: 33000, now: NOW, ...o });
const discount = (r: ReturnType<typeof apply>) => (r.applied ? r.discountCents : null);

describe('discount amounts', () => {
  it('percentage: 10% of 330.00 = 33.00', () => {
    expect(discount(apply(promo()))).toBe(3300);
  });
  it('percentage rounds half-up to the cent: 12.5% of 99.99 = 12.50', () => {
    expect(discount(apply(promo({ discountValue: 12.5 }), { subtotalCents: 9999 }))).toBe(1250);
  });
  it('percentage is exact at the half-cent: 17.5% of 13.00 = 2.275 -> 2.28 (plain floats give 2.27)', () => {
    expect(discount(apply(promo({ discountValue: 17.5 }), { subtotalCents: 1300 }))).toBe(228);
  });
  it('percentage with decimals: 33.33% of 100.00 = 33.33', () => {
    expect(discount(apply(promo({ discountValue: 33.33 }), { subtotalCents: 10000 }))).toBe(3333);
  });
  it('100% takes the whole price', () => {
    expect(discount(apply(promo({ discountValue: 100 })))).toBe(33000);
  });
  it('fixed: 25.00 off', () => {
    expect(discount(apply(promo({ discountType: 'FIXED', discountValue: 25 })))).toBe(2500);
  });
  it('fixed with cents: 25.10 off (no float drift)', () => {
    expect(discount(apply(promo({ discountType: 'FIXED', discountValue: 25.1 })))).toBe(2510);
  });
  it('a fixed discount can never be bigger than the price', () => {
    expect(discount(apply(promo({ discountType: 'FIXED', discountValue: 500 })))).toBe(33000);
  });
});

describe('when a code is not usable', () => {
  it('unknown code', () => {
    expect(apply(null)).toEqual({ applied: false, reason: PROMO_NOT_VALID });
  });
  it('switched off, expired, not started yet and used up all give the SAME vague reason', () => {
    const reasons = [
      apply(promo({ isActive: false })),
      apply(promo({ validUntil: new Date(NOW.getTime() - 1) })),
      apply(promo({ validFrom: new Date(NOW.getTime() + 1) })),
      apply(promo({ maxUses: 5, usedCount: 5 })),
      apply(null),
    ];
    for (const r of reasons) expect(r).toEqual({ applied: false, reason: PROMO_NOT_VALID });
  });
  it('the first and last valid moments still work', () => {
    expect(apply(promo({ validFrom: NOW })).applied).toBe(true);
    expect(apply(promo({ validUntil: NOW })).applied).toBe(true);
  });
  it('one use left still works; unlimited codes ignore the counter', () => {
    expect(apply(promo({ maxUses: 5, usedCount: 4 })).applied).toBe(true);
    expect(apply(promo({ maxUses: null, usedCount: 100000 })).applied).toBe(true);
  });
  it('minimum nights: tells the guest how to fix it', () => {
    const tooShort = apply(promo({ minNights: 3 }), { nights: 2 });
    expect(tooShort.applied).toBe(false);
    expect(tooShort.applied === false && tooShort.reason).toMatch(/at least 3 nights/);
    expect(apply(promo({ minNights: 3 }), { nights: 3 }).applied).toBe(true);
  });
});
