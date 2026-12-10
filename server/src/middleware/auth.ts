import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { AppError } from '../utils/AppError';
import { verifyAccessToken } from '../utils/tokens';

// Requires a valid access token:  Authorization: Bearer <token>
// On success it sets req.user = { id, role } for the handlers after it.
//
// Trade-off: this only checks the token's signature and expiry, it does NOT hit the database.
// That keeps every request fast, but it means a deactivated user keeps access until their
// access token expires (max 15 min). Refresh is blocked immediately, so this window is short.
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get('authorization');
  const [scheme, token] = header?.split(' ') ?? [];

  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return next(AppError.unauthorized('Missing or malformed Authorization header'));
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch (err) {
    next(err); // verifyAccessToken already throws a proper 401 AppError
  }
}

// Allows only the listed roles. Always use it AFTER requireAuth:
//   router.get('/rooms', requireAuth, requireRole('ADMIN', 'RECEPTIONIST'), handler)
export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!allowed.includes(req.user.role)) return next(AppError.forbidden());
    next();
  };
}
