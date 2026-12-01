/**
 * Compares two runs of the same dataset: which cases got worse, which got better, and whether
 * the overall change is bigger than chance.
 *
 * A case's outcome in a run is the share of its repeats that passed; with `repeat: 1` that is
 * simply pass or fail. The case passes when at least half its repeats pass. Comparisons use
 * these case-level outcomes, so a flaky case that passes two times out of three counts once.
 *
 * The confidence interval is a paired bootstrap over cases (see stats.ts). If the interval for
 * "pass rate after minus before" includes zero, the summary says "no clear change", even when
 * the raw difference looks large: with a few dozen cases, a swing of a few points is noise.
 */
import { mean, pairedBootstrapDiff } from "./stats.ts";
import type { RunRecord } from "./types.ts";

/** One case's outcome in one run. */
export interface CaseOutcome {
  caseId: string;
  tags: string[];
  passFraction: number;
  passed: boolean;
  scores: Record<string, number>;
}

/** A case whose outcome changed between the two runs. */
export interface CaseChange {
  caseId: string;
  tags: string[];
  before: boolean;
  after: boolean;
}

export interface MetricDelta {
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface Comparison {
  before: { id: string; label: string };
  after: { id: string; label: string };
  pairedCases: number;
  passRateBefore: number | null;
  passRateAfter: number | null;
  delta: number | null;
  /** 95% range for `delta` from a paired bootstrap over cases. */
  interval: { low: number; high: number } | null;
  verdict: "improved" | "regressed" | "no clear change" | "nothing to compare";
  regressions: CaseChange[];
  fixes: CaseChange[];
  unchanged: number;
  onlyBefore: string[];
  onlyAfter: string[];
  metrics: Record<string, MetricDelta>;
}

/** Case-level outcomes of a run, keyed by case id. Cases with no scored repeat are left out. */
export function caseOutcomes(run: RunRecord): Map<string, CaseOutcome> {
  const byCase = new Map<string, { tags: string[]; passes: boolean[]; scores: Map<string, number[]> }>();
  for (const r of run.results) {
    if (r.status !== "scored") continue;
    const entry = byCase.get(r.caseId) ?? { tags: r.tags, passes: [] as boolean[], scores: new Map<string, number[]>() };
    entry.passes.push(r.passed === true);
    for (const s of r.scores) {
      const list = entry.scores.get(s.metric) ?? [];
      list.push(s.score);
      entry.scores.set(s.metric, list);
    }
    byCase.set(r.caseId, entry);
  }
  const out = new Map<string, CaseOutcome>();
  for (const [caseId, entry] of byCase) {
    const passFraction = entry.passes.filter(Boolean).length / entry.passes.length;
    const scores: Record<string, number> = {};
    for (const [metric, values] of entry.scores) scores[metric] = mean(values);
    out.set(caseId, { caseId, tags: entry.tags, passFraction, passed: passFraction >= 0.5, scores });
  }
  return out;
}

/** Compares two runs. `before` is the baseline, `after` the candidate. */
export function compareRuns(before: RunRecord, after: RunRecord): Comparison {
  const a = caseOutcomes(before);
  const b = caseOutcomes(after);
  const shared = [...a.keys()].filter((id) => b.has(id)).sort();
  const onlyBefore = [...a.keys()].filter((id) => !b.has(id)).sort();
  const onlyAfter = [...b.keys()].filter((id) => !a.has(id)).sort();

  const regressions: CaseChange[] = [];
  const fixes: CaseChange[] = [];
  let unchanged = 0;
  for (const id of shared) {
    const x = a.get(id)!;
    const y = b.get(id)!;
    if (x.passed === y.passed) {
      unchanged++;
      continue;
    }
    const change = { caseId: id, tags: y.tags, before: x.passed, after: y.passed };
    if (x.passed) regressions.push(change);
    else fixes.push(change);
  }

  const metrics: Record<string, MetricDelta> = {};
  const metricNames = new Set([...Object.keys(before.summary.metrics), ...Object.keys(after.summary.metrics)]);
  for (const name of [...metricNames].sort()) {
    const x = before.summary.metrics[name]?.mean ?? null;
    const y = after.summary.metrics[name]?.mean ?? null;
    metrics[name] = { before: x, after: y, delta: x === null || y === null ? null : y - x };
  }

  const shell = {
    before: { id: before.id, label: before.label },
    after: { id: after.id, label: after.label },
    pairedCases: shared.length,
    onlyBefore,
    onlyAfter,
    regressions,
    fixes,
    unchanged,
    metrics,
  };
  if (shared.length === 0) {
    return { ...shell, passRateBefore: null, passRateAfter: null, delta: null, interval: null, verdict: "nothing to compare" };
  }

  const passBefore = shared.map((id) => (a.get(id)!.passed ? 1 : 0));
  const passAfter = shared.map((id) => (b.get(id)!.passed ? 1 : 0));
  const interval = pairedBootstrapDiff(passBefore, passAfter, { iterations: 2000, seed: 42, confidence: 0.95 });
  const verdict = interval.low > 0 ? "improved" : interval.high < 0 ? "regressed" : "no clear change";
  return {
    ...shell,
    passRateBefore: mean(passBefore),
    passRateAfter: mean(passAfter),
    delta: interval.diff,
    interval: { low: interval.low, high: interval.high },
    verdict,
  };
}
