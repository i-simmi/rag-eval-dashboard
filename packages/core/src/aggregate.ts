/**
 * Turns per-case results into the numbers a dashboard shows: pass rate, pass rate at different
 * bars, per-metric means, breakdown by tag, cost and latency.
 *
 * Errors (the target failed) and skipped cases are counted and shown, but they are not in the
 * pass-rate denominator. A network blip is not a wrong answer.
 */
import { mean, percentile } from "./stats.ts";
import type { CaseResult, Summary } from "./types.ts";

/** Bars at which the pass rate is also reported, on each result's mean score. */
export const PASS_BARS = [0.5, 0.8, 1] as const;

/** Mean score of one result over the metrics it has (0 when it has none). */
function resultMean(r: CaseResult): number {
  return mean(r.scores.map((s) => s.score));
}

/** Computes the full summary of a list of results. Pure: the same input always gives the same output. */
export function summarise(results: readonly CaseResult[]): Summary {
  const scored = results.filter((r) => r.status === "scored");
  const passed = scored.filter((r) => r.passed === true).length;

  const passRateAt: Record<string, number | null> = {};
  for (const bar of PASS_BARS) {
    const count = scored.filter((r) => resultMean(r) >= bar).length;
    passRateAt[String(bar)] = scored.length ? count / scored.length : null;
  }

  const byMetric = new Map<string, number[]>();
  for (const r of scored) {
    for (const s of r.scores) {
      const list = byMetric.get(s.metric) ?? [];
      list.push(s.score);
      byMetric.set(s.metric, list);
    }
  }
  const metrics: Summary["metrics"] = {};
  for (const [metric, values] of [...byMetric.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    metrics[metric] = { mean: mean(values), n: values.length };
  }

  const byTag: Summary["byTag"] = {};
  const tags = [...new Set(scored.flatMap((r) => r.tags))].sort();
  for (const tag of tags) {
    const inTag = scored.filter((r) => r.tags.includes(tag));
    const ok = inTag.filter((r) => r.passed === true).length;
    byTag[tag] = { scored: inTag.length, passRate: inTag.length ? ok / inTag.length : null };
  }

  const latencies = scored.map((r) => r.latencyMs);
  return {
    results: results.length,
    scored: scored.length,
    errors: results.filter((r) => r.status === "error").length,
    skipped: results.filter((r) => r.status === "skipped").length,
    passed,
    passRate: scored.length ? passed / scored.length : null,
    passRateAt,
    metrics,
    byTag,
    costUsd: results.reduce((sum, r) => sum + r.costUsd, 0),
    latencyMs: { mean: mean(latencies), p95: percentile(latencies, 0.95) },
  };
}
