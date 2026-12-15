import { z } from 'zod';

// Money / multipliers: numbers with at most 2 decimal places.
const money = z
  .number('Price must be a number')
  .positive('Price must be greater than 0')
  .max(99_999_999.99, 'Price is too large')
  .multipleOf(0.01, 'Price can have at most 2 decimal places');

const fields = {
  name: z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long'),
  description: z.string().trim().min(1, 'Description is required').max(2000, 'Description is too long'),
  capacity: z
    .number('Capacity must be a number')
    .int('Capacity must be a whole number')
    .min(1, 'Capacity must be at least 1')
    .max(20, 'Capacity must be at most 20'),
  basePrice: money,
  // Weekend price = basePrice x weekendMultiplier. 1.00 means "same price on weekends".
  weekendMultiplier: z
    .number('Multiplier must be a number')
    .min(1, 'Multiplier must be at least 1')
    .max(5, 'Multiplier must be at most 5')
    .multipleOf(0.01, 'Multiplier can have at most 2 decimal places'),
  amenities: z.array(z.string().trim().min(1).max(50)).max(30, 'Too many amenities'),
  imageUrls: z
    .array(z.url({ protocol: /^https?$/, message: 'Image URL must start with http:// or https://' }))
    .max(10, 'Too many images'),
};

// NOTE: no .default() anywhere in here, on purpose.
// In Zod 4, a .default() survives .partial(), so a PATCH that doesn't mention
// "amenities" would silently reset it to []. Defaults are applied in the service instead.
export const createRoomTypeSchema = z.object({
  name: fields.name,
  description: fields.description,
  capacity: fields.capacity,
  basePrice: fields.basePrice,
  weekendMultiplier: fields.weekendMultiplier.optional(),
  amenities: fields.amenities.optional(),
  imageUrls: fields.imageUrls.optional(),
});

export const updateRoomTypeSchema = z
  .object(fields)
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'Send at least one field to update');

export const idParamSchema = z.object({ id: z.uuid('Invalid id') });

export type CreateRoomTypeInput = z.infer<typeof createRoomTypeSchema>;
export type UpdateRoomTypeInput = z.infer<typeof updateRoomTypeSchema>;
