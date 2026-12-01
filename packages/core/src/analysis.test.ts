/**
 * Tests for the analysis layer: statistics, aggregation, comparison, the gate and the run store.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { summarise } from "./aggregate.ts";
import { compareRuns } from "./compare.ts";
import { evaluateGate } from "./gate.ts";
import { mean, pairedBootstrapDiff, percentile, seededRandom } from "./stats.ts";
import { listRuns, loadRun, makeRunId, readRunFile, RunStoreError, saveRun } from "./store.ts";
import type { CaseResult, RunRecord, Score } from "./types.ts";

const HASH = "b".repeat(64);

/** A scored result with one deterministic metric whose score matches `passed`. */
function result(caseId: string, passed: boolean, over: Partial<CaseResult> = {}): CaseResult {
  const scores: Score[] = [
    { metric: "refusal", score: passed ? 1 : 0, threshold: 1, reason: "r" },
    { metric: "fact-recall", score: passed ? 1 : 0.5, threshold: 1, reason: "f" },
  ];
  return {
    caseId,
    repeat: 1,
    tags: ["direct"],
    status: "scored",
    passed,
    scores,
    latencyMs: 100,
    costUsd: 0.001,
    ...over,
  };
}

/** A complete run record built from a map of case id to pass/fail. */
function runOf(label: string, outcomes: Record<string, boolean>, createdAt = "2026-12-01T10:00:00.000Z"): RunRecord {
  const results = Object.entries(outcomes).map(([id, ok]) => result(id, ok));
  return {
    schemaVersion: 1,
    id: makeRunId(new Date(createdAt), label, HASH),
    createdAt,
    label,
    status: "complete",
    target: { name: "mock" },
    dataset: { name: "demo", hash: HASH, caseCount: results.length },
    config: { repeat: 1, concurrency: 1, timeoutMs: 1000, retries: 0, budgetUsd: null, judge: "none" },
    summary: summarise(results),
    results,
  };
}

describe("stats", () => {
  it("computes mean and nearest-rank percentiles", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(mean([])).toBe(0);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([5], 0.5)).toBe(5);
  });

  it("gives the same sequence for the same seed", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const seqA = [a(), a(), a()];
    expect(seqA).toEqual([b(), b(), b()]);
    expect(seqA.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seededRandom(8)()).not.toBe(seededRandom(7)());
  });

  it("gives a wide interval for a small noisy difference and a narrow one away from zero", () => {
    const a = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0];
    const same = pairedBootstrapDiff(a, a);
    expect(same.diff).toBe(0);
    expect(same.low).toBeLessThanOrEqual(0);
    expect(same.high).toBeGreaterThanOrEqual(0);

    const allFixed = pairedBootstrapDiff(new Array(40).fill(0), new Array(40).fill(1));
    expect(allFixed.diff).toBe(1);
    expect(allFixed.low).toBe(1);
  });

  it("is deterministic for a fixed seed and rejects unequal lists", () => {
    const a = [0, 1, 1, 0, 1];
    const b = [1, 1, 0, 1, 1];
    expect(pairedBootstrapDiff(a, b)).toEqual(pairedBootstrapDiff(a, b));
    expect(() => pairedBootstrapDiff([1], [1, 0])).toThrow(/equal-length/);
  });
});

describe("summarise", () => {
  it("counts errors and skipped cases outside the pass-rate denominator", () => {
    const s = summarise([
      result("a", true),
      result("b", false),
      { ...result("c", false), status: "error", passed: null, scores: [], error: "timeout" },
      { ...result("d", false), status: "skipped", passed: null, scores: [] },
    ]);
    expect(s.scored).toBe(2);
    expect(s.errors).toBe(1);
    expect(s.skipped).toBe(1);
    expect(s.passRate).toBe(0.5);
  });

  it("reports the pass rate at each bar, means per metric and per tag", () => {
    const s = summarise([
      result("a", true, { tags: ["refusal"] }),
      result("b", false, { tags: ["refusal", "adversarial"] }),
    ]);
    expect(s.passRateAt["1"]).toBe(0.5);
    expect(s.passRateAt["0.5"]).toBe(0.5);
    expect(s.metrics["refusal"]).toEqual({ mean: 0.5, n: 2 });
    expect(s.byTag["refusal"]).toEqual({ scored: 2, passRate: 0.5 });
    expect(s.byTag["adversarial"]).toEqual({ scored: 1, passRate: 0 });
  });

  it("gives null rates when nothing was scored", () => {
    const s = summarise([{ ...result("a", false), status: "error", passed: null, scores: [] }]);
    expect(s.passRate).toBeNull();
    expect(s.latencyMs).toEqual({ mean: 0, p95: 0 });
  });
});

describe("compareRuns", () => {
  it("lists regressions and fixes per case", () => {
    const before = runOf("v1", { a: true, b: false, c: true, d: false });
    const after = runOf("v2", { a: false, b: true, c: true, d: false });
    const cmp = compareRuns(before, after);
    expect(cmp.regressions.map((c) => c.caseId)).toEqual(["a"]);
    expect(cmp.fixes.map((c) => c.caseId)).toEqual(["b"]);
    expect(cmp.unchanged).toBe(2);
    expect(cmp.pairedCases).toBe(4);
  });

  it("reports an improvement as improved when the interval clears zero", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `c${i}`);
    const before = runOf("v1", Object.fromEntries(ids.map((id) => [id, false])));
    const after = runOf("v2", Object.fromEntries(ids.map((id) => [id, true])));
    const cmp = compareRuns(before, after);
    expect(cmp.verdict).toBe("improved");
    expect(cmp.delta).toBe(1);
    expect(cmp.interval!.low).toBeGreaterThan(0);
  });

  it("does not over-read a small difference on few cases", () => {
    const before = runOf("v1", { a: true, b: true, c: false, d: false });
    const after = runOf("v2", { a: true, b: false, c: true, d: false });
    expect(compareRuns(before, after).verdict).toBe("no clear change");
  });

  it("says nothing to compare when the runs share no case", () => {
    const cmp = compareRuns(runOf("v1", { a: true }), runOf("v2", { z: true }));
    expect(cmp.verdict).toBe("nothing to compare");
    expect(cmp.onlyBefore).toEqual(["a"]);
    expect(cmp.onlyAfter).toEqual(["z"]);
  });

  it("uses the majority of repeats as the case outcome", () => {
    const flaky: RunRecord = runOf("v1", { a: true });
    flaky.results = [result("a", true, { repeat: 1 }), result("a", false, { repeat: 2 }), result("a", false, { repeat: 3 })];
    const cmp = compareRuns(flaky, runOf("v2", { a: false }));
    expect(cmp.regressions.map((c) => c.caseId)).toEqual([]);
    expect(cmp.fixes.map((c) => c.caseId)).toEqual([]);
  });
});

describe("evaluateGate", () => {
  const options = { minPassRate: 0.85, maxRegressions: 0 };

  it("passes a run above the minimum with no regressions", () => {
    const base = runOf("v1", { a: true, b: false });
    const now = runOf("v2", { a: true, b: true });
    const g = evaluateGate(now, base, options);
    expect(g.ok).toBe(true);
    expect(g.lines.join("\n")).toContain("pass rate 100.0% meets");
  });

  it("fails below the minimum pass rate", () => {
    const g = evaluateGate(runOf("v2", { a: true, b: false }), undefined, { minPassRate: 0.85, maxRegressions: null });
    expect(g.ok).toBe(false);
    expect(g.lines.join("\n")).toContain("below the minimum");
  });

  it("fails when a case that passed before now fails", () => {
    const base = runOf("v1", { a: true, b: true, c: true, d: true, e: true, f: true, g: true });
    const now = runOf("v2", { a: false, b: true, c: true, d: true, e: true, f: true, g: true });
    const g = evaluateGate(now, base, { minPassRate: 0.5, maxRegressions: 0 });
    expect(g.ok).toBe(false);
    expect(g.lines.join("\n")).toContain("1 regression(s)");
  });

  it("fails an aborted run and explains why", () => {
    const run = { ...runOf("v2", { a: true }), status: "aborted" as const, stopReason: "target unreachable" };
    const g = evaluateGate(run, undefined, { minPassRate: 0, maxRegressions: null });
    expect(g.ok).toBe(false);
    expect(g.lines.join("\n")).toContain("target unreachable");
  });

  it("does not fail on regressions it cannot count, and says so", () => {
    const g = evaluateGate(runOf("v2", { a: true }), undefined, options);
    expect(g.ok).toBe(true);
    expect(g.lines.join("\n")).toContain("regressions not checked");
  });
});

describe("run store", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rag-runs-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips a run through a file", async () => {
    const run = runOf("v2", { a: true, b: false });
    const path = await saveRun(dir, run);
    expect(path.endsWith(`${run.id}.json`)).toBe(true);
    expect(await loadRun(dir, run.id)).toEqual(run);
    expect(JSON.parse(await readFile(path, "utf8")).label).toBe("v2");
  });

  it("refuses to overwrite a run", async () => {
    const run = runOf("v2", { a: true });
    await saveRun(dir, run);
    await expect(saveRun(dir, run)).rejects.toThrow(/already exists/);
  });

  it("refuses to save an invalid run", async () => {
    const bad = { ...runOf("v2", { a: true }), label: "" };
    await expect(saveRun(dir, bad)).rejects.toBeInstanceOf(RunStoreError);
  });

  it("names the file when a stored run has been damaged", async () => {
    const path = join(dir, "broken.json");
    await writeFile(path, JSON.stringify({ schemaVersion: 1, id: "broken" }));
    await expect(readRunFile(path)).rejects.toThrow(/broken\.json is not a valid run/);
    await writeFile(join(dir, "trunc.json"), "{");
    await expect(listRuns(dir)).rejects.toThrow(/trunc\.json is not readable JSON/);
  });

  it("rejects ids that could point outside the folder", async () => {
    await expect(loadRun(dir, "../secret")).rejects.toThrow(/not a valid run id/);
  });

  it("lists runs oldest first, and an empty list for a folder that does not exist", async () => {
    await saveRun(dir, runOf("late", { a: true }, "2026-12-02T10:00:00.000Z"));
    await saveRun(dir, runOf("early", { a: true }, "2026-12-01T10:00:00.000Z"));
    expect((await listRuns(dir)).map((r) => r.label)).toEqual(["early", "late"]);
    expect(await listRuns(join(dir, "missing"))).toEqual([]);
  });

  it("makes sortable, file-safe run ids", () => {
    const id = makeRunId(new Date("2026-12-01T18:02:00.000Z"), "  v2 — Better retrieval!  ", HASH);
    expect(id).toBe("20261201-180200-v2-better-retrieval-bbbbbb");
    expect(makeRunId(new Date("2026-12-01T18:02:00Z"), "!!!", HASH)).toMatch(/-run-/);
  });
});
