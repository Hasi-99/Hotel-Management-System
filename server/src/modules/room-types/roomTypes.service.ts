import type { RoomType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import type { CreateRoomTypeInput, UpdateRoomTypeInput } from './roomTypes.schemas';

// Money is sent to clients as STRINGS with 2 decimals ("120.00"), never as floats.
// Floats can't represent values like 0.1 exactly, which is how rounding bugs creep into billing.
export function toRoomTypeDto(rt: RoomType) {
  return {
    ...rt,
    basePrice: rt.basePrice.toFixed(2),
    weekendMultiplier: rt.weekendMultiplier.toFixed(2),
  };
}

async function findOrThrow(id: string) {
  const roomType = await prisma.roomType.findUnique({ where: { id } });
  if (!roomType) throw AppError.notFound('Room type not found');
  return roomType;
}

// "Deluxe" and "deluxe" should count as the same name.
async function assertNameFree(name: string, exceptId?: string) {
  const clash = await prisma.roomType.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw AppError.conflict('A room type with this name already exists');
}

export async function listRoomTypes() {
  const items = await prisma.roomType.findMany({ orderBy: { basePrice: 'asc' } });
  return items.map(toRoomTypeDto);
}

export async function getRoomType(id: string) {
  return toRoomTypeDto(await findOrThrow(id));
}

export async function createRoomType(input: CreateRoomTypeInput) {
  await assertNameFree(input.name);

  const created = await prisma.roomType.create({
    data: {
      name: input.name,
      description: input.description,
      capacity: input.capacity,
      basePrice: input.basePrice,
      weekendMultiplier: input.weekendMultiplier, // undefined -> database default (1.15)
      amenities: input.amenities ?? [],
      imageUrls: input.imageUrls ?? [],
    },
  });
  return toRoomTypeDto(created);
}

export async function updateRoomType(id: string, input: UpdateRoomTypeInput) {
  await findOrThrow(id);
  if (input.name) await assertNameFree(input.name, id);

  // Only the fields the client actually sent are changed.
  const updated = await prisma.roomType.update({ where: { id }, data: input });
  return toRoomTypeDto(updated);
}

export async function deleteRoomType(id: string) {
  await findOrThrow(id);

  const roomCount = await prisma.room.count({ where: { roomTypeId: id } });
  if (roomCount > 0) {
    throw AppError.conflict(
      `Cannot delete: ${roomCount} room(s) still use this room type. Move or delete those rooms first`,
    );
  }

  await prisma.roomType.delete({ where: { id } });
}
