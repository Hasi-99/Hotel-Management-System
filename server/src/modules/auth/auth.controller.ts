import type { Request, Response } from 'express';
import { AppError } from '../../utils/AppError';
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from './auth.cookies';
import { loginUser, logoutSession, refreshSession, registerUser, type SessionMeta } from './auth.service';
import { getCurrentUser } from './auth.service';
// Express 5 forwards errors from async handlers to errorHandler automatically,
// so we don't need try/catch or an asyncHandler wrapper here.

function getMeta(req: Request): SessionMeta {
  return {
    userAgent: req.get('user-agent')?.slice(0, 255),
    ipAddress: req.ip,
  };
}

export async function register(req: Request, res: Response) {
  const user = await registerUser(req.body);
  res.status(201).json({ success: true, data: { user } });
}

export async function login(req: Request, res: Response) {
  const { user, accessToken, refreshToken } = await loginUser(req.body, getMeta(req));
  setRefreshCookie(res, refreshToken);
  res.json({ success: true, data: { user, accessToken } });
}

export async function refresh(req: Request, res: Response) {
  const token: unknown = req.cookies?.[REFRESH_COOKIE];
  if (typeof token !== 'string' || !token) {
    throw AppError.unauthorized('No refresh token');
  }

  try {
    const { user, accessToken, refreshToken } = await refreshSession(token, getMeta(req));
    setRefreshCookie(res, refreshToken);
    res.json({ success: true, data: { user, accessToken } });
  } catch (err) {
    // A rejected refresh token is useless. Remove the cookie so the browser stops sending it.
    if (err instanceof AppError && err.statusCode === 401) clearRefreshCookie(res);
    throw err;
  }
}

export async function logout(req: Request, res: Response) {
  await logoutSession(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.json({ success: true, data: null });
}

export async function me(req: Request, res: Response) {
  const user = await getCurrentUser(req.user!.id);
  res.json({ success: true, data: { user } });
}