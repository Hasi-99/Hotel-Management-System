import { z } from 'zod';

export const quoteSchema = z.object({
  roomTypeId: z.uuid('Invalid room type id'),
  checkIn: z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-25'),
  checkOut: z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-27'),
  // Typed by guests, so "summer10", " SUMMER10 " and "SUMMER10" are all the same code.
  // An empty string means "no code".
  promoCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(20, 'Promo code is too long')
    .transform((v) => (v === '' ? undefined : v))
    .optional(),
});

export type QuoteInput = z.infer<typeof quoteSchema>;
