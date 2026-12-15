import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, remove, update } from './roomTypes.controller';
import { createRoomTypeSchema, updateRoomTypeSchema } from './roomTypes.schemas';

export const roomTypesRouter = Router();

// Public: guests browse room types before they even have an account.
roomTypesRouter.get('/', list);
roomTypesRouter.get('/:id', getOne);

// Admin only: changing what the hotel sells.
roomTypesRouter.post('/', requireAuth, requireRole('ADMIN'), validateBody(createRoomTypeSchema), create);
roomTypesRouter.patch('/:id', requireAuth, requireRole('ADMIN'), validateBody(updateRoomTypeSchema), update);
roomTypesRouter.delete('/:id', requireAuth, requireRole('ADMIN'), remove);
