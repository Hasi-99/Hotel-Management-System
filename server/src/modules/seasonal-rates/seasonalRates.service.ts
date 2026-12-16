import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { dateOnlyToDate, dateToDateOnly } from '../../utils/dates';
import type {
  CreateSeasonalRateInput,
  ListSeasonalRatesQuery,
  UpdateSeasonalRateInput,
} from './seasonalRates.schemas';

const withRoomType = { roomType: { select: { id: true, name: true } } } as const;

// What the API sends out: dates as "YYYY-MM-DD", the multiplier as a 2-decimal string.
function toDto<T extends { startDate: Date; endDate: Date; multiplier: { toFixed(n: number): string } }>(rate: T) {
  return {
    ...rate,
    startDate: dateToDateOnly(rate.startDate),
    endDate: dateToDateOnly(rate.endDate),
    multiplier: rate.multiplier.toFixed(2),
  };
}

async function findOrThrow(id: string) {
  const rate = await prisma.seasonalRate.findUnique({ where: { id }, include: withRoomType });
  if (!rate) throw AppError.notFound('Seasonal rate not found');
  return rate;
}

async function assertRoomTypeExists(roomTypeId: string | null | undefined) {
  if (!roomTypeId) return; // null / missing = applies to all room types
  const roomType = await prisma.roomType.findUnique({ where: { id: roomTypeId }, select: { id: true } });
  if (!roomType) throw AppError.badRequest('Room type not found');
}

export async function listSeasonalRates(query: ListSeasonalRatesQuery) {
  const rates = await prisma.seasonalRate.findMany({
    where: { roomTypeId: query.roomTypeId },
    include: withRoomType,
    orderBy: [{ startDate: 'asc' }, { name: 'asc' }],
  });
  return rates.map(toDto);
}

export async function getSeasonalRate(id: string) {
  return toDto(await findOrThrow(id));
}

export async function createSeasonalRate(input: CreateSeasonalRateInput) {
  await assertRoomTypeExists(input.roomTypeId);

  const created = await prisma.seasonalRate.create({
    data: {
      name: input.name,
      startDate: dateOnlyToDate(input.startDate),
      endDate: dateOnlyToDate(input.endDate),
      multiplier: input.multiplier,
      roomTypeId: input.roomTypeId ?? null,
    },
    include: withRoomType,
  });
  return toDto(created);
}

export async function updateSeasonalRate(id: string, input: UpdateSeasonalRateInput) {
  const existing = await findOrThrow(id);
  await assertRoomTypeExists(input.roomTypeId);

  // The schema can only compare the two dates when BOTH are sent. If only one is sent,
  // compare it with the one already saved.
  const start = input.startDate ?? dateToDateOnly(existing.startDate);
  const end = input.endDate ?? dateToDateOnly(existing.endDate);
  if (end < start) throw AppError.badRequest('End date must not be before the start date');

  const updated = await prisma.seasonalRate.update({
    where: { id },
    data: {
      name: input.name,
      startDate: input.startDate ? dateOnlyToDate(input.startDate) : undefined,
      endDate: input.endDate ? dateOnlyToDate(input.endDate) : undefined,
      multiplier: input.multiplier,
      roomTypeId: input.roomTypeId, // null = "make it apply to all room types"
    },
    include: withRoomType,
  });
  return toDto(updated);
}

// Safe to really delete: bookings keep their own copy of the price breakdown,
// so removing a season never changes a booking that was already made.
export async function deleteSeasonalRate(id: string) {
  await findOrThrow(id);
  await prisma.seasonalRate.delete({ where: { id } });
}