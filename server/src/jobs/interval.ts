// A tiny, safe "run this every N milliseconds" helper for background jobs.
//  - never runs the same job twice at once (a slow run just makes the next tick skip)
//  - an error in one run is reported and the job keeps going
//  - the timer does not keep the process alive, and stop() ends it for good

export interface IntervalJobOptions {
  intervalMs: number;
  run: () => Promise<void>;
  onError?: (err: unknown) => void;
  runImmediately?: boolean; // default: true (so a restart after downtime catches up at once)
}

export function startIntervalJob(options: IntervalJobOptions): { stop: () => void } {
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await options.run();
    } catch (err) {
      (options.onError ?? ((e) => console.error('Background job failed:', e)))(err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, options.intervalMs);
  timer.unref?.();
  if (options.runImmediately ?? true) void tick();

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
