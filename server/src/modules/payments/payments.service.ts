import type { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { dateToDateOnly, todayInHotel } from '../../utils/dates';
import { decimalToCents, formatCents } from '../../utils/money';
import { toPaymentDto, toPaymentSummaryDto } from './payments.dto';
import {
  assertAmountFits,
  assertPaymentAllowed,
  assertRefundAllowed,
  depositRequiredCents,
  refundableCents,
  shouldAutoConfirm,
  summarize,
  type LedgerRow,
} from './payments.rules';
import type { RecordPaymentInput, RefundInput } from './payments.schemas';

type Tx = Prisma.TransactionClient;

interface Actor {
  id: string;
  role: string;
}

const paymentInclude = { recordedBy: { select: { id: true, firstName: true, lastName: true } } } as const;
const ledgerSelect = { type: true, status: true, amount: true } as const;

const toLedger = (rows: { type: 'PAYMENT' | 'REFUND'; status: LedgerRow['status']; amount: { toFixed(n: number): string } }[]): LedgerRow[] =>
  rows.map((r) => ({ type: r.type, status: r.status, amountCents: decimalToCents(r.amount) }));

// Everything that changes the money of ONE booking first locks that booking's row, so two staff
// members recording payments at the same moment run one after the other instead of both reading
// the same balance and together paying more than is owed.
async function lockBooking(tx: Tx, bookingId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
}

// Money received at the desk.
export async function recordPayment(actor: Actor, bookingId: string, input: RecordPaymentInput, now: Date = new Date()) {
  const result = await prisma.$transaction(async (tx) => {
    await lockBooking(tx, bookingId);

    const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { payments: { select: ledgerSelect } } });
    if (!booking) throw AppError.notFound('Booking not found');
    assertPaymentAllowed(booking.status);

    const totalCents = decimalToCents(booking.totalAmount);
    const before = summarize(totalCents, toLedger(booking.payments));
    const amountCents = Math.round(input.amount * 100);
    assertAmountFits(amountCents, before.balanceCents);

    const payment = await tx.payment.create({
      data: {
        bookingId,
        type: 'PAYMENT',
        method: input.method,
        provider: 'MANUAL',
        amount: formatCents(amountCents),
        currency: env.HOTEL_CURRENCY,
        status: 'SUCCEEDED', // staff record money that has ALREADY been received
        reference: input.reference ?? null,
        note: input.note ?? null,
        recordedById: actor.id,
      },
      include: paymentInclude,
    });

    // Deposit in? Then the booking confirms itself. This is a system action, not a person's:
    // the history entry has no "changed by".
    let autoConfirmed = false;
    const netAfter = before.netPaidCents + amountCents;
    if (
      shouldAutoConfirm({
        status: booking.status,
        checkIn: dateToDateOnly(booking.checkIn),
        today: todayInHotel(now),
        netPaidCents: netAfter,
        depositCents: depositRequiredCents(totalCents, env.DEPOSIT_PERCENT),
      })
    ) {
      const { count } = await tx.booking.updateMany({ where: { id: bookingId, status: 'PENDING' }, data: { status: 'CONFIRMED' } });
      if (count === 1) {
        await tx.bookingStatusLog.create({
          data: {
            bookingId,
            fromStatus: 'PENDING',
            toStatus: 'CONFIRMED',
            changedById: null,
            note: `Deposit received (${formatCents(amountCents)} ${env.HOTEL_CURRENCY})`,
          },
        });
        autoConfirmed = true;
      }
    }

    const summary = summarize(totalCents, [...toLedger(booking.payments), { type: 'PAYMENT', status: 'SUCCEEDED', amountCents }]);
    return { payment, summary, status: autoConfirmed ? ('CONFIRMED' as const) : booking.status, autoConfirmed, bookingId };
  });

  return {
    payment: toPaymentDto(result.payment, 'staff'),
    summary: toPaymentSummaryDto(result.summary),
    booking: { id: result.bookingId, status: result.status },
    autoConfirmed: result.autoConfirmed,
  };
}

// Money handed back. Always against ONE specific payment, and never more than that payment.
export async function refundPayment(actor: Actor, paymentId: string, input: RefundInput) {
  const found = await prisma.payment.findUnique({ where: { id: paymentId }, select: { bookingId: true } });
  if (!found) throw AppError.notFound('Payment not found');

  const result = await prisma.$transaction(async (tx) => {
    await lockBooking(tx, found.bookingId);

    // Read again AFTER the lock: this is the state nobody else can change under us.
    const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { refunds: { select: ledgerSelect } } });
    if (!payment) throw AppError.notFound('Payment not found');

    const paymentCents = decimalToCents(payment.amount);
    const refundedSoFar = payment.refunds.filter((r) => r.status === 'SUCCEEDED').reduce((sum, r) => sum + decimalToCents(r.amount), 0);
    const refundable = refundableCents({ type: payment.type, status: payment.status, amountCents: paymentCents }, refundedSoFar);

    const amountCents = input.amount !== undefined ? Math.round(input.amount * 100) : refundable;
    assertRefundAllowed(payment, refundable, amountCents);

    const refund = await tx.payment.create({
      data: {
        bookingId: payment.bookingId,
        type: 'REFUND',
        method: payment.method,
        provider: payment.provider,
        amount: formatCents(amountCents),
        currency: payment.currency,
        status: 'SUCCEEDED',
        reference: input.reference ?? null,
        note: input.note,
        recordedById: actor.id,
        refundOfId: payment.id,
      },
      include: paymentInclude,
    });

    // Fully given back: mark the original payment so it is obvious at a glance.
    const fullyRefunded = refundedSoFar + amountCents === paymentCents;
    const original = fullyRefunded
      ? await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED' }, include: paymentInclude })
      : await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, include: paymentInclude });

    const booking = await tx.booking.findUniqueOrThrow({ where: { id: payment.bookingId }, include: { payments: { select: ledgerSelect } } });
    const summary = summarize(decimalToCents(booking.totalAmount), toLedger(booking.payments));
    return { refund, original, summary };
  });

  return {
    refund: toPaymentDto(result.refund, 'staff'),
    payment: toPaymentDto(result.original, 'staff'),
    summary: toPaymentSummaryDto(result.summary),
  };
}

export async function listBookingPayments(actor: Actor, bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payments: { include: paymentInclude, orderBy: { createdAt: 'asc' } } },
  });
  // A guest only ever sees their own booking: someone else's looks exactly like a missing one.
  if (!booking || (actor.role === 'GUEST' && booking.guestId !== actor.id)) throw AppError.notFound('Booking not found');

  const view = actor.role === 'GUEST' ? 'guest' : 'staff';
  return {
    payments: booking.payments.map((p) => toPaymentDto(p, view)),
    summary: toPaymentSummaryDto(summarize(decimalToCents(booking.totalAmount), toLedger(booking.payments))),
  };
}
