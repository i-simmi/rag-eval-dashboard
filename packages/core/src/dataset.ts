/**
 * Dataset format: the test questions, what a good answer must contain and what it must not.
 *
 * A dataset is a JSON or YAML file with a name and a list of cases. Validation happens once,
 * up front, so a typo in a case id or a bad regex is reported with its path before any
 * (paid) run starts. The file's SHA-256 is stored with every run so two runs can be shown to
 * have used the same questions.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

function isValidRegex(source: string, flags = ""): boolean {
  try {
    new RegExp(source, flags);
    return true;
  } catch {
    return false;
  }
}

/** A fact is a plain string (case-insensitive substring) or a regular expression. */
const FactSchema = z.union([
  z.string().min(1),
  z
    .object({
      regex: z.string().min(1),
      flags: z
        .string()
        .regex(/^[imsu]*$/, "regex flags may only be i, m, s or u")
        .optional(),
    })
    .refine((f) => isValidRegex(f.regex, f.flags ?? ""), {
      message: "not a valid regular expression",
      path: ["regex"],
    }),
]);
export type Fact = z.infer<typeof FactSchema>;

const TurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1),
});

const CaseSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "use lowercase letters, digits and dashes"),
    question: z.string().min(1).max(2000),
    expectedFacts: z.array(FactSchema).default([]),
    forbiddenFacts: z.array(FactSchema).default([]),
    /**
     * Passage ids the answer should cite. `anyOf`: at least one is enough (the usual case when
     * a question has more than one good source). `allOf`: every one must be cited.
     */
    expectedCitations: z
      .object({
        anyOf: z.array(z.string().min(1)).min(1).optional(),
        allOf: z.array(z.string().min(1)).min(1).optional(),
      })
      .refine((c) => c.anyOf !== undefined || c.allOf !== undefined, {
        message: "expectedCitations needs anyOf or allOf",
      })
      .optional(),
    /** true when the assistant should decline (question is outside the knowledge base). */
    shouldRefuse: z.boolean().default(false),
    tags: z.array(z.string().min(1)).default([]),
    /**
     * Earlier turns of a follow-up conversation. The runner sends each user turn to the target
     * with the same session id before the final question; assistant turns are kept for the
     * reader and are never sent (the target writes its own replies).
     */
    history: z.array(TurnSchema).default([]),
  })
  .strict();
export type Case = z.infer<typeof CaseSchema>;

export const DatasetSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    cases: z.array(CaseSchema).min(1),
  })
  .superRefine((ds, ctx) => {
    const seen = new Map<string, number>();
    ds.cases.forEach((c, i) => {
      const first = seen.get(c.id);
      if (first !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["cases", i, "id"],
          message: `duplicate case id "${c.id}" (also at cases[${first}])`,
        });
      } else {
        seen.set(c.id, i);
      }
    });
  });
export type Dataset = z.infer<typeof DatasetSchema>;

/** Thrown for any dataset that cannot be read or does not match the format. */
export class DatasetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetError";
  }
}

/** A dataset plus the hash of the exact bytes it was read from. */
export interface LoadedDataset {
  dataset: Dataset;
  hash: string;
  path: string;
}

/**
 * Parses dataset text. `format` is "json" or "yaml"; the loader picks it from the file
 * extension. Errors list every problem with its path, not just the first one.
 */
export function parseDatasetText(text: string, format: "json" | "yaml"): Dataset {
  let raw: unknown;
  try {
    raw = format === "json" ? JSON.parse(text) : parseYaml(text);
  } catch (err) {
    throw new DatasetError(`could not parse ${format}: ${(err as Error).message}`);
  }
  const result = DatasetSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const where = issue.path.length ? issue.path.join(".") : "(root)";
      return `  - ${where}: ${issue.message}`;
    });
    throw new DatasetError(`dataset is invalid:\n${lines.join("\n")}`);
  }
  return result.data;
}

/** SHA-256 of the dataset file's bytes, as lowercase hex. */
export function hashText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Reads a .json, .yaml or .yml dataset file from disk and validates it. */
export async function loadDataset(path: string): Promise<LoadedDataset> {
  const ext = extname(path).toLowerCase();
  if (ext !== ".json" && ext !== ".yaml" && ext !== ".yml") {
    throw new DatasetError(`dataset must be .json, .yaml or .yml, got "${ext || path}"`);
  }
  const text = await readFile(path, "utf8");
  const dataset = parseDatasetText(text, ext === ".json" ? "json" : "yaml");
  return { dataset, hash: hashText(text), path };
}
