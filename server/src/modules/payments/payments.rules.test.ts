import { describe, expect, it } from 'vitest';
import {
  assertAmountFits,
  assertPaymentAllowed,
  assertRefundAllowed,
  depositRequiredCents,
  refundableCents,
  shouldAutoConfirm,
  summarize,
  type LedgerRow,
} from './payments.rules';

const pay = (amountCents: number, status: LedgerRow['status'] = 'SUCCEEDED'): LedgerRow => ({ type: 'PAYMENT', status, amountCents });
const refund = (amountCents: number, status: LedgerRow['status'] = 'SUCCEEDED'): LedgerRow => ({ type: 'REFUND', status, amountCents });

describe('summarize (the booking balance)', () => {
  it('nothing paid yet', () => {
    expect(summarize(20000, [])).toEqual({ totalCents: 20000, paidCents: 0, refundedCents: 0, netPaidCents: 0, balanceCents: 20000, state: 'UNPAID' });
  });
  it('part paid, then fully paid, to the cent', () => {
    expect(summarize(20000, [pay(5999)])).toMatchObject({ netPaidCents: 5999, balanceCents: 14001, state: 'PARTIALLY_PAID' });
    expect(summarize(20000, [pay(5999), pay(14001)])).toMatchObject({ netPaidCents: 20000, balanceCents: 0, state: 'PAID' });
  });
  it('refunds reduce what is held and bring the balance back', () => {
    expect(summarize(20000, [pay(20000), refund(1000)])).toMatchObject({ paidCents: 20000, refundedCents: 1000, netPaidCents: 19000, balanceCents: 1000, state: 'PARTIALLY_PAID' });
  });
  it('everything paid then everything refunded = REFUNDED (not UNPAID: money did move)', () => {
    expect(summarize(20000, [pay(20000), refund(20000)])).toMatchObject({ netPaidCents: 0, balanceCents: 20000, state: 'REFUNDED' });
  });
  it('payments that did not succeed never count', () => {
    expect(summarize(20000, [pay(20000, 'PENDING'), pay(20000, 'FAILED')])).toMatchObject({ paidCents: 0, state: 'UNPAID' });
    expect(summarize(20000, [pay(20000), refund(5000, 'PENDING')])).toMatchObject({ refundedCents: 0, netPaidCents: 20000 });
  });
  it('a payment marked REFUNDED (fully given back) still counts as money paid; its refund rows cancel it out', () => {
    expect(summarize(20000, [pay(20000, 'REFUNDED'), refund(20000)])).toMatchObject({ paidCents: 20000, refundedCents: 20000, netPaidCents: 0, state: 'REFUNDED' });
  });
  it('the balance is never negative, and a zero-total booking counts as paid once anything is held', () => {
    expect(summarize(10000, [pay(12000)]).balanceCents).toBe(0);
    expect(summarize(0, []).state).toBe('UNPAID');
  });
});

describe('depositRequiredCents', () => {
  it.each([
    [20000, 30, 6000],
    [33000, 30, 9900],
    [10001, 30, 3001], // 3000.3 -> rounded UP
    [1, 30, 1], // 0.3 -> up to 1 cent
    [20000, 100, 20000],
    [20000, 0, 0],
    [12345, 50, 6173], // 6172.5 -> up
  ])('%i cents at %i percent = %i cents', (total, percent, expected) => {
    expect(depositRequiredCents(total, percent)).toBe(expected);
  });
});

describe('assertPaymentAllowed', () => {
  it.each([
    ['PENDING', true], ['CONFIRMED', true], ['CHECKED_IN', true], ['CHECKED_OUT', true],
    ['CANCELLED', false], ['NO_SHOW', false],
  ] as const)('%s -> allowed: %s', (status, allowed) => {
    if (allowed) expect(() => assertPaymentAllowed(status)).not.toThrow();
    else expect(() => assertPaymentAllowed(status)).toThrow(/cannot take payments/);
  });
});

describe('assertAmountFits (no overpaying)', () => {
  it('the exact balance is fine, one cent more is not', () => {
    expect(() => assertAmountFits(14000, 14000)).not.toThrow();
    expect(() => assertAmountFits(14001, 14000)).toThrow(/more than the balance still due \(140\.00\)/);
    expect(() => assertAmountFits(1, 14000)).not.toThrow();
  });
  it('nothing left to pay', () => {
    expect(() => assertAmountFits(1, 0)).toThrow(/nothing left to pay/);
  });
});

describe('shouldAutoConfirm', () => {
  const base = { status: 'PENDING', checkIn: '2027-03-10', today: '2027-03-01', netPaidCents: 6000, depositCents: 6000 } as const;
  it('deposit reached exactly -> yes; one cent short -> no', () => {
    expect(shouldAutoConfirm(base)).toBe(true);
    expect(shouldAutoConfirm({ ...base, netPaidCents: 5999 })).toBe(false);
    expect(shouldAutoConfirm({ ...base, netPaidCents: 99999 })).toBe(true);
  });
  it('only PENDING bookings are confirmed (never re-open or touch other statuses)', () => {
    for (const status of ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const)
      expect(shouldAutoConfirm({ ...base, status })).toBe(false);
  });
  it('a booking whose arrival day has passed is not confirmed by a payment', () => {
    expect(shouldAutoConfirm({ ...base, today: '2027-03-10' })).toBe(true); // arriving today is fine
    expect(shouldAutoConfirm({ ...base, today: '2027-03-11' })).toBe(false);
  });
  it('a 0% deposit confirms on any payment', () => {
    expect(shouldAutoConfirm({ ...base, netPaidCents: 1, depositCents: 0 })).toBe(true);
  });
});

describe('refunds', () => {
  const payment = { type: 'PAYMENT', status: 'SUCCEEDED', amountCents: 14000 } as const;
  it('refundableCents = what was paid minus what was already given back', () => {
    expect(refundableCents(payment, 0)).toBe(14000);
    expect(refundableCents(payment, 1000)).toBe(13000);
    expect(refundableCents(payment, 14000)).toBe(0);
    expect(refundableCents({ ...payment, status: 'FAILED' }, 0)).toBe(0);
    expect(refundableCents({ ...payment, type: 'REFUND' }, 0)).toBe(0);
  });
  it('allows up to the refundable amount, not a cent more', () => {
    expect(() => assertRefundAllowed(payment, 13000, 13000)).not.toThrow();
    expect(() => assertRefundAllowed(payment, 13000, 13001)).toThrow(/Only 130\.00 of this payment/);
  });
  it('refuses refunds of refunds, failed payments and fully refunded payments', () => {
    expect(() => assertRefundAllowed({ type: 'REFUND', status: 'SUCCEEDED' }, 0, 100)).toThrow(/not a refund/);
    expect(() => assertRefundAllowed({ type: 'PAYMENT', status: 'FAILED' }, 14000, 100)).toThrow(/FAILED payment/);
    expect(() => assertRefundAllowed({ type: 'PAYMENT', status: 'REFUNDED' }, 0, 100)).toThrow(/already been refunded in full/);
    expect(() => assertRefundAllowed(payment, 0, 100)).toThrow(/already been refunded in full/);
  });
});
