import { z } from 'zod';

const dateOnly = z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-25');

const fields = {
  name: z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long'),
  startDate: dateOnly,
  endDate: dateOnly, // inclusive: the season includes this night
  // 1.00 = normal price, 1.50 = 50% more, 0.80 = 20% off (low season).
  multiplier: z
    .number('Multiplier must be a number')
    .min(0.1, 'Multiplier must be at least 0.1')
    .max(5, 'Multiplier must be at most 5')
    .multipleOf(0.01, 'Multiplier can have at most 2 decimal places'),
  // null / missing = the season applies to EVERY room type.
  roomTypeId: z.uuid('Invalid room type id').nullable(),
};

export const createSeasonalRateSchema = z
  .object({
    name: fields.name,
    startDate: fields.startDate,
    endDate: fields.endDate,
    multiplier: fields.multiplier,
    roomTypeId: fields.roomTypeId.optional(),
  })
  .refine((d) => d.endDate >= d.startDate, { path: ['endDate'], message: 'End date must not be before the start date' });

export const updateSeasonalRateSchema = z
  .object(fields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Send at least one field to update')
  .refine((d) => !(d.startDate && d.endDate) || d.endDate >= d.startDate, {
    path: ['endDate'],
    message: 'End date must not be before the start date',
  });

export const listSeasonalRatesQuerySchema = z.object({
  roomTypeId: z.uuid('Invalid room type id').optional(),
});

export type CreateSeasonalRateInput = z.infer<typeof createSeasonalRateSchema>;
export type UpdateSeasonalRateInput = z.infer<typeof updateSeasonalRateSchema>;
export type ListSeasonalRatesQuery = z.infer<typeof listSeasonalRatesQuerySchema>;