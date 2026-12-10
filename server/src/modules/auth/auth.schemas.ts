import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email('Invalid email address'));

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

const name = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(50, `${label} is too long`);

// NOTE: there is deliberately NO "role" field here. Anyone can call /register,
// so letting the client choose a role would let anybody make themselves ADMIN.
// Public registration always creates a GUEST. Staff accounts are created by an admin later.
export const registerSchema = z.object({
  email,
  password,
  firstName: name('First name'),
  lastName: name('Last name'),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{7,20}$/, 'Invalid phone number')
    .optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

// Login does NOT re-apply the password-strength rules: we only compare against the stored hash.
export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;
