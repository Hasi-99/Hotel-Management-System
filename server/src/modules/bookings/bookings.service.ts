import type { Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { dateOnlyToDate, dateToDateOnly, todayInHotel } from '../../utils/dates';
import { formatCents } from '../../utils/money';
import { findAvailableRooms } from '../availability/availability.service';
import { nightsBetween, validateStay } from '../pricing/pricing.calculator';
import { PROMO_NOT_VALID } from '../pricing/pricing.promo';
import { buildPriceSnapshot, priceStay } from '../pricing/pricing.service';
import {
  assertGuestsFit,
  generateReference,
  isExclusionViolation,
  isReferenceCollision,
  resolveGuestId,
} from './bookings.rules';
import type { CreateBookingInput, ListBookingsQuery, ListMyBookingsQuery } from './bookings.schemas';

export interface Actor {
  id: string;
  role: Role;
}

const bookingInclude = {
  room: { select: { id: true, number: true, floor: true, roomType: { select: { id: true, name: true } } } },
  guest: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
  promoCode: { select: { code: true } },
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
