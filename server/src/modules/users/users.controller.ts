import type { Request, Response } from 'express';
import { idParamSchema } from '../room-types/roomTypes.schemas';
import { listUsersQuerySchema } from './users.schemas';
import { createUser, getUser, listUsers, updateUser } from './users.service';

export async function list(req: Request, res: Response) {
  const query = listUsersQuerySchema.parse(req.query);
  const { users, pagination } = await listUsers(query);
  res.json({ success: true, data: { users, pagination } });
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  const user = await getUser(id);
  res.json({ success: true, data: { user } });
}

export async function create(req: Request, res: Response) {
  const user = await createUser(req.body);
  res.status(201).json({ success: true, data: { user } });
}

export async function update(req: Request, res: Response) {
  const { id } = idParamSchema.parse(req.params);
  // requireAuth guarantees req.user exists on this route.
  const user = await updateUser(req.user!.id, id, req.body);
  res.json({ success: true, data: { user } });
}
