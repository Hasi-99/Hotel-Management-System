import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { bookingLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { listForBooking, record } from '../payments/payments.controller';
import { recordPaymentSchema } from '../payments/payments.schemas';
import { actionBodySchema, createBookingSchema, reassignRoomSchema } from './bookings.schemas';
import {
  cancel,
  checkIn,
  checkOut,
  confirm,
  create,
  expireHolds,
  getOne,
  history,
  list,
  mine,
  noShow,
  reassign,
} from './bookings.controller';

export const bookingsRouter = Router();

bookingsRouter.use(requireAuth);

// Guests book for themselves; front desk (receptionist / admin) can also book for a guest.
// Housekeeping has no reason to see guest bookings.
const bookers = requireRole('GUEST', 'RECEPTIONIST', 'ADMIN');
const frontDesk = requireRole('RECEPTIONIST', 'ADMIN');

bookingsRouter.post('/', bookers, bookingLimiter, validateBody(createBookingSchema), create);

// Admin: run the hold expiry now (the background job does the same every minute).
bookingsRouter.post('/expire-holds', requireRole('ADMIN'), expireHolds);

// "/mine" must come BEFORE "/:id", otherwise Express would treat the word "mine" as an id.
bookingsRouter.get('/mine', bookers, mine);
bookingsRouter.get('/', frontDesk, list);
bookingsRouter.get('/:id', bookers, getOne);

// Lifecycle. WHO may do each step and WHEN is decided by the rules in bookings.lifecycle.ts;
// the roles here only keep people out of endpoints that are never theirs.
bookingsRouter.post('/:id/confirm', frontDesk, validateBody(actionBodySchema), confirm);
bookingsRouter.post('/:id/cancel', bookers, validateBody(actionBodySchema), cancel); // guests: their own bookings only
bookingsRouter.post('/:id/check-in', frontDesk, validateBody(actionBodySchema), checkIn);
bookingsRouter.post('/:id/check-out', frontDesk, validateBody(actionBodySchema), checkOut);
bookingsRouter.post('/:id/no-show', frontDesk, validateBody(actionBodySchema), noShow);
bookingsRouter.post('/:id/reassign-room', frontDesk, validateBody(reassignRoomSchema), reassign);
bookingsRouter.get('/:id/history', frontDesk, history);

// Payments of a booking: staff record money received; the guest can read their own receipts.
bookingsRouter.get('/:id/payments', bookers, listForBooking);
bookingsRouter.post('/:id/payments', frontDesk, validateBody(recordPaymentSchema), record);
