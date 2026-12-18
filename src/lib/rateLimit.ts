/**
 * In-memory sliding-window rate limiter.
 * Tracks timestamps per key (e.g., IP address + bucket) and prunes expired entries.
 */

interface BucketEntry {
  timestamps: number[];
}

const globalStore = globalThis as unknown as {
  __tkRateLimitStore?: Map<string, BucketEntry>;
};

const store: Map<string, BucketEntry> =
  globalStore.__tkRateLimitStore ?? new Map<string, BucketEntry>();

if (!globalStore.__tkRateLimitStore) {
  globalStore.__tkRateLimitStore = store;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkSlidingWindowRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  consumeOnCheck = true
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entry = store.get(key) ?? { timestamps: [] };

  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  if (entry.timestamps.length >= maxAttempts) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(key, entry);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  if (consumeOnCheck) {
    entry.timestamps.push(now);
  }
  store.set(key, entry);

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - entry.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function recordFailedAttempt(key: string, windowMs: number): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entry = store.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);
  entry.timestamps.push(now);
  store.set(key, entry);
}

export function clearRateLimit(key: string): void {
  store.delete(key);
}

export function getClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
