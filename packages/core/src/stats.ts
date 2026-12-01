/**
 * Small statistics helpers: means, percentiles and a paired bootstrap.
 *
 * The bootstrap answers one question: if we ran the same cases again, how much could the
 * pass-rate difference move by chance? It resamples the cases with replacement many times and
 * reads off the middle 95% of the resulting differences. If that range includes zero, the
 * difference is not strong enough to call a real change, however large the point estimate.
 * The random generator is seeded, so the same two runs always give the same interval.
 */

/** Arithmetic mean; 0 for an empty list. */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Nearest-rank percentile (p between 0 and 1); 0 for an empty list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length)));
  return sorted[rank - 1]!;
}

/** mulberry32: a tiny seeded generator. Same seed, same sequence, on every machine. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Interval {
  /** Point estimate: mean(b) - mean(a). */
  diff: number;
  low: number;
  high: number;
}

/**
 * Paired bootstrap of mean(b) - mean(a). `a[i]` and `b[i]` must describe the same case.
 * Cases are resampled together, so a case that is hard in both runs does not look like change.
 */
export function pairedBootstrapDiff(
  a: readonly number[],
  b: readonly number[],
  options: { iterations?: number; seed?: number; confidence?: number } = {},
): Interval {
  if (a.length !== b.length) throw new Error("paired bootstrap needs equal-length lists");
  const iterations = options.iterations ?? 2000;
  const confidence = options.confidence ?? 0.95;
  const random = seededRandom(options.seed ?? 42);
  const n = a.length;
  const diffs: number[] = [];
  for (let k = 0; k < iterations; k++) {
    let sumA = 0;
    let sumB = 0;
    for (let i = 0; i < n; i++) {
      const j = Math.floor(random() * n);
      sumA += a[j]!;
      sumB += b[j]!;
    }
    diffs.push((sumB - sumA) / n);
  }
  const tail = (1 - confidence) / 2;
  return {
    diff: mean(b) - mean(a),
    low: percentile(diffs, tail),
    high: percentile(diffs, 1 - tail),
  };
}
