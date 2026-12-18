import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { bookingLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { create, getOne, list, mine } from './bookings.controller';
import { createBookingSchema } from './bookings.schemas';

export const bookingsRouter = Router();

bookingsRouter.use(requireAuth);

// Guests book for themselves; front desk (receptionist / admin) can also book for a guest.
// Housekeeping has no reason to see guest bookings.
const bookers = requireRole('GUEST', 'RECEPTIONIST', 'ADMIN');
const frontDesk = requireRole('RECEPTIONIST', 'ADMIN');

bookingsRouter.post('/', bookers, bookingLimiter, validateBody(createBookingSchema), create);

// "/mine" must come BEFORE "/:id", otherwise Express would treat the word "mine" as an id.
bookingsRouter.get('/mine', bookers, mine);
bookingsRouter.get('/', frontDesk, list);
bookingsRouter.get('/:id', bookers, getOne);
