import { describe, expect, it } from 'vitest';
import { holdCutoff, holdExpiresAt, resolveOlderThanMinutes } from './bookings.holds.rules';

const created = new Date('2027-03-01T10:00:00.000Z');
const base = { status: 'PENDING', createdAt: created, holdMinutes: 1440, hasMoneyPaid: false } as const;

describe('holdExpiresAt', () => {
  it('an unpaid PENDING booking holds its room for holdMinutes after it was created', () => {
    expect(holdExpiresAt(base)?.toISOString()).toBe('2027-03-02T10:00:00.000Z');
    expect(holdExpiresAt({ ...base, holdMinutes: 60 })?.toISOString()).toBe('2027-03-01T11:00:00.000Z');
  });
  it('no deadline once there is any money on it', () => {
    expect(holdExpiresAt({ ...base, hasMoneyPaid: true })).toBeNull();
  });
  it('no deadline for any status other than PENDING', () => {
    for (const status of ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const)
      expect(holdExpiresAt({ ...base, status })).toBeNull();
  });
  it('no deadline when expiry is switched off (0 minutes)', () => {
    expect(holdExpiresAt({ ...base, holdMinutes: 0 })).toBeNull();
  });
});

describe('holdCutoff', () => {
  it('is "now" minus the age limit', () => {
    const now = new Date('2027-03-02T12:00:00.000Z');
    expect(holdCutoff(now, 60).toISOString()).toBe('2027-03-02T11:00:00.000Z');
    expect(holdCutoff(now, 1440).toISOString()).toBe('2027-03-01T12:00:00.000Z');
    expect(holdCutoff(now, 0).toISOString()).toBe(now.toISOString());
  });
});

describe('resolveOlderThanMinutes', () => {
  it('uses the configured age normally', () => {
    expect(resolveOlderThanMinutes({ configured: 1440, isProduction: true })).toBe(1440);
    expect(resolveOlderThanMinutes({ configured: 60, isProduction: false })).toBe(60);
  });
  it('refuses when automatic expiry is switched off and no age was asked for', () => {
    expect(() => resolveOlderThanMinutes({ configured: 0, isProduction: false })).toThrow(/switched off/);
  });
  it('outside production an explicit age wins (even 0 = everything unpaid)', () => {
    expect(resolveOlderThanMinutes({ requested: 0, configured: 1440, isProduction: false })).toBe(0);
    expect(resolveOlderThanMinutes({ requested: 5, configured: 0, isProduction: false })).toBe(5);
  });
  it('in production an explicit age is refused, so one request can never wipe out all unpaid bookings', () => {
    expect(() => resolveOlderThanMinutes({ requested: 0, configured: 1440, isProduction: true })).toThrow(/outside production/);
    expect(() => resolveOlderThanMinutes({ requested: 60, configured: 1440, isProduction: true })).toThrow(/outside production/);
  });
});
