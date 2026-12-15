import { Role } from '@prisma/client';
import { z } from 'zod';
import { registerSchema } from '../auth/auth.schemas';

// Reuse the exact same rules as public registration (email, password strength, names, phone),
// so there is one definition of "a valid email" or "a valid password" in the whole app.
const { email, password, firstName, lastName, phone } = registerSchema.shape;

// Unlike /register, an admin chooses the role here. It is required (no default),
// so nobody gets a role by accident.
export const createUserSchema = z.object({
  email,
  password,
  firstName,
  lastName,
  phone,
  role: z.enum(Role),
});

export const updateUserSchema = z
  .object({
    firstName,
    lastName,
    phone: phone.unwrap().nullable(), // null clears the phone number
    role: z.enum(Role),
    isActive: z.boolean('isActive must be true or false'),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'Send at least one field to update');
// Email is not editable here: changing it safely needs a verification flow.

export const listUsersQuerySchema = z.object({
  role: z.enum(Role).optional(),
  // z.coerce.boolean() would turn the text "false" into true, so we map it by hand.
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().trim().min(1).max(100).optional(), // searches email, first and last name
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
