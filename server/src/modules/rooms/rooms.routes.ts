import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, remove, update } from './rooms.controller';
import { createRoomSchema, updateRoomSchema } from './rooms.schemas';

export const roomsRouter = Router();

// Every rooms endpoint needs a login. Guests never see room numbers or statuses:
// they browse ROOM TYPES, and the hotel assigns the actual room.
roomsRouter.use(requireAuth);

// Staff can look.
const staff = requireRole('ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING');
roomsRouter.get('/', staff, list);
roomsRouter.get('/:id', staff, getOne);

// Only admins change the hotel's room inventory.
const admin = requireRole('ADMIN');
roomsRouter.post('/', admin, validateBody(createRoomSchema), create);
roomsRouter.patch('/:id', admin, validateBody(updateRoomSchema), update);
roomsRouter.delete('/:id', admin, remove);
