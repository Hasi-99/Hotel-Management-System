import type { BookingStatus, Role } from '@prisma/client';
import { AppError } from '../../utils/AppError';

// THE rules for how a booking moves through its life, in one place. Pure (no database, no clock),
// so every rule can be tested.
//
//   PENDING ──confirm──► CONFIRMED ──check-in──► CHECKED_IN ──check-out──► CHECKED_OUT
//      │                     │  └──no-show──► NO_SHOW
//      └─────cancel──────────┴──cancel──────► CANCELLED
//
// CHECKED_OUT, CANCELLED and NO_SHOW are final: nothing can change them any more.

type Roles = readonly Role[];

const FRONT_DESK: Roles = ['ADMIN', 'RECEPTIONIST'];
const CAN_CANCEL: Roles = ['GUEST', 'ADMIN', 'RECEPTIONIST']; // a guest may cancel THEIR OWN booking (checked elsewhere)

export const BOOKING_TRANSITIONS: Record<BookingStatus, Partial<Record<BookingStatus, Roles>>> = {
  PENDING: { CONFIRMED: FRONT_DESK, CANCELLED: CAN_CANCEL },
  CONFIRMED: { CHECKED_IN: FRONT_DESK, NO_SHOW: FRONT_DESK, CANCELLED: CAN_CANCEL },
  CHECKED_IN: { CHECKED_OUT: FRONT_DESK },
  CHECKED_OUT: {},
  CANCELLED: {},
  NO_SHOW: {},
};

export interface TransitionContext {
  from: BookingStatus;
  to: BookingStatus;
  role: Role;
  today: string; // "today at the hotel", YYYY-MM-DD
  checkIn: string;
  checkOut: string;
}

// Throws unless this change is allowed: a legal step, by a role that may take it, at a sensible time.
export function assertCanTransition(ctx: TransitionContext): void {
  const { from, to, role } = ctx;

  const allowedRoles = BOOKING_TRANSITIONS[from][to];
  if (!allowedRoles) {
    const next = Object.keys(BOOKING_TRANSITIONS[from]);
    throw AppError.conflict(
      next.length === 0
        ? `A ${from} booking is final and cannot be changed any more`
        : `A ${from} booking cannot become ${to}. From ${from} it can only become: ${next.join(', ')}`,
    );
  }
  if (!allowedRoles.includes(role)) {
    throw AppError.forbidden(`Your role (${role}) cannot change a booking from ${from} to ${to}`);
  }
  assertTiming(ctx);
}

// "Is it the right DAY for this?" All dates are hotel-local YYYY-MM-DD strings, so plain
// string comparison is correct.
function assertTiming({ to, role, today, checkIn, checkOut }: TransitionContext): void {
  switch (to) {
    case 'CONFIRMED':
      if (checkIn < today) {
        throw AppError.conflict('The check-in date of this booking has already passed, so it cannot be confirmed. Make a new booking');
      }
      break;
    case 'CANCELLED':
      // Guests cancel online until the day BEFORE arrival. From the arrival day it is a
      // conversation with the front desk, who can always cancel.
      if (role === 'GUEST' && today >= checkIn) {
        throw AppError.conflict('Online cancellation closes on the day of arrival. Please contact the hotel');
      }
      break;
    case 'CHECKED_IN':
      if (today < checkIn) throw AppError.conflict(`Too early: check-in for this booking opens on ${checkIn}`);
      if (today >= checkOut) throw AppError.conflict('This stay is already over: its check-out date has passed');
      break;
    case 'NO_SHOW':
      if (today < checkIn) throw AppError.conflict('A guest can only be marked as a no-show from the day of arrival');
      break;
    default:
      break; // CHECKED_OUT has no date rule: a guest may leave early or late
  }
}
