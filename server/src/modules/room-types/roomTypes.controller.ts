import type { Request, Response } from 'express';
import { idParamSchema } from './roomTypes.schemas';
import {
  createRoomType,
  deleteRoomType,
  getRoomType,
  listRoomTypes,
  updateRoomType,
} from './roomTypes.service';

export async function list(_req: Request, res: Response) {
  const roomTypes = await listRoomTypes();
  res.json({ success: true, data: { roomTypes } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params); // a bad id throws a ZodError -> 400
  const roomType = await getRoomType(id);
  res.json({ success: true, data: { roomType } });
}

export async function create(req: Request, res: Response) {
  const roomType = await createRoomType(req.body);
  res.status(201).json({ success: true, data: { roomType } });
}

export async function update(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const roomType = await updateRoomType(id, req.body);
  res.json({ success: true, data: { roomType } });
}

export async function remove(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  await deleteRoomType(id);
  res.json({ success: true, data: null });
}
