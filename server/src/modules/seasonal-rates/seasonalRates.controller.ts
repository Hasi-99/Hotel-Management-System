import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { listSeasonalRatesQuerySchema } from './seasonalRates.schemas';
import {
  createSeasonalRate,
  deleteSeasonalRate,
  getSeasonalRate,
  listSeasonalRates,
  updateSeasonalRate,
} from './seasonalRates.service';

export async function list(req: Request, res: Response) {
  const query = listSeasonalRatesQuerySchema.parse(req.query);
  const seasonalRates = await listSeasonalRates(query);
  res.json({ success: true, data: { seasonalRates } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const seasonalRate = await getSeasonalRate(id);
  res.json({ success: true, data: { seasonalRate } });
}

export async function create(req: Request, res: Response) {
  const seasonalRate = await createSeasonalRate(req.body);
  res.status(201).json({ success: true, data: { seasonalRate } });
}

export async function update(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const seasonalRate = await updateSeasonalRate(id, req.body);
  res.json({ success: true, data: { seasonalRate } });
}

export async function remove(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  await deleteSeasonalRate(id);
  res.json({ success: true, data: null });
}