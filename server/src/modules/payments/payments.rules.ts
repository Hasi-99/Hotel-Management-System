import type { BookingStatus, PaymentStatus, PaymentType } from '@prisma/client';
import { AppError } from '../../utils/AppError';
import { formatCents } from '../../utils/money';

// Pure money rules for payments (no database, no clock). Everything is in whole CENTS.

export interface LedgerRow {
  type: PaymentType;
  status: PaymentStatus;
  amountCents: number;
}

// Payment rows whose money really moved (PENDING / FAILED online attempts never count).
export const MONEY_MOVED_STATUSES: PaymentStatus[] = ['SUCCEEDED', 'REFUNDED'];

export type PaymentState = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED';

export interface PaymentSummary {
  totalCents: number;
  paidCents: number; // all successful payments
  refundedCents: number; // all successful refunds
  netPaidCents: number; // paid - refunded: what the hotel is actually holding
  balanceCents: number; // what the guest still owes (never below 0)
  state: PaymentState;
}

// Only rows whose money really moved count. PENDING / FAILED rows (online attempts) never do.
export function summarize(totalCents: number, rows: LedgerRow[]): PaymentSummary {
  let paidCents = 0;
  let refundedCents = 0;
  for (const row of rows) {
    if (!MONEY_MOVED_STATUSES.includes(row.status)) continue;
    if (row.type === 'PAYMENT') paidCents += row.amountCents;
    else refundedCents += row.amountCents;
  }
  const netPaidCents = paidCents - refundedCents;

  let state: PaymentState;
  if (netPaidCents <= 0) state = refundedCents > 0 ? 'REFUNDED' : 'UNPAID';
  else if (netPaidCents >= totalCents) state = 'PAID';
  else state = 'PARTIALLY_PAID';

  return {
    totalCents,
    paidCents,
    refundedCents,
    netPaidCents,
    balanceCents: Math.max(0, totalCents - netPaidCents),
    state,
  };
}

// The deposit, rounded UP to a whole cent (the hotel never asks for less than the percentage).
export function depositRequiredCents(totalCents: number, percent: number): number {
  return Math.floor((totalCents * percent + 99) / 100);
}

// Money can be taken for a booking that is alive or finished (a bill is often settled at
// check-out), but not for one that was cancelled or never turned up.
const PAYABLE: BookingStatus[] = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'];

export function assertPaymentAllowed(status: BookingStatus): void {
  if (!PAYABLE.includes(status)) {
    throw AppError.conflict(`A ${status} booking cannot take payments`);
  }
}

export function assertAmountFits(amountCents: number, balanceCents: number): void {
  if (balanceCents <= 0) throw AppError.conflict('This booking is already fully paid: there is nothing left to pay');
  if (amountCents > balanceCents) {
    throw AppError.badRequest(`The amount is more than the balance still due (${formatCents(balanceCents)})`);
  }
}

// Should this payment confirm the booking by itself?
// Only a PENDING booking, whose arrival day has not passed, once the deposit is in.
export function shouldAutoConfirm(input: {
  status: BookingStatus;
  checkIn: string; // YYYY-MM-DD
  today: string;
  netPaidCents: number;
  depositCents: number;
}): boolean {
  return input.status === 'PENDING' && input.checkIn >= input.today && input.netPaidCents >= input.depositCents;
}

// How much of ONE payment can still be given back.
export function refundableCents(payment: { type: PaymentType; status: PaymentStatus; amountCents: number }, refundedSoFarCents: number): number {
  if (payment.type !== 'PAYMENT' || payment.status !== 'SUCCEEDED') return 0;
  return Math.max(0, payment.amountCents - refundedSoFarCents);
}

export function assertRefundAllowed(
  payment: { type: PaymentType; status: PaymentStatus },
  refundableNowCents: number,
  amountCents: number,
): void {
  if (payment.type !== 'PAYMENT') throw AppError.conflict('Only a payment can be refunded, not a refund');
  if (payment.status === 'REFUNDED') throw AppError.conflict('This payment has already been refunded in full');
  if (payment.status !== 'SUCCEEDED') throw AppError.conflict(`A ${payment.status} payment cannot be refunded`);
  if (refundableNowCents <= 0) throw AppError.conflict('This payment has already been refunded in full');
  if (amountCents > refundableNowCents) {
    throw AppError.badRequest(`Only ${formatCents(refundableNowCents)} of this payment can still be refunded`);
  }
}
