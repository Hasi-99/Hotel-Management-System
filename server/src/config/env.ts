import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  CLIENT_URL: z.string().min(1).default('http://localhost:5173'),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),

  // Money. All prices and payments are in this one currency (ISO code, e.g. LKR, USD).
  HOTEL_CURRENCY: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'HOTEL_CURRENCY must be a 3-letter currency code, e.g. LKR')
    .default('LKR'),
  // How much of the total must be paid before a booking is confirmed automatically (0 to 100).
  DEPOSIT_PERCENT: z.coerce.number().int().min(0).max(100).default(30),

  // How long an UNPAID pending booking holds its room before it is cancelled automatically.
  // 0 switches the automatic expiry off.
  BOOKING_HOLD_MINUTES: z.coerce.number().int().min(0).max(43_200).default(1440),

  // The hotel's local timezone (IANA name). "Today", promo expiry days and booking
  // dates are all worked out in this zone, not in the server's or the guest's.
  HOTEL_TIMEZONE: z
    .string()
    .default('Asia/Colombo')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'HOTEL_TIMEZONE must be a valid IANA timezone, e.g. Asia/Colombo'),
});

const parsed = envSchema.safeParse(process.env);

// Fail fast: refuse to start with a broken configuration.
if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;