import { env } from '../config/env';
import { expireStaleHolds } from '../modules/bookings/bookings.holds';
import { startIntervalJob } from './interval';

// Starts the background job that releases rooms held by unpaid bookings. Returns a handle to stop it.
export function startHoldExpiryJob(): { stop: () => void } {
  if (env.BOOKING_HOLD_MINUTES <= 0) {
    console.log('⏰ Hold expiry is OFF (BOOKING_HOLD_MINUTES=0)');
    return { stop: () => {} };
  }

  console.log(`⏰ Hold expiry: unpaid pending bookings are cancelled after ${env.BOOKING_HOLD_MINUTES} minutes (checked every minute)`);
  return startIntervalJob({
    intervalMs: 60_000,
    run: async () => {
      const result = await expireStaleHolds({ olderThanMinutes: env.BOOKING_HOLD_MINUTES });
      if (result.expired.length > 0 || result.failed > 0) {
        console.log(
          `⏰ Hold expiry: cancelled ${result.expired.length} unpaid booking(s)` +
            (result.expired.length ? ` (${result.expired.map((b) => b.reference).join(', ')})` : '') +
            (result.failed ? `, ${result.failed} failed` : ''),
        );
      }
    },
    onError: (err) => console.error('⏰ Hold expiry run failed:', err),
  });
}
