import { Router } from 'express';
import { availabilityLimiter } from '../../middleware/rateLimit';
import { search } from './availability.controller';

export const availabilityRouter = Router();

// PUBLIC: guests search before they have an account.
//   GET /api/availability?checkIn=2027-03-04&checkOut=2027-03-07&guests=2
availabilityRouter.get('/', availabilityLimiter, search);
