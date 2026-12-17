import { Router } from 'express';
import { quoteLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { quote } from './pricing.controller';
import { quoteSchema } from './pricing.schemas';

export const pricingRouter = Router();

// PUBLIC: guests check prices before they have an account. Because anybody can call it
// (and could try promo codes one after another), it is rate limited.
pricingRouter.post('/quote', quoteLimiter, validateBody(quoteSchema), quote);
