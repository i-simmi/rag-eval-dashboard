import { z } from "zod";

const EnvSchema = z.object({
  RUNS_DIR: z.string().min(1).default("runs"),
  DATASETS_DIR: z.string().min(1).default("datasets"),
  JUDGE_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
});

export type CliConfig = z.infer<typeof EnvSchema>;

export function loadCliConfig(env: NodeJS.ProcessEnv): CliConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`invalid configuration: ${problems.join("; ")}`);
  }
  return parsed.data;
}
