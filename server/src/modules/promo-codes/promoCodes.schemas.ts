import { DiscountType } from '@prisma/client';
import { z } from 'zod';

const dateOnly = z.iso.date('Use the format YYYY-MM-DD, e.g. 2026-12-25');

const fields = {
  discountType: z.enum(DiscountType),
  // PERCENTAGE: 10 means 10% off.  FIXED: 25 means 25 off the total.
  discountValue: z
    .number('Discount value must be a number')
    .positive('Discount value must be greater than 0')
    .max(99_999_999.99, 'Discount value is too large')
    .multipleOf(0.01, 'Discount value can have at most 2 decimal places'),
  minNights: z.number().int('Minimum nights must be a whole number').min(1).max(30).nullable(),
  validFrom: dateOnly, // first valid day (hotel time), inclusive
  validUntil: dateOnly, // last valid day (hotel time), inclusive
  maxUses: z.number().int('Max uses must be a whole number').min(1).max(1_000_000).nullable(),
  isActive: z.boolean('isActive must be true or false'),
};

// Guests type codes in by hand, so they are stored UPPERCASE and "summer10" works as "SUMMER10".
const code = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, 'Code must be at least 3 characters')
  .max(20, 'Code must be at most 20 characters')
  .regex(/^[A-Z0-9_-]+$/, 'Code can only contain letters, digits, "_" and "-"');

export const createPromoCodeSchema = z.object({
  code,
  discountType: fields.discountType,
  discountValue: fields.discountValue,
  minNights: fields.minNights.optional(),
  validFrom: fields.validFrom,
  validUntil: fields.validUntil,
  maxUses: fields.maxUses.optional(),
  isActive: fields.isActive.optional(),
});

// The code itself is not editable: change it by creating a new code and switching the old one off.
export const updatePromoCodeSchema = z
  .object(fields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Send at least one field to update');

export const listPromoCodesQuerySchema = z.object({
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export type CreatePromoCodeInput = z.infer<typeof createPromoCodeSchema>;
export type UpdatePromoCodeInput = z.infer<typeof updatePromoCodeSchema>;
export type ListPromoCodesQuery = z.infer<typeof listPromoCodesQuerySchema>;