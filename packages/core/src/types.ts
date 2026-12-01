/**
 * Shared types and the stored run format.
 *
 * The run record is the one file a run leaves behind. It is validated with Zod both when it
 * is written and when it is read, so a hand-edited or truncated run file fails loudly instead
 * of producing wrong charts.
 */
import { z } from "zod";

/** Citation as returned by the system under test. `id` is a stable passage id. */
export const CitationSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
});
export type Citation = z.infer<typeof CitationSchema>;

/** One score for one case. `score` is always between 0 and 1. */
export const ScoreSchema = z.object({
  metric: z.string(),
  score: z.number().min(0).max(1),
  /** The case passes this metric when `score >= threshold`. Deterministic checks use 1. */
  threshold: z.number().min(0).max(1),
  reason: z.string(),
});
export type Score = z.infer<typeof ScoreSchema>;

export const ResultSchema = z.object({
  caseId: z.string(),
  repeat: z.number().int().min(1),
  tags: z.array(z.string()),
  /** "scored": the target answered and every applicable check ran.
   *  "error": the target failed (timeout, unreachable, bad reply); not counted as a failure.
   *  "skipped": not run because the budget cap or an unreachable target stopped the run. */
  status: z.enum(["scored", "error", "skipped"]),
  passed: z.boolean().nullable(),
  answer: z.string().optional(),
  citations: z.array(CitationSchema).optional(),
  refused: z.boolean().optional(),
  handoff: z.boolean().optional(),
  scores: z.array(ScoreSchema),
  latencyMs: z.number().nonnegative(),
  costUsd: z.number().nonnegative(),
  error: z.string().optional(),
  judgeError: z.string().optional(),
});
export type CaseResult = z.infer<typeof ResultSchema>;

export const SummarySchema = z.object({
  results: z.number().int().nonnegative(),
  scored: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1).nullable(),
  /** Pass rate if the bar were set at 0.5, 0.8 and 1 for each result's mean score. */
  passRateAt: z.record(z.string(), z.number().min(0).max(1).nullable()),
  metrics: z.record(z.string(), z.object({ mean: z.number(), n: z.number().int() })),
  byTag: z.record(
    z.string(),
    z.object({ scored: z.number().int(), passRate: z.number().min(0).max(1).nullable() }),
  ),
  costUsd: z.number().nonnegative(),
  latencyMs: z.object({ mean: z.number(), p95: z.number() }),
});
export type Summary = z.infer<typeof SummarySchema>;

export const RunRecordSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,120}$/),
  createdAt: z.iso.datetime(),
  label: z.string().min(1).max(60),
  status: z.enum(["complete", "aborted"]),
  /** Why an aborted run stopped, in words. Absent for complete runs. */
  stopReason: z.string().optional(),
  target: z.object({
    name: z.string(),
    url: z.string().optional(),
    /** Git commit of the system under test, if the caller supplied it. */
    commit: z.string().optional(),
  }),
  dataset: z.object({
    name: z.string(),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    caseCount: z.number().int().positive(),
  }),
  config: z.object({
    repeat: z.number().int().min(1),
    concurrency: z.number().int().min(1),
    timeoutMs: z.number().int().positive(),
    retries: z.number().int().min(0),
    budgetUsd: z.number().nullable(),
    judge: z.enum(["none", "llm", "heuristic"]),
    judgeModel: z.string().optional(),
  }),
  summary: SummarySchema,
  results: z.array(ResultSchema),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;
