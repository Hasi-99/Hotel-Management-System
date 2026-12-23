import type { BookingStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { dateOnlyToDate, dateToDateOnly, todayInHotel } from '../../utils/dates';
import { decimalToCents, formatCents } from '../../utils/money';
import { env } from '../../config/env';
import { toPaymentSummaryDto } from '../payments/payments.dto';
import { MONEY_MOVED_STATUSES, summarize } from '../payments/payments.rules';
import { findAvailableRooms } from '../availability/availability.service';
import { nightsBetween, validateStay } from '../pricing/pricing.calculator';
import { rolesAllowedFor } from '../rooms/rooms.status.rules';
import { PROMO_NOT_VALID } from '../pricing/pricing.promo';
import { buildPriceSnapshot, priceStay } from '../pricing/pricing.service';
import { holdExpiresAt } from './bookings.holds.rules';
import { assertCanTransition } from './bookings.lifecycle';
import {
  assertGuestsFit,
  generateReference,
  isExclusionViolation,
  isReferenceCollision,
  resolveGuestId,
} from './bookings.rules';
import type { CreateBookingInput, HistoryQuery, ListBookingsQuery, ListMyBookingsQuery } from './bookings.schemas';

export interface Actor {
  id: string;
  role: Role;
}

const bookingInclude = {
  room: { select: { id: true, number: true, floor: true, status: true, roomType: { select: { id: true, name: true } } } },
  guest: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
  promoCode: { select: { code: true } },
  payments: { select: { type: true, status: true, amount: true } }, // for the payment summary only
} as const;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

// What a booking looks like to the person asking.
//  - staff see everything (room number, guest details)
//  - the guest sees their own booking WITHOUT the room number (the hotel assigns / may change rooms)
export function toBookingDto(b: BookingRow, view: 'staff' | 'guest') {
  const checkIn = dateToDateOnly(b.checkIn);
  const checkOut = dateToDateOnly(b.checkOut);
  const dto = {
    id: b.id,
    reference: b.reference,
    status: b.status,
    checkIn,
    checkOut,
    nights: nightsBetween(checkIn, checkOut),
    adults: b.adults,
    children: b.children,
    specialRequests: b.specialRequests,
    roomType: b.room.roomType,
    subtotal: b.subtotal.toFixed(2),
    discountAmount: b.discountAmount.toFixed(2),
    totalAmount: b.totalAmount.toFixed(2),
    promoCode: b.promoCode?.code ?? null,
    payment: toPaymentSummaryDto(
      summarize(
        decimalToCents(b.totalAmount),
        b.payments.map((p) => ({ type: p.type, status: p.status, amountCents: decimalToCents(p.amount) })),
      ),
    ),
    // Until when the room is held for an UNPAID pending booking (null = no deadline). Show it as "pay before ...".
    holdExpiresAt:
      holdExpiresAt({
        status: b.status,
        createdAt: b.createdAt,
        holdMinutes: env.BOOKING_HOLD_MINUTES,
        hasMoneyPaid: b.payments.some((p) => MONEY_MOVED_STATUSES.includes(p.status)),
      })?.toISOString() ?? null,
    priceBreakdown: b.priceBreakdown,
    actualCheckInAt: b.actualCheckInAt,
    actualCheckOutAt: b.actualCheckOutAt,
    createdAt: b.createdAt,
  };
  return view === 'staff'
    ? { ...dto, room: { id: b.room.id, number: b.room.number, floor: b.room.floor }, guest: b.guest }
    : dto;
}

const MAX_ATTEMPTS = 3;

export async function createBooking(actor: Actor, input: CreateBookingInput, now: Date = new Date()) {
  validateStay(input.checkIn, input.checkOut, todayInHotel(now));
  const guestId = resolveGuestId(actor, input.guestId);

  const roomType = await prisma.roomType.findUnique({ where: { id: input.roomTypeId } });
  if (!roomType) throw AppError.notFound('Room type not found');
  assertGuestsFit(input.adults, input.children, roomType.capacity);

  // Staff booking for somebody: that somebody must be a real, active GUEST account.
  // (Always checked for staff, even when the id sent is their own: a staff account is not a guest.
  // A guest can only ever book for themselves, see resolveGuestId, so there is nothing to check.)
  if (actor.role !== 'GUEST') {
    const guest = await prisma.user.findUnique({ where: { id: guestId } });
    if (!guest || !guest.isActive || guest.role !== 'GUEST') throw AppError.badRequest('Guest account not found');
  }

  const attemptOnce = () =>
    prisma.$transaction(async (tx) => {
      // 1. The price, worked out by the same code the public quote uses.
      const priced = await priceStay({ roomType, checkIn: input.checkIn, checkOut: input.checkOut, promoCode: input.promoCode, now }, tx);

      // A quote just shows "code not applied", but a BOOKING must not quietly charge the full price
      // to a guest who thinks they have a discount. So a bad code stops the booking.
      if (priced.promo && !priced.promo.applied) throw AppError.badRequest(priced.promo.reason);

      // 2. A room of this type that is free for these dates (same rules as the availability search).
      const [room] = await findAvailableRooms({ checkIn: input.checkIn, checkOut: input.checkOut, roomTypeIds: [roomType.id] }, tx);
      if (!room) throw AppError.conflict('No rooms of this type are available for these dates');

      // 3. Use up one use of the promo code. The database serialises these updates, so two guests
      //    can never both take the last use. If we overshoot, the whole booking is rolled back.
      if (priced.promo?.applied) {
        const used = await tx.promoCode.update({
          where: { id: priced.promo.id },
          data: { usedCount: { increment: 1 } },
          select: { usedCount: true, maxUses: true },
        });
        if (used.maxUses !== null && used.usedCount > used.maxUses) throw AppError.badRequest(PROMO_NOT_VALID);
      }

      // 4. Save it. If another booking grabbed this room a split second ago, the database's
      //    booking_no_overlap constraint refuses this insert, and we try again (see below).
      return tx.booking.create({
        data: {
          reference: generateReference(),
          guestId,
          roomId: room.id,
          checkIn: dateOnlyToDate(input.checkIn),
          checkOut: dateOnlyToDate(input.checkOut),
          adults: input.adults,
          children: input.children,
          specialRequests: input.specialRequests ?? null,
          subtotal: formatCents(priced.subtotalCents),
          discountAmount: formatCents(priced.discountCents),
          totalAmount: formatCents(priced.totalCents),
          priceBreakdown: buildPriceSnapshot(priced, roomType, now),
          promoCodeId: priced.promo?.applied ? priced.promo.id : null,
        },
        include: bookingInclude,
      });
    });

  for (let attempt = 1; ; attempt++) {
    try {
      const booking = await attemptOnce();
      return toBookingDto(booking, actor.role === 'GUEST' ? 'guest' : 'staff');
    } catch (err) {
      const raceLost = isExclusionViolation(err);
      // Lost a race for a room, or (very unlikely) got a duplicate reference: look again.
      // The room that was just taken is now excluded, so another room of the type may still work.
      if ((raceLost || isReferenceCollision(err)) && attempt < MAX_ATTEMPTS) continue;
      if (raceLost) throw AppError.conflict('Those dates were just booked by someone else. Please search again');
      throw err;
    }
  }
}

function pageMeta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

export async function listMyBookings(actor: Actor, query: ListMyBookingsQuery) {
  const where = { guestId: actor.id, status: query.status };
  const [rows, total] = await prisma.$transaction([
    prisma.booking.findMany({
      where,
      include: bookingInclude,
      orderBy: [{ checkIn: 'desc' }, { createdAt: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.booking.count({ where }),
  ]);
  return { bookings: rows.map((b) => toBookingDto(b, 'guest')), pagination: pageMeta(query.page, query.limit, total) };
}

export async function listBookings(query: ListBookingsQuery) {
  const { status, guestId, roomId, from, to, q, page, limit } = query;

  const where: Prisma.BookingWhereInput = {
    status,
    guestId,
    roomId,
    ...(from || to
      ? { checkIn: { ...(from ? { gte: dateOnlyToDate(from) } : {}), ...(to ? { lte: dateOnlyToDate(to) } : {}) } }
      : {}),
    ...(q
      ? {
          OR: [
            { reference: { contains: q, mode: 'insensitive' } },
            { guest: { email: { contains: q, mode: 'insensitive' } } },
            { guest: { firstName: { contains: q, mode: 'insensitive' } } },
            { guest: { lastName: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [rows, total] = await prisma.$transaction([
    prisma.booking.findMany({
      where,
      include: bookingInclude,
      orderBy: [{ checkIn: 'asc' }, { createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.booking.count({ where }),
  ]);
  return { bookings: rows.map((b) => toBookingDto(b, 'staff')), pagination: pageMeta(page, limit, total) };
}

export async function getBooking(actor: Actor, id: string) {
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });

  // A guest asking for somebody else's booking gets "not found", the same answer as for a booking
  // that does not exist, so ids can't be probed to find out which bookings exist.
  if (!booking || (actor.role === 'GUEST' && booking.guestId !== actor.id)) {
    throw AppError.notFound('Booking not found');
  }
  return toBookingDto(booking, actor.role === 'GUEST' ? 'guest' : 'staff');
}

// ───────────── Lifecycle (Step B2) ─────────────

// Why a room is not ready for a guest to move in, in words the front desk can act on.
function roomNotReadyMessage(number: string, status: string): string {
  switch (status) {
    case 'DIRTY':
      return `Room ${number} is DIRTY: it has to be cleaned and marked AVAILABLE before the guest checks in`;
    case 'MAINTENANCE':
      return `Room ${number} is out of service (MAINTENANCE). Move this booking to another room first (reassign-room)`;
    case 'OCCUPIED':
      return `Room ${number} is still OCCUPIED: the previous guest has not checked out yet`;
    default:
      return `Room ${number} is ${status} and cannot take a guest right now`;
  }
}

// One function for every step of a booking's life: confirm, cancel, check-in, check-out, no-show.
// The rules (what, who, when) live in bookings.lifecycle.ts. This does the work around them.
export async function changeBookingStatus(
  actor: Actor,
  id: string,
  to: BookingStatus,
  note: string | undefined,
  now: Date = new Date(),
) {
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  // Same answer for "does not exist" and "belongs to another guest" (see getBooking).
  if (!booking || (actor.role === 'GUEST' && booking.guestId !== actor.id)) throw AppError.notFound('Booking not found');

  const from = booking.status;
  assertCanTransition({
    from,
    to,
    role: actor.role,
    today: todayInHotel(now),
    checkIn: dateToDateOnly(booking.checkIn),
    checkOut: dateToDateOnly(booking.checkOut),
  });

  const room = booking.room;
  if (to === 'CHECKED_IN') {
    // The same room rules as the manual status endpoint: only an AVAILABLE room can become OCCUPIED.
    const roles = rolesAllowedFor(room.status, 'OCCUPIED');
    if (!roles || !roles.includes(actor.role)) throw AppError.conflict(roomNotReadyMessage(room.number, room.status));
  }

  const updated = await prisma.$transaction(async (tx) => {
    // "Change it only if it is STILL in the status we just read": if a colleague changed this
    // booking a split second ago, count is 0 and we stop instead of overwriting their change.
    const { count } = await tx.booking.updateMany({
      where: { id, status: from },
      data: {
        status: to,
        ...(to === 'CHECKED_IN' ? { actualCheckInAt: now } : {}),
        ...(to === 'CHECKED_OUT' ? { actualCheckOutAt: now } : {}),
      },
    });
    if (count !== 1) throw AppError.conflict('This booking was just changed by someone else. Reload it and try again');

    await tx.bookingStatusLog.create({ data: { bookingId: id, fromStatus: from, toStatus: to, changedById: actor.id, note } });

    if (to === 'CANCELLED' && booking.promoCodeId) {
      // A cancelled booking gives its promo use back, so limited codes are not used up by cancellations.
      await tx.promoCode.updateMany({ where: { id: booking.promoCodeId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    }

    if (to === 'CHECKED_IN') {
      const moved = await tx.room.updateMany({ where: { id: room.id, status: 'AVAILABLE' }, data: { status: 'OCCUPIED' } });
      if (moved.count !== 1) throw AppError.conflict(`Room ${room.number} just changed state and is not ready any more. Check it and try again`);
      await tx.roomStatusLog.create({
        data: { roomId: room.id, fromStatus: 'AVAILABLE', toStatus: 'OCCUPIED', changedById: actor.id, note: `Check-in ${booking.reference}` },
      });
    }

    if (to === 'CHECKED_OUT') {
      // The room becomes DIRTY for housekeeping. If somebody already changed the room by hand, leave it alone.
      const moved = await tx.room.updateMany({ where: { id: room.id, status: 'OCCUPIED' }, data: { status: 'DIRTY' } });
      if (moved.count === 1) {
        await tx.roomStatusLog.create({
          data: { roomId: room.id, fromStatus: 'OCCUPIED', toStatus: 'DIRTY', changedById: actor.id, note: `Check-out ${booking.reference}` },
        });
      }
    }

    return tx.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
  });

  return toBookingDto(updated, actor.role === 'GUEST' ? 'guest' : 'staff');
}

// Move a booking to another room of the SAME room type (the price does not change).
// Used when the assigned room turns out to be unusable (maintenance, not cleaned, a leak...).
export async function reassignRoom(actor: Actor, id: string, roomId: string | undefined) {
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking) throw AppError.notFound('Booking not found');

  if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') {
    throw AppError.conflict(`The room can only be changed before check-in (this booking is ${booking.status})`);
  }

  const checkIn = dateToDateOnly(booking.checkIn);
  const checkOut = dateToDateOnly(booking.checkOut);
  const from = booking.status;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Free rooms of this type for these dates. The booking's current room is not in the list,
      // because this booking itself is what blocks it.
      const free = await findAvailableRooms({ checkIn, checkOut, roomTypeIds: [booking.room.roomType.id] }, tx);
      const target = roomId ? free.find((r) => r.id === roomId) : free[0];

      if (!target) {
        throw AppError.conflict(
          roomId
            ? 'That room is not available for these dates, or it is a different room type'
            : 'No other room of this type is available for these dates',
        );
      }

      const { count } = await tx.booking.updateMany({ where: { id, status: from }, data: { roomId: target.id } });
      if (count !== 1) throw AppError.conflict('This booking was just changed by someone else. Reload it and try again');

      await tx.bookingStatusLog.create({
        data: {
          bookingId: id,
          fromStatus: from,
          toStatus: from, // the status stays the same: this entry records a room move
          changedById: actor.id,
          note: `Room changed from ${booking.room.number} to ${target.number}`,
        },
      });
      return tx.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
    });
    return toBookingDto(updated, 'staff');
  } catch (err) {
    // Another booking took that room at the very same moment (database constraint).
    if (isExclusionViolation(err)) throw AppError.conflict('That room was just booked by someone else. Please try again');
    throw err;
  }
}

export async function getBookingHistory(id: string, { limit }: HistoryQuery) {
  const exists = await prisma.booking.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw AppError.notFound('Booking not found');

  return prisma.bookingStatusLog.findMany({
    where: { bookingId: id },
    orderBy: { createdAt: 'desc' }, // newest first
    take: limit,
    include: { changedBy: { select: { id: true, firstName: true, lastName: true, role: true } } },
  });
}
