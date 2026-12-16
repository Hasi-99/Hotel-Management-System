import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, remove, update } from './seasonalRates.controller';
import { createSeasonalRateSchema, updateSeasonalRateSchema } from './seasonalRates.schemas';

export const seasonalRatesRouter = Router();

// Guests never see these. They only see the FINAL price from the quote endpoint (Step P2).
seasonalRatesRouter.use(requireAuth);

const canView = requireRole('ADMIN', 'RECEPTIONIST');
seasonalRatesRouter.get('/', canView, list);
seasonalRatesRouter.get('/:id', canView, getOne);

const admin = requireRole('ADMIN');
seasonalRatesRouter.post('/', admin, validateBody(createSeasonalRateSchema), create);
seasonalRatesRouter.patch('/:id', admin, validateBody(updateSeasonalRateSchema), update);
seasonalRatesRouter.delete('/:id', admin, remove);