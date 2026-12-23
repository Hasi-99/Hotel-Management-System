import { BookingStatus } from '@prisma/client';
import { z } from 'zod';

const dateOnly = z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-25');

export const createBookingSchema = z.object({
  roomTypeId: z.uuid('Invalid room type id'),
  checkIn: dateOnly,
  checkOut: dateOnly,
  adults: z.number('Adults must be a number').int('Adults must be a whole number').min(1, 'At least 1 adult is required').max(20),
  children: z.number('Children must be a number').int('Children must be a whole number').min(0).max(20).default(0),
  // Typed by guests: "summer10" and "SUMMER10" are the same code. An empty string means "no code".
  promoCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(20, 'Promo code is too long')
    .transform((v) => (v === '' ? undefined : v))
    .optional(),
  specialRequests: z
    .string()
    .trim()
    .max(1000, 'Special requests are too long')
    .transform((v) => (v === '' ? undefined : v))
    .optional(),
  // Only front-desk staff use this (booking on behalf of a guest). A guest sending it is refused.
  guestId: z.uuid('Invalid guest id').optional(),
});

const paging = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

// "My bookings" (any logged-in booker)
export const listMyBookingsQuerySchema = z.object({
  status: z.enum(BookingStatus).optional(),
  ...paging,
});

// Staff list of ALL bookings
export const listBookingsQuerySchema = z
  .object({
    status: z.enum(BookingStatus).optional(),
    guestId: z.uuid('Invalid guest id').optional(),
    roomId: z.uuid('Invalid room id').optional(),
    from: dateOnly.optional(), // check-in on or after this day
    to: dateOnly.optional(), // check-in on or before this day
    q: z.string().trim().min(1).max(100).optional(), // booking reference, or the guest's email / name
    ...paging,
  })
  .refine((d) => !(d.from && d.to) || d.to >= d.from, { path: ['to'], message: '"to" must not be before "from"' });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type ListMyBookingsQuery = z.infer<typeof listMyBookingsQuerySchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;

// ───────────── Lifecycle actions (Step B2) ─────────────

// Body of confirm / cancel / check-in / check-out / no-show. Everything is optional, and a request
// with no body at all is fine (that is what "default({})" is for).
export const actionBodySchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(500, 'Note is too long')
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .default({});

// Without a roomId the server picks another free room of the same type.
export const reassignRoomSchema = z.object({ roomId: z.uuid('Invalid room id').optional() }).default({});

export const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ActionBody = z.infer<typeof actionBodySchema>;
export type ReassignRoomInput = z.infer<typeof reassignRoomSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export const expireHoldsQuerySchema = z.object({
  // Only honoured outside production (see resolveOlderThanMinutes).
  olderThanMinutes: z.coerce.number().int('Must be a whole number').min(0).max(525_600).optional(),
});
