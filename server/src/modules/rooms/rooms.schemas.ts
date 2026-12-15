import { RoomStatus } from '@prisma/client';
import { z } from 'zod';

const fields = {
  // "a12" and "A12" are the same room, so numbers are stored in UPPERCASE.
  number: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Room number is required')
    .max(10, 'Room number is too long')
    .regex(/^[A-Z0-9-]+$/, 'Room number can only contain letters, digits and "-"'),
  floor: z
    .number('Floor must be a number')
    .int('Floor must be a whole number')
    .min(-3, 'Floor must be at least -3')
    .max(100, 'Floor must be at most 100'),
  roomTypeId: z.uuid('Invalid room type id'),
  // Empty string is treated as "no notes".
  notes: z
    .string()
    .trim()
    .max(500, 'Notes are too long')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
};

// A new room always starts AVAILABLE. Status is deliberately NOT accepted here
// (or in PATCH): status changes go through their own endpoint (Step R3) so that
// every change is written to the status history log.
export const createRoomSchema = z.object({
  number: fields.number,
  floor: fields.floor,
  roomTypeId: fields.roomTypeId,
  notes: fields.notes.optional(),
});

export const updateRoomSchema = z
  .object(fields)
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'Send at least one field to update');

// Query strings are always text, so numbers need z.coerce.
export const listRoomsQuerySchema = z.object({
  status: z.enum(RoomStatus).optional(),
  roomTypeId: z.uuid('Invalid room type id').optional(),
  floor: z.coerce.number().int().min(-3).max(100).optional(),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;
export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>;
