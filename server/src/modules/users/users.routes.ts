import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, update } from './users.controller';
import { createUserSchema, updateUserSchema } from './users.schemas';

export const usersRouter = Router();

// Managing accounts is admin-only, for every endpoint in this file.
usersRouter.use(requireAuth, requireRole('ADMIN'));

usersRouter.get('/', list);
usersRouter.get('/:id', getOne);
usersRouter.post('/', validateBody(createUserSchema), create);
usersRouter.patch('/:id', validateBody(updateUserSchema), update);

// There is deliberately NO delete endpoint. Users are referenced by bookings and
// room-status history, so an account is switched off (isActive: false), never erased.
