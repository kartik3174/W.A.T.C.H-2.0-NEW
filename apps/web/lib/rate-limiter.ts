/**
 * In-memory sliding window rate limiter for W.A.T.C.H. API routes.
 * Protects against resource exhaustion, brute-force attacks, and DoS.
 */

interface RateLimitEntry {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitEntry>();

// Cleanup interval to avoid unbounded memory growth
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanup = Date.now();

function cleanupExpiredEntries(windowMs: number) {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;

  const cutoff = now - windowMs;
  rateLimitStore.forEach((entry, key) => {
    entry.timestamps = entry.timestamps.filter((ts: number) => ts > cutoff);
    if (entry.timestamps.length === 0) {
      rateLimitStore.delete(key);
    }
  });
}

export interface RateLimitConfig {
  maxRequests: number;
  windowSeconds: number;
  prefix?: string;
}

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
  totalLimit: number;
}

/**
 * Checks and records a request against a sliding time window.
 */
export function checkRateLimit(
  identifier: string,
  config: RateLimitConfig
): RateLimitStatus {
  const now = Date.now();
  const windowMs = config.windowSeconds * 1000;
  const key = `${config.prefix || "global"}:${identifier}`;

  cleanupExpiredEntries(windowMs);

  let entry = rateLimitStore.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    rateLimitStore.set(key, entry);
  }

  // Remove timestamps outside the sliding window
  const cutoff = now - windowMs;
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  const currentCount = entry.timestamps.length;
  if (currentCount >= config.maxRequests) {
    const oldestTimestamp = entry.timestamps[0] || now;
    const resetSeconds = Math.ceil((oldestTimestamp + windowMs - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      resetSeconds: Math.max(1, resetSeconds),
      totalLimit: config.maxRequests,
    };
  }

  // Record this request
  entry.timestamps.push(now);
  return {
    allowed: true,
    remaining: config.maxRequests - (currentCount + 1),
    resetSeconds: config.windowSeconds,
    totalLimit: config.maxRequests,
  };
}

/**
 * Helper to get client identifier from request (IP address or fallback).
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "127.0.0.1";
}

/**
 * Resets rate limit records (useful for testing).
 */
export function resetRateLimits(): void {
  rateLimitStore.clear();
}
