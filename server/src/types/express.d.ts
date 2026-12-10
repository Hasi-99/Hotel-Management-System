import type { Role } from '@prisma/client';

// Teaches TypeScript that, after requireAuth runs, req.user exists.
declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: Role };
    }
  }
}

export {};
