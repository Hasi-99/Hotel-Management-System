import type { CookieOptions, Response } from 'express';
import { env } from '../../config/env';

export const REFRESH_COOKIE = 'refreshToken';

const baseOptions: CookieOptions = {
  httpOnly: true, // JavaScript in the browser can't read it -> XSS can't steal it
  secure: env.NODE_ENV === 'production', // HTTPS only in production
  sameSite: 'strict', // not sent on cross-site requests -> CSRF protection
  path: '/api/auth', // browser only sends it to the auth endpoints, not every request
};

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    ...baseOptions,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, baseOptions);
}
