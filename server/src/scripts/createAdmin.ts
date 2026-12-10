import 'dotenv/config';
import { prisma } from '../lib/prisma';
import { hashPassword } from '../utils/password';
import { registerSchema } from '../modules/auth/auth.schemas';

// Creates an ADMIN user (or promotes an existing user to ADMIN).
// Reads ADMIN_EMAIL and ADMIN_PASSWORD from .env, and applies the SAME
// email/password rules as public registration.
//
//   npm run create-admin
//
// Remove ADMIN_PASSWORD from .env after running it.

async function main() {
  const parsed = registerSchema
    .pick({ email: true, password: true })
    .safeParse({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });

  if (!parsed.success) {
    console.error('❌ Set a valid ADMIN_EMAIL and ADMIN_PASSWORD in .env first:');
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }

  const { email, password } = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    // Never overwrite an existing user's password here, only promote them.
    await prisma.user.update({ where: { id: existing.id }, data: { role: 'ADMIN', isActive: true } });
    console.log(`✅ Existing user ${email} is now an ADMIN (password unchanged)`);
    return;
  }

  await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      firstName: 'Admin',
      lastName: 'User',
      role: 'ADMIN',
    },
  });
  console.log(`✅ Admin ${email} created`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
