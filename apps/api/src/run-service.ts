import {
  compareRuns,
  createHeuristicJudge,
  createHttpTarget,
  createLlmJudge,
  listRuns,
  loadDataset,
  loadRun,
  runEval,
  saveRun,
  type CaseJudge,
  type CaseResult,
  type RunRecord,
  type Target,
} from "@rag-eval/core";
import Anthropic from "@anthropic-ai/sdk";
import { join } from "node:path";
import type { ApiConfig } from "./config.ts";
import { HttpError } from "./errors.ts";

export interface StartRunInput {
  target: string;
  dataset: string;
  label: string;
  judge: boolean;
  repeat: number;
}

export interface RunEvents {
  onProgress: (done: number, total: number, result: CaseResult) => void;
}

/** Everything the run endpoints need. The target factory is the seam tests replace. */
export interface RunService {
  list(): Promise<RunRecord[]>;
  get(id: string): Promise<RunRecord>;
  compare(a: string, b: string): Promise<ReturnType<typeof compareRuns>>;
  start(input: StartRunInput, events: RunEvents): Promise<RunRecord>;
  isBusy(): boolean;
}

export interface RunServiceOptions {
  config: ApiConfig;
  createTarget?: (url: string) => Target;
}

/**
 * Starts runs from the dashboard. One run at a time: a second request while one is running is
 * refused, because two runs at once would double the spend the budget cap is meant to bound.
 */
export function createRunService({ config, createTarget = (url) => createHttpTarget({ baseUrl: url }) }: RunServiceOptions): RunService {
  let busy = false;
  const judge: CaseJudge | undefined = config.ANTHROPIC_API_KEY
    ? createLlmJudge({ client: new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }), model: config.JUDGE_MODEL })
    : undefined;

  async function get(id: string): Promise<RunRecord> {
    try {
      return await loadRun(config.RUNS_DIR, id);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new HttpError(404, "not_found", `no run named ${id}`);
      }
      throw err;
    }
  }

  return {
    list: () => listRuns(config.RUNS_DIR),
    get,
    async compare(a, b) {
      return compareRuns(await get(a), await get(b));
    },
    isBusy: () => busy,
    async start(input, events) {
      if (busy) throw new HttpError(409, "busy", "another run is in progress; wait for it to finish");
      busy = true;
      try {
        const loaded = await loadDataset(join(config.DATASETS_DIR, input.dataset));
        const useJudge = input.judge ? (judge ?? createHeuristicJudge()) : undefined;
        const record = await runEval({
          target: createTarget(input.target),
          dataset: loaded.dataset,
          datasetHash: loaded.hash,
          label: input.label,
          targetUrl: input.target,
          repeat: input.repeat,
          concurrency: 4,
          timeoutMs: 30_000,
          retries: 2,
          budgetUsd: config.RUN_BUDGET_USD,
          ...(useJudge ? { judge: useJudge, judgeMode: judge ? "llm" : "heuristic", judgeModel: config.JUDGE_MODEL } : {}),
          onProgress: ({ done, total, result }) => events.onProgress(done, total, result),
        });
        await saveRun(config.RUNS_DIR, record);
        return record;
      } finally {
        busy = false;
      }
    },
  };
}
