/**
 * The runner: asks every case of a dataset, scores the answers and returns one run record.
 *
 * Behaviour, in plain words:
 *  - Up to `concurrency` cases run at once. Results are stored in dataset order whatever order
 *    they finish in, so two runs of the same dataset line up row for row.
 *  - Each request has a timeout. A timeout is recorded as an error for that case; it is not
 *    retried, because a slow answer is not the same as a broken one.
 *  - A connection failure, 429 or 5xx is retried with growing waits, up to `retries` times.
 *  - `repeat` runs every case that many times, to show how much a score moves between runs.
 *  - A budget cap stops the run before a case whose estimated cost would take spending over
 *    the cap. The estimate is the average cost of the cases finished so far, so the first few
 *    cases can overshoot by at most one case's cost. Stopped runs are kept, marked "aborted".
 *  - If several requests in a row cannot reach the target, the run stops: a dead target is
 *    not worth paying for in timeouts.
 *  - A case with `history` first sends its earlier user turns with one session id, then asks
 *    the final question. Only the final answer is scored.
 */
import { randomUUID } from "node:crypto";
import type { Case, Dataset } from "./dataset.ts";
import { summarise } from "./aggregate.ts";
import { scoreDeterministic, type AnswerView } from "./scorers.ts";
import type { CaseJudge } from "./judge.ts";
import { TargetUnavailableError, type Target, type TargetAnswer } from "./target.ts";
import { makeRunId } from "./store.ts";
import type { CaseResult, RunRecord, Score } from "./types.ts";

export interface RunOptions {
  target: Target;
  /** The dataset and the hash of the file it came from. */
  dataset: Dataset;
  datasetHash: string;
  label: string;
  /** URL the target was reached at, and the commit of the system under test, if known. */
  targetUrl?: string;
  targetCommit?: string;
  repeat?: number;
  concurrency?: number;
  timeoutMs?: number;
  retries?: number;
  /** Base wait before a retry; it doubles on each attempt. Tests use 0. */
  retryDelayMs?: number;
  /** Spend cap for the whole run in dollars. `null` means no cap. */
  budgetUsd?: number | null;
  /** Judge for groundedness and correctness. Omit for deterministic checks only. */
  judge?: CaseJudge;
  judgeMode?: "none" | "llm" | "heuristic";
  judgeModel?: string;
  /** Consecutive unreachable requests before the run stops. */
  maxConsecutiveUnavailable?: number;
  now?: () => Date;
  newId?: (now: Date, label: string, datasetHash: string) => string;
  sleep?: (ms: number) => Promise<void>;
}

/** One planned request-set: a case, which repeat it is, and where it lands in the results. */
interface Task {
  index: number;
  caseItem: Case;
  repeat: number;
}

/** Rejects with a timeout error if `work` takes longer than `ms`. */
function withTimeout<T>(work: Promise<T>, ms: number, controller: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new CaseTimeoutError(`no answer within ${ms} ms`));
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** A request took longer than the per-case timeout. */
export class CaseTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CaseTimeoutError";
  }
}

/**
 * Runs the whole dataset against the target and returns the run record (not yet saved).
 * Never throws for a target problem: those become error or skipped results.
 */
export async function runEval(options: RunOptions): Promise<RunRecord> {
  const repeat = options.repeat ?? 1;
  const concurrency = options.concurrency ?? 4;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 500;
  const budget = options.budgetUsd ?? null;
  const maxUnavailable = options.maxConsecutiveUnavailable ?? 3;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const startedAt = now();

  // Case-major order: all repeats of case 1, then case 2, and so on.
  const tasks: Task[] = [];
  for (const caseItem of options.dataset.cases) {
    for (let r = 1; r <= repeat; r++) tasks.push({ index: tasks.length, caseItem, repeat: r });
  }

  const results: (CaseResult | undefined)[] = new Array(tasks.length);
  let spent = 0;
  let finished = 0;
  let finishedCost = 0;
  let next = 0;
  let unavailableInARow = 0;
  let stopReason: string | undefined;

  /** Adds a model or target cost to the running total, so the budget sees it immediately. */
  const charge = (usd: number) => {
    spent += usd;
  };

  /** The average cost of a case so far. Zero before any case has finished. */
  const estimate = () => (finished === 0 ? 0 : finishedCost / finished);

  /** One request, retried on unavailable-target errors. The cost is charged on success. */
  async function ask(
    question: string,
    sessionId: string | undefined,
  ): Promise<{ answer: TargetAnswer; latencyMs: number }> {
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const began = performance.now();
      try {
        const answer = await withTimeout(
          options.target.ask({ question, ...(sessionId ? { sessionId } : {}) }, controller.signal),
          timeoutMs,
          controller,
        );
        charge(answer.usage.costUsd);
        return { answer, latencyMs: performance.now() - began };
      } catch (err) {
        if (err instanceof TargetUnavailableError && attempt < retries) {
          await sleep(retryDelayMs * 2 ** attempt);
          continue;
        }
        throw err;
      }
    }
  }

  /** Runs one case once: history turns, the final question, then every applicable check. */
  async function runTask(task: Task): Promise<{ result: CaseResult; unavailable: boolean }> {
    const c = task.caseItem;
    const sessionId = c.history.length > 0 ? randomUUID() : undefined;
    let caseCost = 0;
    const base = { caseId: c.id, repeat: task.repeat, tags: c.tags };
    try {
      for (const turn of c.history.filter((h) => h.role === "user")) {
        const warm = await ask(turn.content, sessionId);
        caseCost += warm.answer.usage.costUsd;
      }
      const final = await ask(c.question, sessionId);
      const a = final.answer;
      caseCost += a.usage.costUsd;

      const view: AnswerView = { answer: a.answer, citations: a.citations, refused: a.refused };
      const scores: Score[] = scoreDeterministic(c, view);
      let judgeError: string | undefined;
      if (options.judge && !a.refused && a.answer.trim() !== "") {
        try {
          const verdict = await options.judge({
            question: c.question,
            answer: a.answer,
            citations: a.citations,
            expectedFacts: c.expectedFacts,
          });
          scores.push(...verdict.scores);
          caseCost += verdict.costUsd;
          charge(verdict.costUsd);
          if (verdict.errors.length > 0) judgeError = verdict.errors.join("; ");
        } catch (err) {
          judgeError = (err as Error).message;
        }
      }
      const result: CaseResult = {
        ...base,
        status: "scored",
        passed: scores.every((s) => s.score >= s.threshold),
        answer: a.answer,
        citations: a.citations,
        refused: a.refused,
        handoff: a.handoff,
        scores,
        latencyMs: final.latencyMs,
        costUsd: caseCost,
        ...(judgeError ? { judgeError } : {}),
      };
      return { result, unavailable: false };
    } catch (err) {
      const message = (err as Error).message;
      return {
        result: {
          ...base,
          status: "error",
          passed: null,
          scores: [],
          latencyMs: 0,
          costUsd: caseCost,
          error: message,
        },
        unavailable: err instanceof TargetUnavailableError,
      };
    }
  }

  const skipped = (task: Task, reason: string): CaseResult => ({
    caseId: task.caseItem.id,
    repeat: task.repeat,
    tags: task.caseItem.tags,
    status: "skipped",
    passed: null,
    scores: [],
    latencyMs: 0,
    costUsd: 0,
    error: reason,
  });

  async function worker(): Promise<void> {
    for (;;) {
      if (stopReason) return;
      const i = next++;
      if (i >= tasks.length) return;
      const task = tasks[i]!;
      if (budget !== null && spent + estimate() > budget) {
        stopReason = `budget cap of $${budget.toFixed(2)} reached; remaining cases were not run`;
        results[i] = skipped(task, "budget cap reached");
        continue;
      }
      const { result, unavailable } = await runTask(task);
      results[i] = result;
      finished++;
      finishedCost += result.costUsd;
      unavailableInARow = unavailable ? unavailableInARow + 1 : 0;
      if (unavailableInARow >= maxUnavailable) {
        stopReason = `target unreachable: ${maxUnavailable} requests in a row failed to connect`;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));

  const finalResults: CaseResult[] = tasks.map((task, i) => {
    const r = results[i];
    if (r) return r;
    return skipped(task, stopReason ?? "not run");
  });

  const hasSkipped = finalResults.some((r) => r.status === "skipped");
  const createdAt = startedAt.toISOString();
  const judgeMode = options.judgeMode ?? (options.judge ? "llm" : "none");
  return {
    schemaVersion: 1,
    id: (options.newId ?? makeRunId)(startedAt, options.label, options.datasetHash),
    createdAt,
    label: options.label,
    status: stopReason || hasSkipped ? "aborted" : "complete",
    ...(stopReason ? { stopReason } : {}),
    target: {
      name: options.target.name,
      ...(options.targetUrl ? { url: options.targetUrl } : {}),
      ...(options.targetCommit ? { commit: options.targetCommit } : {}),
    },
    dataset: {
      name: options.dataset.name,
      hash: options.datasetHash,
      caseCount: options.dataset.cases.length,
    },
    config: {
      repeat,
      concurrency,
      timeoutMs,
      retries,
      budgetUsd: budget,
      judge: judgeMode,
      ...(judgeMode === "llm" && options.judgeModel ? { judgeModel: options.judgeModel } : {}),
    },
    summary: summarise(finalResults),
    results: finalResults,
  };
}
