import { describe, expect, it } from 'vitest';
import {
  assertGuestsFit,
  generateReference,
  isExclusionViolation,
  isReferenceCollision,
  resolveGuestId,
} from './bookings.rules';

describe('resolveGuestId', () => {
  const guest = { id: 'g1', role: 'GUEST' };
  it('a guest books for themselves', () => {
    expect(resolveGuestId(guest)).toBe('g1');
    expect(resolveGuestId(guest, 'g1')).toBe('g1');
  });
  it('a guest can NOT book for somebody else', () => {
    expect(() => resolveGuestId(guest, 'g2')).toThrow(/only make bookings for yourself/);
  });
  it.each(['RECEPTIONIST', 'ADMIN'])('%s must say who the guest is', (role) => {
    expect(() => resolveGuestId({ id: 's1', role })).toThrow(/guestId is required/);
    expect(resolveGuestId({ id: 's1', role }, 'g9')).toBe('g9');
  });
});

describe('assertGuestsFit', () => {
  it('allows up to the capacity', () => {
    expect(() => assertGuestsFit(2, 0, 2)).not.toThrow();
    expect(() => assertGuestsFit(2, 2, 4)).not.toThrow();
    expect(() => assertGuestsFit(1, 0, 1)).not.toThrow();
  });
  it('rejects one over the capacity (adults and children both count)', () => {
    expect(() => assertGuestsFit(3, 0, 2)).toThrow(/at most 2 guests/);
    expect(() => assertGuestsFit(2, 1, 2)).toThrow(/at most 2 guests/);
    expect(() => assertGuestsFit(2, 0, 1)).toThrow(/at most 1 guest$/);
  });
});

describe('isExclusionViolation', () => {
  it('recognises the database refusing an overlapping booking, however Prisma wraps it', () => {
    expect(isExclusionViolation(new Error('conflicting key value violates exclusion constraint "booking_no_overlap"'))).toBe(true);
    expect(isExclusionViolation({ message: 'Invalid `prisma.booking.create()` ... exclusion constraint' })).toBe(true);
    expect(isExclusionViolation({ code: 'P2010', meta: { code: '23P01', message: 'x' } })).toBe(true);
    expect(isExclusionViolation({ code: '23P01' })).toBe(true);
  });
  it('does not mistake other errors for it', () => {
    expect(isExclusionViolation(new Error('Connection refused'))).toBe(false);
    expect(isExclusionViolation({ code: 'P2002' })).toBe(false);
    expect(isExclusionViolation(null)).toBe(false);
    expect(isExclusionViolation('boom')).toBe(false);
  });
});

describe('isReferenceCollision', () => {
  it('only matches a unique-constraint error on the reference column', () => {
    expect(isReferenceCollision({ code: 'P2002', meta: { target: ['reference'] } })).toBe(true);
    expect(isReferenceCollision({ code: 'P2002', meta: { target: 'Booking_reference_key' } })).toBe(true);
    expect(isReferenceCollision({ code: 'P2002', meta: { target: ['email'] } })).toBe(false);
    expect(isReferenceCollision({ code: 'P2025' })).toBe(false);
    expect(isReferenceCollision(undefined)).toBe(false);
  });
});

describe('generateReference', () => {
  it('looks like HMS- plus 8 easy-to-read characters', () => {
    for (let i = 0; i < 200; i++) expect(generateReference()).toMatch(/^HMS-[A-HJ-NP-Z2-9]{8}$/);
  });
  it('never uses look-alike characters (0 O 1 I L)', () => {
    const many = Array.from({ length: 500 }, generateReference).join('');
    expect(many.replace(/HMS-/g, '')).not.toMatch(/[01OIL]/);
  });
  it('does not repeat', () => {
    expect(new Set(Array.from({ length: 5000 }, generateReference)).size).toBe(5000);
  });
});
