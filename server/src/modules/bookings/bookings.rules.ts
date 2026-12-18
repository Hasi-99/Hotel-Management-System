import { randomInt } from 'node:crypto';
import { AppError } from '../../utils/AppError';

// Small pure rules for bookings (no database), so they can be tested one by one.

// A guest books for themselves. Front-desk staff book ON BEHALF of a guest, so they must say who.
export function resolveGuestId(actor: { id: string; role: string }, bodyGuestId?: string): string {
  if (actor.role === 'GUEST') {
    if (bodyGuestId && bodyGuestId !== actor.id) throw AppError.forbidden('You can only make bookings for yourself');
    return actor.id;
  }
  if (!bodyGuestId) throw AppError.badRequest('guestId is required when booking on behalf of a guest');
  return bodyGuestId;
}

export function assertGuestsFit(adults: number, children: number, capacity: number) {
  if (adults + children > capacity) {
    throw AppError.badRequest(`This room type sleeps at most ${capacity} guest${capacity === 1 ? '' : 's'}`);
  }
}

// The database refused a booking because another one already holds that room (the
// booking_no_overlap constraint). Prisma wraps this error in different ways depending on its
// version, so look at every place the message / Postgres error code can appear.
export function isExclusionViolation(err: unknown): boolean {
  const e = err as { message?: unknown; code?: unknown; meta?: { code?: unknown; message?: unknown } } | null;
  if (!e) return false;
  const texts = [e.message, e.meta?.message].filter((t): t is string => typeof t === 'string');
  return (
    e.code === '23P01' ||
    e.meta?.code === '23P01' ||
    texts.some((t) => t.includes('booking_no_overlap') || t.includes('exclusion constraint'))
  );
}

// Two bookings got the same random reference (practically impossible, but handled).
export function isReferenceCollision(err: unknown): boolean {
  const e = err as { code?: unknown; meta?: { target?: unknown } } | null;
  if (e?.code !== 'P2002') return false;
  const target = e.meta?.target;
  return Array.isArray(target) ? target.includes('reference') : typeof target === 'string' && target.includes('reference');
}

// Easy to read out over the phone: no 0/O or 1/I/L look-alikes.  e.g. HMS-K7QX4M2P
const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function generateReference(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return `HMS-${code}`;
}
