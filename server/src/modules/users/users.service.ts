import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { hashPassword } from '../../utils/password';
import { toPublicUser } from '../auth/auth.service';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './users.schemas';

async function findOrThrow(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw AppError.notFound('User not found');
  return user;
}

export async function listUsers(query: ListUsersQuery) {
  const { role, isActive, q, page, limit } = query;

  const where = {
    role,
    isActive,
    ...(q
      ? {
          OR: [
            { email: { contains: q, mode: 'insensitive' as const } },
            { firstName: { contains: q, mode: 'insensitive' as const } },
            { lastName: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    users: items.map(toPublicUser),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getUser(id: string) {
  return toPublicUser(await findOrThrow(id));
}

export async function createUser(input: CreateUserInput) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw AppError.conflict('An account with this email already exists');

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash: await hashPassword(input.password),
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      role: input.role,
    },
  });
  return toPublicUser(user);
}

// actorId = the admin making the change (taken from their token, never from the request body).
export async function updateUser(actorId: string, id: string, input: UpdateUserInput) {
  const target = await findOrThrow(id);

  const roleChanges = input.role !== undefined && input.role !== target.role;
  const deactivating = input.isActive === false && target.isActive;

  // Rule 1: you can't demote or deactivate yourself (an easy way to lock yourself out).
  if (id === actorId && (roleChanges || input.isActive === false)) {
    throw AppError.forbidden('You cannot change your own role or deactivate your own account');
  }

  // Rule 2: the hotel must always keep at least one active admin.
  const losingAdmin =
    target.role === 'ADMIN' && target.isActive && ((roleChanges && input.role !== 'ADMIN') || deactivating);
  if (losingAdmin) {
    const otherAdmins = await prisma.user.count({
      where: { role: 'ADMIN', isActive: true, NOT: { id } },
    });
    if (otherAdmins === 0) throw AppError.conflict('Cannot remove the last active admin');
  }

  // Rule 3: after a role change or deactivation the old sessions must end,
  // otherwise the person keeps working with their old permissions until they log out.
  const endSessions = roleChanges || deactivating;

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({ where: { id }, data: input });
    if (endSessions) {
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return user;
  });

  return toPublicUser(updated);
}
