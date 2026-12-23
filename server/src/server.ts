import { app } from './app';
import { env } from './config/env';
import { startHoldExpiryJob } from './jobs/holdExpiry';
import { prisma } from './lib/prisma';

const server = app.listen(env.PORT, () => {
  console.log(`🚀 HMS API running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// Background job: release rooms held by unpaid bookings.
const holdExpiryJob = startHoldExpiryJob();

// Graceful shutdown: finish in-flight requests, close DB connections, then exit.
function shutdown(signal: string) {
  console.log(`\n${signal} received. Shutting down...`);
  holdExpiryJob.stop();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Safety net if something hangs.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
  shutdown('unhandledRejection');
});