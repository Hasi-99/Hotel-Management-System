import type { Prisma, User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { hashPassword, verifyPassword } from '../../utils/password';
import { generateRefreshToken, hashToken, signAccessToken } from '../../utils/tokens';
import type { LoginInput, RegisterInput } from './auth.schemas';

// The shape we are allowed to send to clients. passwordHash must never leave the server.
export type PublicUser = Omit<User, 'passwordHash'>;

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _omit, ...rest } = user;
  return rest;
}

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string; // goes into the httpOnly cookie, never into the JSON body
}

// ───────────── Register ─────────────

export async function registerUser(input: RegisterInput): Promise<PublicUser> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw AppError.conflict('An account with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);

  // If two identical requests race past the check above, the database's
  // unique constraint still stops the second one (errorHandler maps P2002 -> 409).
  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      role: 'GUEST',
    },
  });

  return toPublicUser(user);
}

// ───────────── Sessions (shared helper) ─────────────

// Creates a new refresh-token row and a fresh access token for a user.
// `db` can be the normal prisma client OR a transaction client.
async function createSession(
  user: User,
  meta: SessionMeta,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<AuthResult> {
  const refresh = generateRefreshToken();

  await db.refreshToken.create({
    data: {
      tokenHash: refresh.tokenHash,
      userId: user.id,
      expiresAt: refresh.expiresAt,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    },
  });

  return {
    user: toPublicUser(user),
    accessToken: signAccessToken({ sub: user.id, role: user.role }),
    refreshToken: refresh.token,
  };
}

// ───────────── Login ─────────────

// Used when the email doesn't exist, so we still spend the same time hashing.
// Without this, "unknown email" would respond faster than "wrong password",
// and attackers could use that timing difference to find out which emails are registered.
const dummyHash = hashPassword('timing-attack-protection');

export async function loginUser(input: LoginInput, meta: SessionMeta): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });

  const passwordOk = await verifyPassword(user?.passwordHash ?? (await dummyHash), input.password);

  // Same message for "no such email" and "wrong password" on purpose.
  if (!user || !passwordOk) {
    throw AppError.unauthorized('Invalid email or password');
  }
  if (!user.isActive) {
    throw AppError.forbidden('This account has been deactivated');
  }

  return createSession(user, meta);
}

// ───────────── Refresh (token rotation) ─────────────

// Every refresh token works ONCE. Using it returns a brand-new one and revokes the old one.
// If an already-used token shows up again, somebody copied it (theft), so we
// revoke ALL sessions of that user and force a fresh login.
export async function refreshSession(rawToken: string, meta: SessionMeta): Promise<AuthResult> {
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { user: true },
  });

  if (!stored) throw AppError.unauthorized('Invalid refresh token');

  if (stored.revokedAt) {
    await revokeAllForUser(stored.userId);
    throw AppError.unauthorized('Refresh token reuse detected. Please log in again');
  }

  if (stored.expiresAt <= new Date()) throw AppError.unauthorized('Refresh token expired');
  if (!stored.user.isActive) throw AppError.unauthorized('Account is deactivated');

  const result = await prisma.$transaction(async (tx) => {
    // "Revoke only if still unrevoked" is atomic. If two requests use the same
    // token at the same moment, only one of them gets count === 1.
    const { count } = await tx.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count !== 1) return null;
    return createSession(stored.user, meta, tx);
  });

  if (!result) {
    await revokeAllForUser(stored.userId);
    throw AppError.unauthorized('Refresh token reuse detected. Please log in again');
  }

  return result;
}

// ───────────── Current user ─────────────

// Reads from the database (not the token) so the data is always fresh.
export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw AppError.unauthorized('Account not found or deactivated');
  return toPublicUser(user);
}

// ───────────── Logout ─────────────

// Idempotent: logging out twice, or with an unknown token, is not an error.
export async function logoutSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

function revokeAllForUser(userId: string) {
  return prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
