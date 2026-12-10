import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from './AppError';

export interface AccessTokenPayload {
  sub: string; // user id
  role: Role;
}

// ── Access token: short-lived JWT, sent in the Authorization header ──

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    // Pin the algorithm so a forged token can't pick a weaker one (e.g. "none").
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string' || !decoded.role) {
      throw AppError.unauthorized('Invalid token');
    }
    return { sub: decoded.sub, role: decoded.role as Role };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof jwt.TokenExpiredError) throw AppError.unauthorized('Token expired');
    throw AppError.unauthorized('Invalid token');
  }
}

// ── Refresh token: long-lived random string, sent in an httpOnly cookie ──
// We store only its SHA-256 hash in the DB (RefreshToken.tokenHash), so a
// database leak does not hand attackers working sessions.
// SHA-256 (not argon2) is fine here: the token is 256 bits of randomness,
// so it can't be guessed or brute-forced like a human password.

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = crypto.randomBytes(48).toString('base64url');
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
  };
}
