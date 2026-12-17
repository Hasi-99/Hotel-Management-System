import { describe, expect, it } from 'vitest';
import { BLOCKING_STATUSES, overlappingBookingWhere } from './availability.rules';

// A tiny evaluator for the Prisma operators that can appear in a date/status filter, so these tests
// check what the filter MEANS for real bookings, not just what it looks like.
// An operator it does not know throws, so a changed filter can never be silently ignored.
type Filter = Record<string, unknown>;
const matches = (value: unknown, f: Filter) =>
  Object.entries(f).every(([op, operand]) => {
    switch (op) {
      case 'in':
        return (operand as unknown[]).includes(value);
      case 'lt':
        return (value as Date) < (operand as Date);
      case 'lte':
        return (value as Date) <= (operand as Date);
      case 'gt':
        return (value as Date) > (operand as Date);
      case 'gte':
        return (value as Date) >= (operand as Date);
      default:
        throw new Error(`Test evaluator does not know the Prisma operator "${op}"`);
    }
  });
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

// Does an existing booking (checkIn..checkOut, status) block a search for 10th -> 12th?
function blocks(existingIn: string, existingOut: string, status = 'CONFIRMED') {
  const where = overlappingBookingWhere('2027-03-10', '2027-03-12');
  return (
    matches(status, where.status) && matches(d(existingIn), where.checkIn) && matches(d(existingOut), where.checkOut)
  );
}

describe('which stays overlap (searching 10th -> 12th)', () => {
  it.each([
    ['exactly the same dates', '2027-03-10', '2027-03-12', true],
    ['starts before, ends inside', '2027-03-08', '2027-03-11', true],
    ['starts inside, ends after', '2027-03-11', '2027-03-14', true],
    ['sits inside the search', '2027-03-11', '2027-03-12', true],
    ['covers the whole search', '2027-03-01', '2027-03-30', true],
    ['one night, the first night', '2027-03-10', '2027-03-11', true],
    ['one night, the last night', '2027-03-11', '2027-03-12', true],
    ['leaves on the day we arrive (back-to-back)', '2027-03-08', '2027-03-10', false],
    ['arrives on the day we leave (back-to-back)', '2027-03-12', '2027-03-14', false],
    ['finished well before', '2027-03-01', '2027-03-05', false],
    ['starts well after', '2027-03-20', '2027-03-22', false],
  ])('%s', (_name, existingIn, existingOut, expected) => {
    expect(blocks(existingIn, existingOut)).toBe(expected);
  });
});

describe('which booking statuses hold a room', () => {
  it.each([
    ['PENDING', true],
    ['CONFIRMED', true],
    ['CHECKED_IN', true],
    ['CHECKED_OUT', false],
    ['CANCELLED', false],
    ['NO_SHOW', false],
  ])('%s', (status, expected) => {
    expect(blocks('2027-03-10', '2027-03-12', status)).toBe(expected);
  });
  it('lists exactly three blocking statuses', () => {
    expect(BLOCKING_STATUSES).toHaveLength(3);
  });
});
