import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIntervalJob } from './interval';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('startIntervalJob', () => {
  it('runs once at the start, then every interval', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const job = startIntervalJob({ intervalMs: 1000, run });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(4);
    job.stop();
  });

  it('can skip the run at the start', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const job = startIntervalJob({ intervalMs: 1000, run, runImmediately: false });
    await vi.advanceTimersByTimeAsync(999);
    expect(run).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    job.stop();
  });

  it('never runs two at once: a slow run makes the next ticks skip', async () => {
    let finish!: () => void;
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const job = startIntervalJob({ intervalMs: 1000, run });
    await vi.advanceTimersByTimeAsync(5000);        // still running the first one
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1000);        // free again: the next tick runs
    expect(run).toHaveBeenCalledTimes(2);
    job.stop();
  });

  it('an error is reported and the job keeps running', async () => {
    const onError = vi.fn();
    const run = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(undefined);
    const job = startIntervalJob({ intervalMs: 1000, run, onError });
    await vi.advanceTimersByTimeAsync(2000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0][0] as Error).message).toBe('db down');
    expect(run).toHaveBeenCalledTimes(3);
    job.stop();
  });

  it('stop() ends it for good', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const job = startIntervalJob({ intervalMs: 1000, run });
    await vi.advanceTimersByTimeAsync(1000);
    job.stop();
    const callsAtStop = run.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(callsAtStop);
  });
});
