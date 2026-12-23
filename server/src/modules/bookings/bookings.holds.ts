import { lockBooking } from '../../lib/dbLocks';
import { prisma } from '../../lib/prisma';
import { MONEY_MOVED_STATUSES } from '../payments/payments.rules';
import { holdCutoff } from './bookings.holds.rules';

export interface ExpireHoldsOptions {
  olderThanMinutes: number;
  now?: Date;
  limit?: number; // how many bookings one run handles (the rest are picked up by the next run)
}

// Cancels UNPAID pending bookings that have held their room for longer than olderThanMinutes.
//
// Safe to run at any time and from several servers at once:
//  - each booking is handled in its OWN transaction, so one problem never blocks the others;
//  - the booking is locked first, then checked again, so a payment or a staff action that lands
//    at the same moment wins and the booking is simply left alone;
//  - the status change is "only if it is STILL pending", so a booking is never cancelled twice
//    and its promo use is never given back twice.
export async function expireStaleHolds({ olderThanMinutes, now = new Date(), limit = 100 }: ExpireHoldsOptions) {
  const cutoff = holdCutoff(now, olderThanMinutes);

  // Candidates: pending, old enough, and with NO money on them at all. A booking with any payment
  // (even a part payment) is never cancelled by a machine: that needs a person and possibly a refund.
  const candidates = await prisma.booking.findMany({
    where: {
      status: 'PENDING',
      createdAt: { lte: cutoff },
      payments: { none: { status: { in: MONEY_MOVED_STATUSES } } },
    },
    select: { id: true, reference: true },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  const expired: { id: string; reference: string }[] = [];
  let skipped = 0;
  let failed = 0;

  for (const candidate of candidates) {
    try {
      const done = await prisma.$transaction(async (tx) => {
        await lockBooking(tx, candidate.id);

        // Look again, now that nobody else can change it under us.
        const booking = await tx.booking.findUnique({ where: { id: candidate.id }, select: { status: true, promoCodeId: true } });
        if (!booking || booking.status !== 'PENDING') return false;
        const moneyRows = await tx.payment.count({ where: { bookingId: candidate.id, status: { in: MONEY_MOVED_STATUSES } } });
        if (moneyRows > 0) return false;

        const { count } = await tx.booking.updateMany({ where: { id: candidate.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
        if (count !== 1) return false;

        await tx.bookingStatusLog.create({
          data: {
            bookingId: candidate.id,
            fromStatus: 'PENDING',
            toStatus: 'CANCELLED',
            changedById: null, // done by the system, not by a person
            note: `Hold expired: no payment received within ${olderThanMinutes} minutes`,
          },
        });

        // The promo use is given back, exactly like a normal cancellation.
        if (booking.promoCodeId) {
          await tx.promoCode.updateMany({ where: { id: booking.promoCodeId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
        }
        return true;
      });

      if (done) expired.push(candidate);
      else skipped++;
    } catch (err) {
      failed++;
      console.error(`Hold expiry: could not process booking ${candidate.reference}:`, err);
    }
  }

  return { olderThanMinutes, expired, skipped, failed };
}
