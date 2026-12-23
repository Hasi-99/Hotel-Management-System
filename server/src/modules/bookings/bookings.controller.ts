import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import type { BookingStatus } from '@prisma/client';
import { env } from '../../config/env';
import { expireHoldsQuerySchema, historyQuerySchema, listBookingsQuerySchema, listMyBookingsQuerySchema } from './bookings.schemas';
import {
  changeBookingStatus,
  createBooking,
  getBooking,
  getBookingHistory,
  listBookings,
  listMyBookings,
  reassignRoom,
} from './bookings.service';
import { expireStaleHolds } from './bookings.holds';
import { resolveOlderThanMinutes } from './bookings.holds.rules';

// requireAuth guarantees req.user exists on every route in this module.

export async function create(req: Request, res: Response) {
  const booking = await createBooking(req.user!, req.body);
  res.status(201).json({ success: true, data: { booking } });
}

export async function mine(req: Request, res: Response) {
  const query = listMyBookingsQuerySchema.parse(req.query);
  const { bookings, pagination } = await listMyBookings(req.user!, query);
  res.json({ success: true, data: { bookings, pagination } });
}

export async function list(req: Request, res: Response) {
  const query = listBookingsQuerySchema.parse(req.query);
  const { bookings, pagination } = await listBookings(query);
  res.json({ success: true, data: { bookings, pagination } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const booking = await getBooking(req.user!, id);
  res.json({ success: true, data: { booking } });
}

// ───────────── Lifecycle (Step B2) ─────────────

// confirm / cancel / check-in / check-out / no-show all work the same way: change to a given status.
function statusAction(to: BookingStatus) {
  return async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const booking = await changeBookingStatus(req.user!, id, to, req.body.note);
    res.json({ success: true, data: { booking } });
  };
}

export const confirm = statusAction('CONFIRMED');
export const cancel = statusAction('CANCELLED');
export const checkIn = statusAction('CHECKED_IN');
export const checkOut = statusAction('CHECKED_OUT');
export const noShow = statusAction('NO_SHOW');

export async function reassign(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const booking = await reassignRoom(req.user!, id, req.body.roomId);
  res.json({ success: true, data: { booking } });
}

export async function history(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const query = historyQuerySchema.parse(req.query);
  const history = await getBookingHistory(id, query);
  res.json({ success: true, data: { history } });
}

// Runs the hold-expiry job right now (the same code the background job runs every minute).
export async function expireHolds(req: Request, res: Response) {
  const { olderThanMinutes } = expireHoldsQuerySchema.parse(req.query);
  const minutes = resolveOlderThanMinutes({
    requested: olderThanMinutes,
    configured: env.BOOKING_HOLD_MINUTES,
    isProduction: env.NODE_ENV === 'production',
  });
  const result = await expireStaleHolds({ olderThanMinutes: minutes });
  res.json({ success: true, data: { ...result, count: result.expired.length } });
}
