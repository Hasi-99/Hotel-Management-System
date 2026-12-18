import type { Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

interface LimiterOptions {
  windowMinutes: number;
  max: number;
  message: string;
  countSuccessful?: boolean;
  // By default requests are counted per IP address. Pass this to count per something else (e.g. per user).
  keyGenerator?: (req: Request) => string;
}

// Builds a limiter that answers with our normal error format (so the frontend
// handles a 429 exactly like any other API error).
function createLimiter({ windowMinutes, max, message, countSuccessful = true, keyGenerator }: LimiterOptions) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7', // sends RateLimit-* headers so clients know when to retry
    legacyHeaders: false,
    skipSuccessfulRequests: !countSuccessful,
    ...(keyGenerator ? { keyGenerator } : {}),
    skip: () => env.NODE_ENV === 'test', // automated tests would hit the limits instantly
    handler: (_req, _res, next) => next(new AppError(429, message, 'TOO_MANY_REQUESTS')),
  });
}

// Login: only FAILED attempts count, so a real user logging in normally is never blocked,
// but someone guessing passwords is stopped after 10 wrong tries per 15 minutes (per IP).
export const loginLimiter = createLimiter({
  windowMinutes: 15,
  max: 10,
  countSuccessful: false,
  message: 'Too many failed login attempts. Please try again in 15 minutes',
});

// Register: stops bots from mass-creating accounts.
export const registerLimiter = createLimiter({
  windowMinutes: 60,
  max: 10,
  message: 'Too many accounts created from this IP. Please try again later',
});

// Refresh: generous, because a normal app calls it every ~15 minutes.
export const refreshLimiter = createLimiter({
  windowMinutes: 15,
  max: 60,
  message: 'Too many requests. Please slow down',
});

// Public price quotes: generous for a real guest comparing dates, but too slow
// for somebody trying thousands of promo codes.
export const quoteLimiter = createLimiter({
  windowMinutes: 1,
  max: 20,
  message: 'Too many price checks. Please wait a minute and try again',
});

// Availability searches: a guest may try several date ranges in a row, but a script can't hammer it.
export const availabilityLimiter = createLimiter({
  windowMinutes: 1,
  max: 30,
  message: 'Too many searches. Please wait a minute and try again',
});

// Creating bookings: counted PER LOGGED-IN USER (not per IP), because every receptionist at the
// front desk shares one office IP address and must not block each other.
export const bookingLimiter = createLimiter({
  windowMinutes: 60,
  max: 30,
  message: 'Too many booking attempts. Please try again later',
  keyGenerator: (req) => req.user?.id ?? 'anonymous',
});
