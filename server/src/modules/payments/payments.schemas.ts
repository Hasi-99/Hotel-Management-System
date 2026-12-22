import { z } from 'zod';

const amount = z
  .number('Amount must be a number')
  .positive('Amount must be greater than 0')
  .max(99_999_999.99, 'Amount is too large')
  .multipleOf(0.01, 'Amount can have at most 2 decimal places');

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} is too long`)
    .transform((v) => (v === '' ? undefined : v))
    .optional();

// Money received at the front desk. ONLINE is not accepted here: it is reserved for a payment
// gateway (a later step), so staff can't claim an "online" payment that never went through one.
export const recordPaymentSchema = z.object({
  amount,
  method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER']),
  reference: optionalText(100, 'Reference'), // receipt no., card slip no., bank transfer ref...
  note: optionalText(500, 'Note'),
});

export const refundSchema = z.object({
  // Leave it out to refund everything of this payment that has not been refunded yet.
  amount: amount.optional(),
  // A refund is money going OUT: it always needs a reason.
  note: z.string().trim().min(3, 'A reason is required').max(500, 'Note is too long'),
  reference: optionalText(100, 'Reference'),
});

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type RefundInput = z.infer<typeof refundSchema>;
