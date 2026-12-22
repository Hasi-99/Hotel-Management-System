import type { PaymentMethod, PaymentStatus, PaymentType } from '@prisma/client';
import { env } from '../../config/env';
import { formatCents } from '../../utils/money';
import { depositRequiredCents, type PaymentSummary } from './payments.rules';

// How the money situation of a booking looks to a client. Money is always a 2-decimal STRING.
export function toPaymentSummaryDto(s: PaymentSummary, depositPercent: number = env.DEPOSIT_PERCENT) {
  const deposit = depositRequiredCents(s.totalCents, depositPercent);
  return {
    currency: env.HOTEL_CURRENCY,
    total: formatCents(s.totalCents),
    paid: formatCents(s.paidCents),
    refunded: formatCents(s.refundedCents),
    netPaid: formatCents(s.netPaidCents),
    balance: formatCents(s.balanceCents),
    status: s.state,
    depositPercent,
    depositRequired: formatCents(deposit),
    depositPaid: s.netPaidCents >= deposit,
  };
}

export interface PaymentRow {
  id: string;
  bookingId: string;
  type: PaymentType;
  method: PaymentMethod;
  provider: string;
  amount: { toFixed(digits: number): string };
  currency: string;
  status: PaymentStatus;
  reference: string | null;
  note: string | null;
  refundOfId: string | null;
  createdAt: Date;
  recordedBy: { id: string; firstName: string; lastName: string } | null;
}

// Staff see who recorded a payment and the internal note. Guests see their receipts only.
export function toPaymentDto(p: PaymentRow, view: 'staff' | 'guest') {
  const dto = {
    id: p.id,
    bookingId: p.bookingId,
    type: p.type,
    method: p.method,
    amount: p.amount.toFixed(2),
    currency: p.currency,
    status: p.status,
    reference: p.reference,
    refundOfId: p.refundOfId,
    createdAt: p.createdAt,
  };
  return view === 'staff' ? { ...dto, provider: p.provider, note: p.note, recordedBy: p.recordedBy } : dto;
}
