import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { historyQuerySchema, listRoomsQuerySchema } from './rooms.schemas';
import {
  changeRoomStatus,
  createRoom,
  deleteRoom,
  getRoom,
  getRoomHistory,
  listRooms,
  updateRoom,
} from './rooms.service';

export async function list(req: Request, res: Response) {
  // req.query can't be replaced in Express 5, so we parse it here instead of in a middleware.
  const filters = listRoomsQuerySchema.parse(req.query);
  const rooms = await listRooms(filters);
  res.json({ success: true, data: { rooms } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const room = await getRoom(id);
  res.json({ success: true, data: { room } });
}

export async function create(req: Request, res: Response) {
  const room = await createRoom(req.body);
  res.status(201).json({ success: true, data: { room } });
}

export async function update(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const room = await updateRoom(id, req.body);
  res.json({ success: true, data: { room } });
}

export async function remove(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  await deleteRoom(id);
  res.json({ success: true, data: null });
}

export async function changeStatus(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  // requireAuth guarantees req.user exists on this route.
  const room = await changeRoomStatus(req.user!, id, req.body);
  res.json({ success: true, data: { room } });
}

export async function history(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const query = historyQuerySchema.parse(req.query);
  const history = await getRoomHistory(id, query);
  res.json({ success: true, data: { history } });
}
