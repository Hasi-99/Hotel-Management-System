import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { availabilityRouter } from './modules/availability/availability.routes';
import { bookingsRouter } from './modules/bookings/bookings.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { pricingRouter } from './modules/pricing/pricing.routes';
import { roomTypesRouter } from './modules/room-types/roomTypes.routes';
import { roomsRouter } from './modules/rooms/rooms.routes';
import { seasonalRatesRouter } from './modules/seasonal-rates/seasonalRates.routes';
import { promoCodesRouter } from './modules/promo-codes/promoCodes.routes';
import { usersRouter } from './modules/users/users.routes';

export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL, credentials: true })); // credentials: needed later for the refresh-token cookie
app.use(express.json({ limit: '10kb' })); // reject huge bodies
app.use(cookieParser()); // fills req.cookies (needed for the refresh token)
if (env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Health check: is the server alive AND can it reach the database?
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      database: 'connected',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/room-types', roomTypesRouter);
app.use('/api/rooms', roomsRouter);
app.use('/api/seasonal-rates', seasonalRatesRouter);
app.use('/api/promo-codes', promoCodesRouter);
app.use('/api/pricing', pricingRouter);
app.use('/api/availability', availabilityRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/users', usersRouter);

// These must be LAST: Express runs middleware in the order you register it.
app.use(notFoundHandler);
app.use(errorHandler);