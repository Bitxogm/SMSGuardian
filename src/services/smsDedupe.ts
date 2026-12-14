/**
 * In-process idempotency guard: one SMS is processed once even if it reaches JS twice.
 * The native receiver already drops duplicate deliveries; this covers any path that still repeats.
 * JS is single-threaded, so claiming before the first await makes check-and-set atomic.
 */

const WINDOW_MS = 10_000;
const MAX_ENTRIES = 200;
const claimed = new Map<string, number>();

export const smsKey = (phoneNumber: string, messageBody: string, timestamp: number): string =>
  `${phoneNumber}\u0000${messageBody}\u0000${timestamp}`;

/** Returns true the first time a key is seen within the window, false for repeats. */
export function claimSms(key: string, now: number = Date.now()): boolean {
  for (const [seenKey, at] of claimed) {
    if (now - at > WINDOW_MS) claimed.delete(seenKey);
  }
  if (claimed.size >= MAX_ENTRIES) claimed.clear();

  if (claimed.has(key)) return false;
  claimed.set(key, now);
  return true;
}

/** Test helper: forget every claimed key. */
export function resetSmsClaims(): void {
  claimed.clear();
}
