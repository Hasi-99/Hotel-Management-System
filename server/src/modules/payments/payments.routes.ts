import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { refund } from './payments.controller';
import { refundSchema } from './payments.schemas';

// Recording and listing the payments OF A BOOKING lives in bookings.routes.ts
// (/api/bookings/:id/payments). This router is for actions on ONE payment.
export const paymentsRouter = Router();

paymentsRouter.use(requireAuth);

// Money going out: admins only.
paymentsRouter.post('/:id/refund', requireRole('ADMIN'), validateBody(refundSchema), refund);
