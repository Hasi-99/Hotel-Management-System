import type { Request, Response } from 'express';
import { availabilityQuerySchema } from './availability.schemas';
import { searchAvailability } from './availability.service';

export async function search(req: Request, res: Response) {
  // req.query can't be replaced in Express 5, so it is parsed here.
  const query = availabilityQuerySchema.parse(req.query);
  const result = await searchAvailability(query);

  // subtotalCents was only needed for sorting. Clients get the formatted strings.
  const roomTypes = result.roomTypes.map(({ price: { subtotalCents: _cents, ...price }, ...rest }) => ({ ...rest, price }));
  res.json({ success: true, data: { ...result, roomTypes } });
}
