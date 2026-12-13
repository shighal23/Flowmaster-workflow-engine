const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fn ko max `maxAttempts` baar chalata hai, beech me exponential backoff ke saath.
 * Options:
 *   maxAttempts  - total koshish (default 3)
 *   baseDelayMs  - pehla wait; phir 2x, 4x... (default env RETRY_BASE_MS ya 500)
 *   onAttempt    - async (attempt, maxAttempts) har koshish se pehle
 *   onFailure    - async (error, attempt, maxAttempts) har fail ke baad
 */
async function withRetry(fn, opts = {}) {
  const maxAttempts = Math.max(1, Number(opts.maxAttempts) || 3);
  const base = opts.baseDelayMs !== undefined ? opts.baseDelayMs : Number(process.env.RETRY_BASE_MS ?? 500);
  let lastErr;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (opts.onAttempt) await opts.onAttempt(attempt, maxAttempts);
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (opts.onFailure) await opts.onFailure(lastErr, attempt, maxAttempts);
      if (attempt < maxAttempts) await sleep(Math.min(base * 2 ** (attempt - 1), 10000));
    }
  }

  lastErr.attempts = maxAttempts;
  throw lastErr;
}

module.exports = { withRetry, sleep };