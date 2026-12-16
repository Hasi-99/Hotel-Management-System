import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, update } from './promoCodes.controller';
import { createPromoCodeSchema, updatePromoCodeSchema } from './promoCodes.schemas';

export const promoCodesRouter = Router();

promoCodesRouter.use(requireAuth);

// Front desk can look codes up (to tell a guest which code applies). Only admins change them.
const canView = requireRole('ADMIN', 'RECEPTIONIST');
promoCodesRouter.get('/', canView, list);
promoCodesRouter.get('/:id', canView, getOne);

const admin = requireRole('ADMIN');
promoCodesRouter.post('/', admin, validateBody(createPromoCodeSchema), create);
promoCodesRouter.patch('/:id', admin, validateBody(updatePromoCodeSchema), update);