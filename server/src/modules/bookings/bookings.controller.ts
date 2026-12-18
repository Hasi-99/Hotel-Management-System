import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { listBookingsQuerySchema, listMyBookingsQuerySchema } from './bookings.schemas';
import { createBooking, getBooking, listBookings, listMyBookings } from './bookings.service';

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
