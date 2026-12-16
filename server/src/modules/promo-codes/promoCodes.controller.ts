import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { listPromoCodesQuerySchema } from './promoCodes.schemas';
import { createPromoCode, getPromoCode, listPromoCodes, updatePromoCode } from './promoCodes.service';

export async function list(req: Request, res: Response) {
  const query = listPromoCodesQuerySchema.parse(req.query);
  const promoCodes = await listPromoCodes(query);
  res.json({ success: true, data: { promoCodes } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const promoCode = await getPromoCode(id);
  res.json({ success: true, data: { promoCode } });
}

export async function create(req: Request, res: Response) {
  const promoCode = await createPromoCode(req.body);
  res.status(201).json({ success: true, data: { promoCode } });
}

export async function update(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const promoCode = await updatePromoCode(id, req.body);
  res.json({ success: true, data: { promoCode } });
}