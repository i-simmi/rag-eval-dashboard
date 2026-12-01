import Anthropic from "@anthropic-ai/sdk";
import {
  compareRuns,
  createHeuristicJudge,
  createHttpTarget,
  createLlmJudge,
  evaluateGate,
  listRuns,
  loadDataset,
  loadRun,
  runEval,
  saveRun,
  type CaseJudge,
  type RunRecord,
} from "@rag-eval/core";
import type { CliConfig } from "./config.ts";
import { pct, table, usd } from "./format.ts";

export interface RunArgs {
  target: string;
  dataset: string;
  label: string;
  judge: boolean;
  repeat: number;
  concurrency: number;
  timeoutMs: number;
  budgetUsd: number | null;
  targetCommit?: string;
}

export async function runCommand(args: RunArgs, config: CliConfig): Promise<number> {
  const loaded = await loadDataset(args.dataset);
  const judge = chooseJudge(args.judge, config);
  if (judge.warning) console.warn(judge.warning);

  const record = await runEval({
    target: createHttpTarget({ baseUrl: args.target }),
    dataset: loaded.dataset,
    datasetHash: loaded.hash,
    label: args.label,
    targetUrl: args.target,
    ...(args.targetCommit ? { targetCommit: args.targetCommit } : {}),
    repeat: args.repeat,
    concurrency: args.concurrency,
    timeoutMs: args.timeoutMs,
    budgetUsd: args.budgetUsd,
    judge: judge.fn,
    judgeMode: judge.mode,
    judgeModel: config.JUDGE_MODEL,
  });
  const path = await saveRun(config.RUNS_DIR, record);
  console.log(renderRun(record));
  console.log(`\nsaved ${path}`);
  if (record.status === "aborted") console.error(`\nrun stopped: ${record.stopReason}`);
  return record.status === "aborted" ? 1 : 0;
}

function chooseJudge(
  enabled: boolean,
  config: CliConfig,
): { fn?: CaseJudge; mode: "none" | "llm" | "heuristic"; warning?: string } {
  if (!enabled) return { mode: "none" };
  if (config.ANTHROPIC_API_KEY) {
    const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });
    return { fn: createLlmJudge({ client, model: config.JUDGE_MODEL }), mode: "llm" };
  }
  return {
    fn: createHeuristicJudge(),
    mode: "heuristic",
    warning: "no ANTHROPIC_API_KEY: using the offline heuristic, not a model judge (metric heuristic-groundedness)",
  };
}

export function renderRun(record: RunRecord): string {
  const s = record.summary;
  const header = [
    `run ${record.id} (${record.label}) against ${record.target.name}: ${record.status}`,
    `pass rate ${pct(s.passRate)}  scored ${s.scored}  errors ${s.errors}  skipped ${s.skipped}  cost ${usd(s.costUsd)}  latency mean ${Math.round(s.latencyMs.mean)} ms, p95 ${Math.round(s.latencyMs.p95)} ms`,
  ];
  const metrics = table(
    ["metric", "mean", "n"],
    Object.entries(s.metrics).map(([name, m]) => [name, pct(m.mean), String(m.n)]),
  );
  const failing = record.results.filter((r) => r.passed === false);
  const failures = failing.length
    ? table(
        ["case", "failed checks"],
        failing.map((r) => [
          r.caseId,
          r.scores
            .filter((x) => x.score < x.threshold)
            .map((x) => `${x.metric}: ${x.reason}`)
            .join("; "),
        ]),
      )
    : "no failing cases";
  return [...header, "", metrics, "", failures].join("\n");
}

export async function compareCommand(beforeId: string, afterId: string, config: CliConfig): Promise<number> {
  const before = await loadRun(config.RUNS_DIR, beforeId);
  const after = await loadRun(config.RUNS_DIR, afterId);
  const cmp = compareRuns(before, after);
  const interval = cmp.interval
    ? `${(cmp.interval.low * 100).toFixed(1)} to ${(cmp.interval.high * 100).toFixed(1)} points`
    : "-";
  console.log(`${cmp.before.label} -> ${cmp.after.label}: ${cmp.verdict}`);
  console.log(
    `pass rate ${pct(cmp.passRateBefore)} -> ${pct(cmp.passRateAfter)} over ${cmp.pairedCases} shared case(s); 95% interval for the change: ${interval}`,
  );
  console.log(`regressions ${cmp.regressions.length}, fixes ${cmp.fixes.length}, unchanged ${cmp.unchanged}`);
  const changes = [
    ...cmp.regressions.map((c) => ({ kind: "regression", ...c })),
    ...cmp.fixes.map((c) => ({ kind: "fix", ...c })),
  ];
  if (changes.length) {
    console.log("");
    console.log(
      table(
        ["change", "case", "before", "after", "tags"],
        changes.map((c) => [c.kind, c.caseId, c.before ? "pass" : "fail", c.after ? "pass" : "fail", c.tags.join(",")]),
      ),
    );
  }
  const names = Object.keys(cmp.metrics);
  if (names.length) {
    console.log("");
    console.log(
      table(
        ["metric", before.label, after.label, "change"],
        names.map((n) => {
          const m = cmp.metrics[n]!;
          const delta = m.delta === null ? "-" : `${m.delta >= 0 ? "+" : ""}${(m.delta * 100).toFixed(1)} pts`;
          return [n, pct(m.before), pct(m.after), delta];
        }),
      ),
    );
  }
  return 0;
}

export async function gateCommand(
  options: { minPassRate: number; maxRegressions: number | null; runId?: string },
  config: CliConfig,
): Promise<number> {
  const runs = await listRuns(config.RUNS_DIR);
  const run = options.runId ? runs.find((r) => r.id === options.runId) : runs.at(-1);
  if (!run) {
    console.error(`no run to gate in ${config.RUNS_DIR}`);
    return 2;
  }
  const baseline = runs
    .filter((r) => r.dataset.name === run.dataset.name && r.createdAt < run.createdAt)
    .at(-1);
  const result = evaluateGate(run, baseline, options);
  console.log(`gate for ${run.id}${baseline ? ` against ${baseline.id}` : ""}`);
  for (const line of result.lines) console.log(line);
  console.log(result.ok ? "\ngate passed" : "\ngate failed");
  return result.ok ? 0 : 1;
}

export async function listCommand(config: CliConfig): Promise<number> {
  const runs = await listRuns(config.RUNS_DIR);
  if (runs.length === 0) {
    console.log(`no runs in ${config.RUNS_DIR}`);
    return 0;
  }
  console.log(
    table(
      ["id", "label", "target", "dataset", "pass rate", "scored", "errors", "cost", "status"],
      runs.map((r) => [
        r.id,
        r.label,
        r.target.name,
        r.dataset.name,
        pct(r.summary.passRate),
        String(r.summary.scored),
        String(r.summary.errors),
        usd(r.summary.costUsd),
        r.status,
      ]),
    ),
  );
  return 0;
}
