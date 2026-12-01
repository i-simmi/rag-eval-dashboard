/**
 * A fixed-hour window per key, kept in memory. Good enough for one process on one machine;
 * a second instance would need a shared store (see the README's limits).
 */
export class HourlyLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly perHour: number) {}

  /** Records a hit for `key` and returns false when the key is over its limit. */
  allow(key: string, now: number = Date.now()): boolean {
    const cutoff = now - 60 * 60 * 1000;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.perHour) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
