import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { requireAuth, requireRole } from './middleware/auth';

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

app.use('/api/auth', authRouter);


// These must be LAST ...
app.use(notFoundHandler);
app.use(errorHandler);
app.use(notFoundHandler);
app.use(errorHandler);