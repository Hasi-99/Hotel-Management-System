import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { loginLimiter, refreshLimiter, registerLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { login, logout, me, refresh, register } from './auth.controller';
import { loginSchema, registerSchema } from './auth.schemas';

export const authRouter = Router();

authRouter.post('/register', registerLimiter, validateBody(registerSchema), register);
authRouter.post('/login', loginLimiter, validateBody(loginSchema), login);
authRouter.post('/refresh', refreshLimiter, refresh);
authRouter.post('/logout', logout);
authRouter.get('/me', requireAuth, me);
