import { describe, expect, it } from 'vitest';
import {
  calculateStayPrice,
  isWeekendNight,
  MAX_NIGHTS,
  nightsBetween,
  pickSeason,
  validateStay,
  type SeasonRule,
} from './pricing.calculator';

// Calendar used below (December 2026):  Mon 14, Tue 15, Wed 16, Thu 17, Fri 18, Sat 19, Sun 20
const TYPE = '11111111-1111-4111-8111-111111111111';
const OTHER_TYPE = '22222222-2222-4222-8222-222222222222';

const base = { basePriceCents: 10000, weekendMultiplier: 1.15, roomTypeId: TYPE, seasons: [] as SeasonRule[] };
const season = (o: Partial<SeasonRule>): SeasonRule => ({
  name: 'Season',
  multiplier: 1.5,
  roomTypeId: null,
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  ...o,
});
const price = (checkIn: string, checkOut: string, extra: Partial<typeof base> = {}) =>
  calculateStayPrice({ ...base, ...extra, checkIn, checkOut });

describe('nights and weekends', () => {
  it('counts nights, not days', () => {
    expect(nightsBetween('2026-12-14', '2026-12-16')).toBe(2);
    expect(nightsBetween('2026-12-14', '2026-12-14')).toBe(0);
    expect(nightsBetween('2026-12-31', '2027-01-02')).toBe(2);
  });
  it('Friday and Saturday nights are weekend nights', () => {
    expect(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].map(isWeekendNight)).toEqual([false, true, true, false]);
  });
});

describe('basic pricing', () => {
  it('weekday nights cost the base price', () => {
    const r = price('2026-12-14', '2026-12-16');
    expect(r.nights).toBe(2);
    expect(r.subtotalCents).toBe(20000);
  });
  it('Friday and Saturday nights get the weekend multiplier; the check-out day is free', () => {
    const r = price('2026-12-17', '2026-12-20'); // Thu, Fri, Sat nights; leaves Sunday
    expect(r.nightly.map((n) => [n.date, n.dayType, n.priceCents])).toEqual([
      ['2026-12-17', 'WEEKDAY', 10000],
      ['2026-12-18', 'WEEKEND', 11500],
      ['2026-12-19', 'WEEKEND', 11500],
    ]);
    expect(r.subtotalCents).toBe(33000);
  });
  it('a Saturday night is a weekend night, but the Sunday you leave on is not charged', () => {
    expect(price('2026-12-19', '2026-12-20').subtotalCents).toBe(11500);
  });
  it('a Sunday night is a normal night', () => {
    expect(price('2026-12-20', '2026-12-21').subtotalCents).toBe(10000);
  });
  it('a weekend multiplier of 1 means no weekend surcharge', () => {
    expect(price('2026-12-18', '2026-12-20', { weekendMultiplier: 1 }).subtotalCents).toBe(20000);
  });
});

describe('seasons', () => {
  it('applies a season multiplier', () => {
    expect(price('2026-12-14', '2026-12-16', { seasons: [season({})] }).subtotalCents).toBe(30000);
  });
  it('season and weekend multipliers stack: 100.00 x 1.15 x 1.5 = 172.50', () => {
    expect(price('2026-12-18', '2026-12-19', { seasons: [season({})] }).subtotalCents).toBe(17250);
  });
  it('a season below 1.00 is a discount (low season)', () => {
    expect(price('2026-12-14', '2026-12-15', { seasons: [season({ multiplier: 0.8 })] }).subtotalCents).toBe(8000);
  });
  it('a season for THIS room type beats an all-room-types season, even a cheaper one', () => {
    const seasons = [season({ multiplier: 1.5 }), season({ multiplier: 0.8, roomTypeId: TYPE })];
    expect(price('2026-12-14', '2026-12-15', { seasons }).subtotalCents).toBe(8000);
  });
  it('overlapping seasons of the same kind: the highest multiplier wins (no stacking)', () => {
    expect(price('2026-12-14', '2026-12-15', { seasons: [season({ multiplier: 1.2 }), season({ multiplier: 1.5 })] }).subtotalCents).toBe(15000);
    expect(
      price('2026-12-14', '2026-12-15', {
        seasons: [season({ multiplier: 1.1, roomTypeId: TYPE }), season({ multiplier: 1.3, roomTypeId: TYPE })],
      }).subtotalCents,
    ).toBe(13000);
  });
  it("ignores another room type's season", () => {
    expect(price('2026-12-14', '2026-12-15', { seasons: [season({ roomTypeId: OTHER_TYPE })] }).subtotalCents).toBe(10000);
  });
  it('season start and end dates are inclusive', () => {
    const seasons = [season({ startDate: '2026-12-15', endDate: '2026-12-16' })];
    const r = price('2026-12-14', '2026-12-18', { seasons }); // nights: Mon 14, Tue 15, Wed 16, Thu 17
    expect(r.nightly.map((n) => n.priceCents)).toEqual([10000, 15000, 15000, 10000]);
    expect(r.nightly.map((n) => n.season?.name ?? null)).toEqual([null, 'Season', 'Season', null]);
  });
  it('a season that starts on check-out day does not affect the stay', () => {
    const seasons = [season({ startDate: '2026-12-16' })];
    expect(price('2026-12-14', '2026-12-16', { seasons }).subtotalCents).toBe(20000);
  });
  it('pickSeason returns null when nothing matches', () => {
    expect(pickSeason('2026-12-14', TYPE, [season({ startDate: '2027-01-01', endDate: '2027-01-31' })])).toBeNull();
  });
});

describe('money precision', () => {
  it('rounds half-up exactly: 51.30 x 1.15 = 58.995 -> 59.00 (plain floats give 58.99)', () => {
    // In floating point, 5130 * 1.15 = 5899.499999999999, which rounds DOWN to 5899 (58.99).
    // The exact answer is 5899.5, which must round UP to 5900 (59.00). The guest must be charged
    // the same amount the maths says, every time, so we work in integers (BigInt) instead.
    expect(price('2026-12-18', '2026-12-19', { basePriceCents: 5130 }).subtotalCents).toBe(5900);
  });
  it('rounds half-up once per night, not once per multiplier', () => {
    // 100.10 x 1.15 = 115.115 -> 115.12
    expect(price('2026-12-18', '2026-12-19', { basePriceCents: 10010 }).subtotalCents).toBe(11512);
  });
  it('rounds normally below the half', () => {
    expect(price('2026-12-18', '2026-12-19', { basePriceCents: 9999 }).subtotalCents).toBe(11499); // 114.9885
  });
  it('does not overflow at the largest allowed price and multipliers', () => {
    const r = price('2026-12-18', '2026-12-19', {
      basePriceCents: 9_999_999_999, // 99,999,999.99
      weekendMultiplier: 5,
      seasons: [season({ multiplier: 5 })],
    });
    expect(r.subtotalCents).toBe(249_999_999_975); // 2,499,999,999.75
  });
  it('adds up 30 nights correctly (22 weekday + 8 weekend nights)', () => {
    const r = price('2026-12-14', '2027-01-13');
    expect(r.nights).toBe(30);
    expect(r.subtotalCents).toBe(22 * 10000 + 8 * 11500);
  });
});

describe('calendar edge cases', () => {
  it('counts 29 February in a leap year', () => {
    const r = price('2028-02-28', '2028-03-01');
    expect(r.nightly.map((n) => n.date)).toEqual(['2028-02-28', '2028-02-29']);
  });
  it('crosses a year boundary (Thu 31 Dec, Fri 1 Jan is a weekend night)', () => {
    const r = price('2026-12-30', '2027-01-02');
    expect(r.nightly.map((n) => n.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(r.subtotalCents).toBe(10000 + 10000 + 11500);
  });
});

describe('validateStay', () => {
  const today = '2026-12-16';
  it('returns the number of nights for a good stay', () => {
    expect(validateStay('2026-12-16', '2026-12-18', today)).toBe(2); // checking in today is fine
  });
  it('rejects check-out on or before check-in', () => {
    expect(() => validateStay('2026-12-20', '2026-12-20', today)).toThrow(/after check-in/);
    expect(() => validateStay('2026-12-20', '2026-12-19', today)).toThrow(/after check-in/);
  });
  it('rejects a check-in in the past', () => {
    expect(() => validateStay('2026-12-15', '2026-12-17', today)).toThrow(/past/);
  });
  it(`allows ${MAX_NIGHTS} nights but not ${MAX_NIGHTS + 1}`, () => {
    expect(validateStay('2026-12-16', '2027-01-15', today)).toBe(30);
    expect(() => validateStay('2026-12-16', '2027-01-16', today)).toThrow(/at most 30/);
  });
});
