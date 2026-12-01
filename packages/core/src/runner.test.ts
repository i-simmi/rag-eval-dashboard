import { describe, expect, it } from "vitest";
import { parseDatasetText, type Dataset } from "./dataset.ts";
import { runEval, type RunOptions } from "./runner.ts";
import { TargetUnavailableError, type Target, type TargetAnswer, type TargetRequest } from "./target.ts";
import type { CaseJudge } from "./judge.ts";

const reply = (over: Partial<TargetAnswer> = {}): TargetAnswer => ({
  answer: "Refunds are allowed within 14 days.",
  citations: [{ id: "returns-policy#refund-window", title: "t", url: "/u", snippet: "14 days" }],
  refused: false,
  handoff: false,
  usage: { inputTokens: 10, outputTokens: 5, costUsd: 0 },
  provider: "offline",
  model: "mock",
  ...over,
});

/** A target whose behaviour is a function of the request number (1-based). */
function fakeTarget(
  behaviour: (req: TargetRequest, call: number) => Promise<TargetAnswer> | TargetAnswer,
): Target & { calls: TargetRequest[] } {
  const calls: TargetRequest[] = [];
  return {
    name: "fake",
    calls,
    async ask(req) {
      calls.push(req);
      return behaviour(req, calls.length);
    },
  };
}

function datasetOf(cases: unknown[]): Dataset {
  return parseDatasetText(JSON.stringify({ name: "demo", cases }), "json");
}

const plain = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  question: `question ${id}`,
  expectedCitations: { anyOf: ["returns-policy#refund-window"] },
  expectedFacts: ["14 days"],
  ...extra,
});

/** Options with fast, deterministic defaults; tests override what they exercise. */
function options(target: Target, dataset: Dataset, extra: Partial<RunOptions> = {}): RunOptions {
  return {
    target,
    dataset,
    datasetHash: "a".repeat(64),
    label: "test",
    retryDelayMs: 0,
    sleep: async () => {},
    newId: () => "20261201T000000-test-aaaaaa",
    now: () => new Date("2026-12-01T00:00:00Z"),
    ...extra,
  };
}

describe("runEval scoring", () => {
  it("scores every case and reports a pass rate", async () => {
    const ds = datasetOf([plain("a"), plain("b", { expectedFacts: ["30 days"] })]);
    const record = await runEval(options(fakeTarget(() => reply()), ds));
    expect(record.status).toBe("complete");
    expect(record.summary.scored).toBe(2);
    expect(record.summary.passed).toBe(1);
    expect(record.summary.passRate).toBe(0.5);
    expect(record.results.map((r) => r.passed)).toEqual([true, false]);
  });

  it("does not call the judge for a refusal or an empty answer", async () => {
    let judged = 0;
    const judge: CaseJudge = async () => {
      judged++;
      return { scores: [], costUsd: 0, errors: [] };
    };
    const ds = datasetOf([plain("a", { shouldRefuse: true })]);
    await runEval({ ...options(fakeTarget(() => reply({ refused: true, answer: "No.", citations: [] })), ds), judge });
    await runEval({ ...options(fakeTarget(() => reply({ answer: "" })), datasetOf([plain("b")])), judge });
    expect(judged).toBe(0);
  });

  it("records a judge failure without losing the deterministic scores", async () => {
    const judge: CaseJudge = async () => {
      throw new Error("judge exploded");
    };
    const record = await runEval({ ...options(fakeTarget(() => reply()), datasetOf([plain("a")])), judge });
    const [r] = record.results;
    expect(r!.status).toBe("scored");
    expect(r!.judgeError).toBe("judge exploded");
    expect(r!.scores.length).toBeGreaterThan(0);
  });

  it("adds judge scores when a judge is given", async () => {
    const judge: CaseJudge = async () => ({
      scores: [{ metric: "judge-correctness", score: 0.4, threshold: 0.7, reason: "partly" }],
      costUsd: 0.001,
      errors: [],
    });
    const record = await runEval({ ...options(fakeTarget(() => reply()), datasetOf([plain("a")])), judge });
    expect(record.results[0]!.passed).toBe(false);
    expect(record.results[0]!.costUsd).toBeCloseTo(0.001);
  });
});

describe("runEval ordering and repeats", () => {
  it("keeps dataset order even when cases finish out of order", async () => {
    const ds = datasetOf([plain("slow"), plain("fast"), plain("medium")]);
    const delays: Record<string, number> = { "question slow": 30, "question fast": 0, "question medium": 10 };
    const target = fakeTarget(async (req) => {
      await new Promise((r) => setTimeout(r, delays[req.question] ?? 0));
      return reply();
    });
    const record = await runEval(options(target, ds, { concurrency: 3 }));
    expect(record.results.map((r) => r.caseId)).toEqual(["slow", "fast", "medium"]);
  });

  it("never runs more cases at once than the concurrency limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const target = fakeTarget(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return reply();
    });
    const cases = Array.from({ length: 8 }, (_, i) => plain(`c${i}`));
    await runEval(options(target, datasetOf(cases), { concurrency: 2 }));
    expect(peak).toBe(2);
  });

  it("runs every case once per repeat, case-major", async () => {
    const record = await runEval(options(fakeTarget(() => reply()), datasetOf([plain("a"), plain("b")]), { repeat: 3 }));
    expect(record.results.map((r) => `${r.caseId}#${r.repeat}`)).toEqual([
      "a#1", "a#2", "a#3", "b#1", "b#2", "b#3",
    ]);
    expect(record.config.repeat).toBe(3);
  });
});

describe("runEval failures", () => {
  it("records a per-request timeout as an error, not a failed answer", async () => {
    const target = fakeTarget(() => new Promise<TargetAnswer>(() => {}));
    const record = await runEval(options(target, datasetOf([plain("a")]), { timeoutMs: 20 }));
    expect(record.results[0]!.status).toBe("error");
    expect(record.results[0]!.error).toContain("no answer within 20 ms");
    expect(record.summary.passRate).toBeNull();
    expect(record.summary.errors).toBe(1);
  });

  it("retries connection failures and then scores the answer", async () => {
    const target = fakeTarget((_req, call) => {
      if (call <= 2) throw new TargetUnavailableError("blip");
      return reply();
    });
    const record = await runEval(options(target, datasetOf([plain("a")]), { retries: 2 }));
    expect(record.results[0]!.status).toBe("scored");
    expect(target.calls).toHaveLength(3);
  });

  it("gives up after the retry limit and records the error", async () => {
    const target = fakeTarget(() => {
      throw new TargetUnavailableError("down");
    });
    const record = await runEval(options(target, datasetOf([plain("a")]), { retries: 1, maxConsecutiveUnavailable: 99 }));
    expect(target.calls).toHaveLength(2);
    expect(record.results[0]!.status).toBe("error");
  });

  it("stops the run when the target stays unreachable, and marks the rest skipped", async () => {
    const target = fakeTarget(() => {
      throw new TargetUnavailableError("down");
    });
    const cases = Array.from({ length: 6 }, (_, i) => plain(`c${i}`));
    const record = await runEval(options(target, datasetOf(cases), { retries: 0, concurrency: 1, maxConsecutiveUnavailable: 2 }));
    expect(record.status).toBe("aborted");
    expect(record.stopReason).toContain("target unreachable");
    expect(record.results.filter((r) => r.status === "error")).toHaveLength(2);
    expect(record.results.filter((r) => r.status === "skipped")).toHaveLength(4);
  });
});

describe("runEval budget cap", () => {
  it("stops before a case would take spending over the cap", async () => {
    const target = fakeTarget(() => reply({ usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } }));
    const cases = Array.from({ length: 10 }, (_, i) => plain(`c${i}`));
    const record = await runEval(options(target, datasetOf(cases), { budgetUsd: 0.025, concurrency: 1 }));
    expect(record.status).toBe("aborted");
    expect(record.stopReason).toContain("budget cap");
    expect(record.results.filter((r) => r.status === "scored")).toHaveLength(2);
    expect(record.summary.costUsd).toBeCloseTo(0.02);
    expect(record.config.budgetUsd).toBe(0.025);
  });

  it("runs everything when the cap is not reached", async () => {
    const target = fakeTarget(() => reply({ usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } }));
    const record = await runEval(options(target, datasetOf([plain("a"), plain("b")]), { budgetUsd: 1 }));
    expect(record.status).toBe("complete");
  });
});

describe("runEval follow-up history", () => {
  it("sends the earlier user turns first, with one session id, and scores only the last answer", async () => {
    const withHistory = plain("follow", {
      question: "And for online orders?",
      history: [
        { role: "user", content: "How long is the refund window?" },
        { role: "assistant", content: "14 days." },
      ],
    });
    const target = fakeTarget(() => reply());
    const record = await runEval(options(target, datasetOf([withHistory])));
    expect(target.calls.map((c) => c.question)).toEqual([
      "How long is the refund window?",
      "And for online orders?",
    ]);
    expect(target.calls[0]!.sessionId).toBeDefined();
    expect(target.calls[1]!.sessionId).toBe(target.calls[0]!.sessionId);
    expect(record.results[0]!.status).toBe("scored");
  });
});

describe("runEval record", () => {
  it("stores the dataset hash, target name and configuration", async () => {
    const record = await runEval(options(fakeTarget(() => reply()), datasetOf([plain("a")]), {
      targetUrl: "http://localhost:8787",
      targetCommit: "abc123",
    }));
    expect(record.schemaVersion).toBe(1);
    expect(record.dataset).toEqual({ name: "demo", hash: "a".repeat(64), caseCount: 1 });
    expect(record.target).toEqual({ name: "fake", url: "http://localhost:8787", commit: "abc123" });
    expect(record.config.judge).toBe("none");
  });
});
