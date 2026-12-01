/**
 * The CI gate: a pure decision on a run, so the exit-code logic can be tested without a shell.
 *
 * A gate fails when the run was aborted, when its pass rate is below the minimum, or when it
 * has more regressions than allowed against the baseline run. Without a baseline, regressions
 * cannot be counted; the gate says so in a note and does not fail on them.
 */
import { compareRuns } from "./compare.ts";
import type { RunRecord } from "./types.ts";

export interface GateOptions {
  minPassRate: number;
  /** Most cases allowed to pass in the baseline and fail now. `null` means do not check. */
  maxRegressions: number | null;
}

export interface GateResult {
  ok: boolean;
  /** One line per check, for the terminal and the CI log. */
  lines: string[];
}

/** Decides whether a run passes the gate. */
export function evaluateGate(
  run: RunRecord,
  baseline: RunRecord | undefined,
  options: GateOptions,
): GateResult {
  const lines: string[] = [];
  let ok = true;
  const fail = (line: string) => {
    ok = false;
    lines.push(`FAIL  ${line}`);
  };
  const pass = (line: string) => lines.push(`ok    ${line}`);

  if (run.status === "aborted") fail(`run ${run.id} was aborted: ${run.stopReason ?? "unknown reason"}`);
  else pass(`run ${run.id} completed`);

  const rate = run.summary.passRate;
  if (rate === null) {
    fail("no case was scored");
  } else if (rate + 1e-9 < options.minPassRate) {
    fail(`pass rate ${pct(rate)} is below the minimum ${pct(options.minPassRate)}`);
  } else {
    pass(`pass rate ${pct(rate)} meets the minimum ${pct(options.minPassRate)}`);
  }

  if (options.maxRegressions !== null) {
    if (!baseline) {
      lines.push("note  no earlier run of this dataset to compare with; regressions not checked");
    } else {
      const regressions = compareRuns(baseline, run).regressions.length;
      const allowed = `allowed ${options.maxRegressions}`;
      if (regressions > options.maxRegressions) {
        fail(`${regressions} regression(s) against ${baseline.label} (${allowed})`);
      } else {
        pass(`${regressions} regression(s) against ${baseline.label} (${allowed})`);
      }
    }
  }
  return { ok, lines };
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
