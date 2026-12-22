import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { listBookingPayments, recordPayment, refundPayment } from './payments.service';

// requireAuth guarantees req.user exists on every route that uses these.

export async function record(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const result = await recordPayment(req.user!, id, req.body);
  res.status(201).json({ success: true, data: result });
}

export async function listForBooking(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const result = await listBookingPayments(req.user!, id);
  res.json({ success: true, data: result });
}

export async function refund(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const result = await refundPayment(req.user!, id, req.body);
  res.status(201).json({ success: true, data: result });
}
