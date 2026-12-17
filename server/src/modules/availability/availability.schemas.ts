import { z } from 'zod';

// Query-string values are always text, so numbers use z.coerce.
export const availabilityQuerySchema = z.object({
  checkIn: z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-25'),
  checkOut: z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-27'),
  // Total people (adults + children). Room types that can't fit this many are left out.
  guests: z.coerce.number().int('Guests must be a whole number').min(1).max(20).default(1),
  roomTypeId: z.uuid('Invalid room type id').optional(),
});

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
