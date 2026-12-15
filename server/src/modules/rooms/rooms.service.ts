import type { Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import type {
  ChangeStatusInput,
  CreateRoomInput,
  HistoryQuery,
  ListRoomsQuery,
  UpdateRoomInput,
} from './rooms.schemas';
import { nextStatuses, rolesAllowedFor } from './rooms.status.rules';

// Every room response carries a small summary of its room type (id, name, capacity).
const withRoomType = {
  roomType: { select: { id: true, name: true, capacity: true } },
} as const;

async function findOrThrow(id: string) {
  const room = await prisma.room.findUnique({ where: { id }, include: withRoomType });
  if (!room) throw AppError.notFound('Room not found');
  return room;
}

async function assertNumberFree(number: string, exceptId?: string) {
  const clash = await prisma.room.findFirst({
    where: { number, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw AppError.conflict(`Room ${number} already exists`);
}

async function assertRoomTypeExists(roomTypeId: string) {
  const roomType = await prisma.roomType.findUnique({ where: { id: roomTypeId }, select: { id: true } });
  if (!roomType) throw AppError.badRequest('Room type not found');
}

export function listRooms(filters: ListRoomsQuery) {
  return prisma.room.findMany({
    where: filters, // fields that are undefined are simply ignored by Prisma
    include: withRoomType,
    orderBy: [{ floor: 'asc' }, { number: 'asc' }],
  });
}

export function getRoom(id: string) {
  return findOrThrow(id);
}

export async function createRoom(input: CreateRoomInput) {
  await assertNumberFree(input.number);
  await assertRoomTypeExists(input.roomTypeId);

  return prisma.room.create({
    data: {
      number: input.number,
      floor: input.floor,
      roomTypeId: input.roomTypeId,
      notes: input.notes,
      // status is not set: the database default (AVAILABLE) applies
    },
    include: withRoomType,
  });
}

export async function updateRoom(id: string, input: UpdateRoomInput) {
  await findOrThrow(id);
  if (input.number) await assertNumberFree(input.number, id);
  if (input.roomTypeId) await assertRoomTypeExists(input.roomTypeId);

  return prisma.room.update({ where: { id }, data: input, include: withRoomType });
}

export async function deleteRoom(id: string) {
  await findOrThrow(id);

  // A room with booking history must never disappear: old bookings, payments and
  // invoices all point at it. Such a room is taken out of service instead (Step R3: MAINTENANCE).
  const bookingCount = await prisma.booking.count({ where: { roomId: id } });
  if (bookingCount > 0) {
    throw AppError.conflict(
      `Cannot delete: this room has ${bookingCount} booking(s) on record. Set its status to MAINTENANCE instead`,
    );
  }

  await prisma.room.delete({ where: { id } }); // its status history is deleted with it (cascade)
}

// ───────────── Status changes (Step R3) ─────────────

// actor = the logged-in staff member, taken from their token (never from the request body).
export async function changeRoomStatus(
  actor: { id: string; role: Role },
  roomId: string,
  input: ChangeStatusInput,
) {
  const room = await findOrThrow(roomId);
  const from = room.status;
  const to = input.status;

  if (from === to) throw AppError.conflict(`Room ${room.number} is already ${to}`);

  const allowedRoles = rolesAllowedFor(from, to);
  if (!allowedRoles) {
    throw AppError.conflict(
      `A room cannot change from ${from} to ${to}. From ${from} it can only become: ${nextStatuses(from).join(', ')}`,
    );
  }
  if (!allowedRoles.includes(actor.role)) {
    throw AppError.forbidden(`Your role (${actor.role}) cannot change a room from ${from} to ${to}`);
  }

  return prisma.$transaction(async (tx) => {
    // "Change it only if it is STILL in the status we just read." If a colleague changed
    // the room a split second ago, count is 0 and we stop instead of overwriting their change.
    const { count } = await tx.room.updateMany({
      where: { id: roomId, status: from },
      data: { status: to },
    });
    if (count !== 1) {
      throw AppError.conflict('This room was just changed by someone else. Reload it and try again');
    }

    // The status change and its history entry are saved together or not at all.
    await tx.roomStatusLog.create({
      data: { roomId, fromStatus: from, toStatus: to, changedById: actor.id, note: input.note },
    });

    return tx.room.findUniqueOrThrow({ where: { id: roomId }, include: withRoomType });
  });
}

export async function getRoomHistory(roomId: string, { limit }: HistoryQuery) {
  await findOrThrow(roomId);

  return prisma.roomStatusLog.findMany({
    where: { roomId },
    orderBy: { createdAt: 'desc' }, // newest first
    take: limit,
    include: { changedBy: { select: { id: true, firstName: true, lastName: true, role: true } } },
  });
}
