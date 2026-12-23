import type { BookingStatus } from '@prisma/client';
import { AppError } from '../../utils/AppError';

// Pure rules for the "hold": an unpaid PENDING booking keeps its room for a while, then it is released.

// When does the hold of this booking run out? null = it does not (it is confirmed, cancelled, has
// money on it, or the expiry is switched off). Shown to the guest as "pay before ...".
export function holdExpiresAt(input: {
  status: BookingStatus;
  createdAt: Date;
  holdMinutes: number;
  hasMoneyPaid: boolean;
}): Date | null {
  if (input.holdMinutes <= 0 || input.status !== 'PENDING' || input.hasMoneyPaid) return null;
  return new Date(input.createdAt.getTime() + input.holdMinutes * 60_000);
}

// Bookings created at or before this moment are old enough to expire.
export function holdCutoff(now: Date, olderThanMinutes: number): Date {
  return new Date(now.getTime() - olderThanMinutes * 60_000);
}

// Which age limit does a manual "expire holds now" request use?
//  - normally the configured one (and the request is refused if expiry is switched off)
//  - an admin may ask for a different age (0 = everything unpaid) but ONLY outside production:
//    in production that would let one request cancel every unpaid booking in the hotel
export function resolveOlderThanMinutes(input: { requested?: number; configured: number; isProduction: boolean }): number {
  if (input.requested !== undefined) {
    if (input.isProduction) throw AppError.badRequest('olderThanMinutes can only be used outside production');
    return input.requested;
  }
  if (input.configured <= 0) throw AppError.conflict('Automatic hold expiry is switched off (BOOKING_HOLD_MINUTES is 0)');
  return input.configured;
}
