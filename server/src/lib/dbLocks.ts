import type { Prisma } from '@prisma/client';

// Everything that changes the MONEY or the STATE of one booking at the same time (recording a
// payment, a refund, the hold-expiry job...) first locks that booking's row. Competing
// transactions then run one after the other instead of both reading the same data and
// both acting on it. The lock is released automatically when the transaction ends.
export async function lockBooking(tx: Prisma.TransactionClient, bookingId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
}
