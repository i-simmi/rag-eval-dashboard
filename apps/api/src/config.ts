import { fileURLToPath } from "node:url";
import { z } from "zod";

/** Paths relative to the repository root, so the defaults work whatever folder a script starts in. */
const fromRoot = (relative: string) => fileURLToPath(new URL(`../../../${relative}`, import.meta.url));

const csv = (value: string) =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const EnvSchema = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(8790),
  RUNS_DIR: z.string().min(1).default(fromRoot("runs")),
  DATASETS_DIR: z.string().min(1).default(fromRoot("datasets")),
  WEB_DIST_DIR: z.string().min(1).optional(),
  ALLOWED_TARGETS: z
    .string()
    .default("http://localhost:8787")
    .transform(csv)
    .pipe(z.array(z.url()).min(1)),
  CORS_ORIGINS: z.string().default("http://localhost:5173").transform(csv),
  RUN_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(5),
  RUN_BUDGET_USD: z.coerce.number().positive().default(0.5),
  JUDGE_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type ApiConfig = z.infer<typeof EnvSchema>;

/** Reads and validates the environment once. A bad value stops the process before it listens. */
export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`invalid configuration: ${problems.join("; ")}`);
  }
  return parsed.data;
}
