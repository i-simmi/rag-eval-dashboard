import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDatasetText, runEval, saveRun, type Target, type TargetAnswer } from "@rag-eval/core";
import { gateCommand } from "./commands.ts";
import type { CliConfig } from "./config.ts";

const dataset = parseDatasetText(
  JSON.stringify({
    name: "demo",
    cases: [
      { id: "a", question: "refund window?", expectedFacts: ["14 days"], expectedCitations: { anyOf: ["p#1"] } },
      { id: "b", question: "shipping?", expectedFacts: ["3 days"], expectedCitations: { anyOf: ["p#2"] } },
    ],
  }),
  "json",
);

/** A target that answers every case correctly, or refuses everything. */
function target(good: boolean): Target {
  return {
    name: "fake",
    async ask(request): Promise<TargetAnswer> {
      const passage = request.question.includes("refund") ? "p#1" : "p#2";
      return {
        answer: good ? (passage === "p#1" ? "14 days" : "3 days") : "",
        citations: good ? [{ id: passage, title: "t", url: "/", snippet: "s" }] : [],
        refused: !good,
        handoff: !good,
        usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
        provider: "offline",
        model: "mock",
      };
    },
  };
}

async function recordRun(dir: string, label: string, good: boolean, createdAt: string): Promise<void> {
  const record = await runEval({
    target: target(good),
    dataset,
    datasetHash: "c".repeat(64),
    label,
    now: () => new Date(createdAt),
    newId: () => `${createdAt.slice(0, 10)}-${label}`,
  });
  await saveRun(dir, record);
}

describe("gateCommand exit codes", () => {
  let dir: string;
  const config = (): CliConfig => ({
    RUNS_DIR: dir,
    DATASETS_DIR: "datasets",
    JUDGE_MODEL: "claude-haiku-5-5",
  });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rag-cli-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("returns 2 when there is no run to gate", async () => {
    expect(await gateCommand({ minPassRate: 0.5, maxRegressions: 0 }, config())).toBe(2);
  });

  it("returns 0 when the latest run meets the pass rate with no regressions", async () => {
    await recordRun(dir, "v1", true, "2026-12-01T10:00:00.000Z");
    expect(await gateCommand({ minPassRate: 1, maxRegressions: 0 }, config())).toBe(0);
  });

  it("returns 1 when the pass rate is below the minimum", async () => {
    await recordRun(dir, "v1", false, "2026-12-01T10:00:00.000Z");
    expect(await gateCommand({ minPassRate: 0.85, maxRegressions: null }, config())).toBe(1);
  });

  it("returns 1 when the latest run regresses against the run before it", async () => {
    await recordRun(dir, "v1", true, "2026-12-01T10:00:00.000Z");
    await recordRun(dir, "v2", false, "2026-12-02T10:00:00.000Z");
    expect(await gateCommand({ minPassRate: 0, maxRegressions: 0 }, config())).toBe(1);
  });
});
