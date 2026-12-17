import type { BookingStatus } from '@prisma/client';
import { dateOnlyToDate } from '../../utils/dates';

// Which bookings keep a room "taken"?
//   PENDING     - being booked / waiting for payment: the room is held for the guest
//   CONFIRMED   - paid / accepted
//   CHECKED_IN  - the guest is in the room
// Not blocking: CANCELLED and NO_SHOW (the guest is not coming), CHECKED_OUT (the stay is over,
// even if the guest left earlier than planned).
export const BLOCKING_STATUSES: BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_IN'];

// Two stays overlap when each one starts before the other one ends:
//     existing.checkIn  <  new.checkOut   AND   existing.checkOut  >  new.checkIn
// The comparisons are strict (< and >, never <= or >=), so stays that merely TOUCH do not overlap:
// a guest leaving on the 12th and a guest arriving on the 12th can use the same room.
//
// This returns a Prisma "where" fragment for the Booking table. Booking creation (Step B1)
// will use the very same function, so searching and booking can never disagree.
export function overlappingBookingWhere(checkIn: string, checkOut: string) {
  return {
    status: { in: BLOCKING_STATUSES },
    checkIn: { lt: dateOnlyToDate(checkOut) },
    checkOut: { gt: dateOnlyToDate(checkIn) },
  };
}
