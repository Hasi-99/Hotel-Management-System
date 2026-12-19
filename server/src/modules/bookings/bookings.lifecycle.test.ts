import { describe, expect, it } from 'vitest';
import { assertCanTransition, BOOKING_TRANSITIONS, type TransitionContext } from './bookings.lifecycle';

const STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const;
const ROLES = ['GUEST', 'RECEPTIONIST', 'ADMIN', 'HOUSEKEEPING'] as const;

// A stay on 10th -> 12th, and "today" is the 10th, so no date rule gets in the way of the role/step rules.
const ctx = (o: Partial<TransitionContext>): TransitionContext => ({
  from: 'PENDING', to: 'CONFIRMED', role: 'RECEPTIONIST', today: '2027-03-10', checkIn: '2027-03-10', checkOut: '2027-03-12', ...o,
});
const outcome = (o: Partial<TransitionContext>) => {
  try { assertCanTransition(ctx(o)); return 'ok'; } catch (e) { return (e as { statusCode: number }).statusCode; }
};

describe('allowed steps x roles (written out by hand, independent of the rules table)', () => {
  // from>to : roles that may do it
  const allowed: Record<string, string[]> = {
    'PENDING>CONFIRMED': ['RECEPTIONIST', 'ADMIN'],
    'PENDING>CANCELLED': ['GUEST', 'RECEPTIONIST', 'ADMIN'],
    'CONFIRMED>CHECKED_IN': ['RECEPTIONIST', 'ADMIN'],
    'CONFIRMED>NO_SHOW': ['RECEPTIONIST', 'ADMIN'],
    'CONFIRMED>CANCELLED': ['GUEST', 'RECEPTIONIST', 'ADMIN'],
    'CHECKED_IN>CHECKED_OUT': ['RECEPTIONIST', 'ADMIN'],
  };
  it('every from -> to -> role combination gives the right answer (6 x 6 x 4 = 144)', () => {
    const wrong: string[] = [];
    for (const from of STATUSES) for (const to of STATUSES) for (const role of ROLES) {
      const roles = allowed[`${from}>${to}`];
      const expected = !roles ? 409 : roles.includes(role) ? 'ok' : 403;
      // Pick a "today" that satisfies the DATE rule of this particular step, so only the
      // step/role rules are being tested here (dates have their own tests below):
      // cancelling needs a day before arrival, check-in and no-show need the arrival day.
      const today = to === 'CANCELLED' ? '2027-03-09' : '2027-03-10';
      const got = outcome({ from, to, role, checkIn: '2027-03-10', checkOut: '2027-03-12', today });
      if (got !== expected) wrong.push(`${from}>${to} ${role}: got ${got}, expected ${expected}`);
    }
    expect(wrong).toEqual([]);
  });
  it('final statuses have no way out', () => {
    for (const final of ['CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const) expect(Object.keys(BOOKING_TRANSITIONS[final])).toEqual([]);
  });
  it('a final booking says so; others list what they can become', () => {
    expect(() => assertCanTransition(ctx({ from: 'CANCELLED', to: 'CONFIRMED' }))).toThrow(/final/);
    expect(() => assertCanTransition(ctx({ from: 'PENDING', to: 'CHECKED_IN' }))).toThrow(/only become: CONFIRMED, CANCELLED/);
    expect(() => assertCanTransition(ctx({ from: 'CONFIRMED', to: 'CONFIRMED' }))).toThrow(/cannot become CONFIRMED/);
  });
});

describe('timing: confirm', () => {
  it('a booking for today or later can be confirmed; a past one cannot', () => {
    expect(outcome({ to: 'CONFIRMED', today: '2027-03-10', checkIn: '2027-03-10' })).toBe('ok');
    expect(outcome({ to: 'CONFIRMED', today: '2027-03-09', checkIn: '2027-03-10' })).toBe('ok');
    expect(outcome({ to: 'CONFIRMED', today: '2027-03-11', checkIn: '2027-03-10' })).toBe(409);
  });
});

describe('timing: cancel', () => {
  const guest = { from: 'CONFIRMED', to: 'CANCELLED', role: 'GUEST' } as const;
  it('a guest can cancel until the day BEFORE arrival', () => {
    expect(outcome({ ...guest, today: '2027-03-09', checkIn: '2027-03-10' })).toBe('ok');
    expect(outcome({ ...guest, today: '2027-03-01', checkIn: '2027-03-10' })).toBe('ok');
  });
  it('...but not on the arrival day or later', () => {
    expect(outcome({ ...guest, today: '2027-03-10', checkIn: '2027-03-10' })).toBe(409);
    expect(outcome({ ...guest, today: '2027-03-11', checkIn: '2027-03-10' })).toBe(409);
  });
  it('the front desk can always cancel (until check-in)', () => {
    for (const role of ['RECEPTIONIST', 'ADMIN'] as const) {
      expect(outcome({ from: 'CONFIRMED', to: 'CANCELLED', role, today: '2027-03-10', checkIn: '2027-03-10' })).toBe('ok');
      expect(outcome({ from: 'PENDING', to: 'CANCELLED', role, today: '2027-03-11', checkIn: '2027-03-10' })).toBe('ok');
    }
  });
});

describe('timing: check-in', () => {
  const base = { from: 'CONFIRMED', to: 'CHECKED_IN', checkIn: '2027-03-10', checkOut: '2027-03-12' } as const;
  it('opens on the check-in date', () => {
    expect(outcome({ ...base, today: '2027-03-09' })).toBe(409);
    expect(outcome({ ...base, today: '2027-03-10' })).toBe('ok');
  });
  it('still works on a later night of the stay (a guest who arrives a day late)', () => {
    expect(outcome({ ...base, today: '2027-03-11' })).toBe('ok');
  });
  it('is closed once the check-out date is reached (the stay is over)', () => {
    expect(outcome({ ...base, today: '2027-03-12' })).toBe(409);
    expect(outcome({ ...base, today: '2027-03-20' })).toBe(409);
  });
});

describe('timing: no-show', () => {
  const base = { from: 'CONFIRMED', to: 'NO_SHOW', checkIn: '2027-03-10' } as const;
  it('only from the arrival day onwards', () => {
    expect(outcome({ ...base, today: '2027-03-09' })).toBe(409);
    expect(outcome({ ...base, today: '2027-03-10' })).toBe('ok');
    expect(outcome({ ...base, today: '2027-03-11' })).toBe('ok');
  });
});

describe('timing: check-out', () => {
  it('has no date rule: early, on time and late are all fine', () => {
    for (const today of ['2027-03-10', '2027-03-11', '2027-03-12', '2027-03-15'])
      expect(outcome({ from: 'CHECKED_IN', to: 'CHECKED_OUT', today })).toBe('ok');
  });
});
