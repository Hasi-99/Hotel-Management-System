import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { todayInHotel } from '../../utils/dates';
import { decimalToCents, formatCents } from '../../utils/money';
import { calculateStayPrice, validateStay } from '../pricing/pricing.calculator';
import { loadSeasonRules } from '../pricing/pricing.service';
import { overlappingBookingWhere } from './availability.rules';
import type { AvailabilityQuery } from './availability.schemas';

type Db = Prisma.TransactionClient | typeof prisma;

// Every room that can be sold for these dates: not out of service, and with no overlapping booking.
// Used by the search below, and (Step B1) to pick the room when a booking is created.
export function findAvailableRooms(
  stay: { checkIn: string; checkOut: string; roomTypeIds?: string[] },
  db: Db = prisma,
) {
  return db.room.findMany({
    where: {
      status: { not: 'MAINTENANCE' }, // out-of-service rooms are never sold
      ...(stay.roomTypeIds ? { roomTypeId: { in: stay.roomTypeIds } } : {}),
      bookings: { none: overlappingBookingWhere(stay.checkIn, stay.checkOut) },
    },
    select: { id: true, number: true, roomTypeId: true },
    orderBy: { number: 'asc' },
  });
}

export async function searchAvailability(query: AvailabilityQuery, now: Date = new Date()) {
  const nights = validateStay(query.checkIn, query.checkOut, todayInHotel(now));

  if (query.roomTypeId) {
    const exists = await prisma.roomType.findUnique({ where: { id: query.roomTypeId }, select: { id: true } });
    if (!exists) throw AppError.notFound('Room type not found');
  }

  const roomTypes = await prisma.roomType.findMany({
    where: { id: query.roomTypeId, capacity: { gte: query.guests } },
    orderBy: { basePrice: 'asc' },
  });

  const result = {
    checkIn: query.checkIn,
    checkOut: query.checkOut,
    nights,
    guests: query.guests,
    roomTypes: [] as ReturnType<typeof describeRoomType>[],
  };
  if (roomTypes.length === 0) return result;

  // Two queries for ALL room types together (not one per type): the free rooms, and the seasons.
  const [freeRooms, seasons] = await Promise.all([
    findAvailableRooms({ checkIn: query.checkIn, checkOut: query.checkOut, roomTypeIds: roomTypes.map((t) => t.id) }),
    loadSeasonRules(query.checkIn, query.checkOut),
  ]);

  const roomsLeft = new Map<string, number>();
  for (const room of freeRooms) roomsLeft.set(room.roomTypeId, (roomsLeft.get(room.roomTypeId) ?? 0) + 1);

  result.roomTypes = roomTypes.map((rt) => {
    const stay = calculateStayPrice({
      basePriceCents: decimalToCents(rt.basePrice),
      weekendMultiplier: rt.weekendMultiplier.toNumber(),
      roomTypeId: rt.id,
      checkIn: query.checkIn,
      checkOut: query.checkOut,
      seasons,
    });
    return describeRoomType(rt, roomsLeft.get(rt.id) ?? 0, nights, stay.subtotalCents);
  });

  // Rooms you can actually book first, then cheapest first. Sold-out types stay in the list
  // (marked available: false) so the guest can see what exists and try other dates.
  result.roomTypes.sort((a, b) => Number(b.available) - Number(a.available) || a.price.subtotalCents - b.price.subtotalCents);
  return result;
}

function describeRoomType(
  rt: { id: string; name: string; description: string; capacity: number; amenities: string[]; imageUrls: string[] },
  roomsLeft: number,
  nights: number,
  subtotalCents: number,
) {
  return {
    id: rt.id,
    name: rt.name,
    description: rt.description,
    capacity: rt.capacity,
    amenities: rt.amenities,
    imageUrls: rt.imageUrls,
    available: roomsLeft > 0,
    roomsLeft,
    price: {
      subtotal: formatCents(subtotalCents),
      averagePerNight: formatCents(Math.round(subtotalCents / nights)),
      subtotalCents, // used for sorting; removed before sending (see controller)
    },
  };
}
