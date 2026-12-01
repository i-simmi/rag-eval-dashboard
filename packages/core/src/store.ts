/**
 * The run store: one JSON file per run in a folder (default `runs/`).
 *
 * One file per run keeps runs diffable in git and easy to commit. Every file is validated on
 * the way in and on the way out, so a hand-edited file fails with its name in the message.
 * Files are never overwritten: a run id is unique by timestamp and dataset hash.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RunRecordSchema, type RunRecord } from "./types.ts";

/** Problems reading or writing the run store. */
export class RunStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunStoreError";
  }
}

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,120}$/;

/**
 * A run id such as `20261201-180200-v2-3f9a1c`: timestamp (yyyymmdd-hhmmss), a slug of the label, and the first
 * six characters of the dataset hash. Sortable by time and safe as a file name.
 */
export function makeRunId(now: Date, label: string, datasetHash: string): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "run";
  return `${stamp}-${slug}-${datasetHash.slice(0, 6)}`;
}

/** Writes a validated run to `<dir>/<id>.json`. Refuses to overwrite an existing run. */
export async function saveRun(dir: string, run: RunRecord): Promise<string> {
  const checked = RunRecordSchema.safeParse(run);
  if (!checked.success) {
    throw new RunStoreError(`refusing to save an invalid run: ${checked.error.issues[0]?.message}`);
  }
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${run.id}.json`);
  try {
    await writeFile(path, `${JSON.stringify(checked.data, null, 2)}\n`, { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new RunStoreError(`a run named ${run.id} already exists`);
    }
    throw err;
  }
  return path;
}

/** Reads and validates one run file. The error names the file and the first bad field. */
export async function readRunFile(path: string): Promise<RunRecord> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    throw new RunStoreError(`${path} is not readable JSON: ${(err as Error).message}`);
  }
  const checked = RunRecordSchema.safeParse(raw);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    throw new RunStoreError(`${path} is not a valid run: ${issue?.path.join(".")}: ${issue?.message}`);
  }
  return checked.data;
}

/** Loads a run by id. The id is checked first so it cannot point outside the folder. */
export async function loadRun(dir: string, id: string): Promise<RunRecord> {
  if (!ID_PATTERN.test(id)) throw new RunStoreError(`"${id}" is not a valid run id`);
  return readRunFile(join(dir, `${id}.json`));
}

/** Every run in the folder, oldest first. A missing folder is an empty store. */
export async function listRuns(dir: string): Promise<RunRecord[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const runs = await Promise.all(
    names.filter((n) => n.endsWith(".json")).map((n) => readRunFile(join(dir, n))),
  );
  return runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
