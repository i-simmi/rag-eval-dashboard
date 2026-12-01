import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { DatasetError, RunStoreError } from "@rag-eval/core";
import { compareCommand, gateCommand, listCommand, runCommand } from "./commands.ts";
import { loadCliConfig } from "./config.ts";

const USAGE = `usage:
  pnpm eval run --target <url> --dataset <file> --label <name> [--judge] [--repeat N]
                [--concurrency N] [--timeout-ms N] [--budget USD] [--target-commit SHA]
  pnpm eval compare <before-run-id> <after-run-id>
  pnpm eval gate [--run <id>] [--min-pass-rate 0.85] [--max-regressions 0|none]
  pnpm eval list`;

/** Thrown for bad command lines; reported with the usage text and exit code 2. */
class UsageError extends Error {}

function integer(name: string, raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new UsageError(`--${name} must be an integer of at least ${min}`);
  return n;
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new UsageError(`--${name} is required`);
  return value;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (existsSync(".env")) process.loadEnvFile(".env");
  const config = loadCliConfig(process.env);

  switch (command) {
    case "run": {
      const { values } = parseArgs({
        args: rest,
        strict: true,
        options: {
          target: { type: "string" },
          dataset: { type: "string" },
          label: { type: "string" },
          judge: { type: "boolean", default: false },
          repeat: { type: "string" },
          concurrency: { type: "string" },
          "timeout-ms": { type: "string" },
          budget: { type: "string" },
          "target-commit": { type: "string" },
        },
      });
      const budget = values.budget === undefined ? null : Number(values.budget);
      if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
        throw new UsageError("--budget must be a positive number of dollars");
      }
      return runCommand(
        {
          target: required("target", values.target),
          dataset: required("dataset", values.dataset),
          label: required("label", values.label),
          judge: values.judge,
          repeat: integer("repeat", values.repeat, 1, 1),
          concurrency: integer("concurrency", values.concurrency, 4, 1),
          timeoutMs: integer("timeout-ms", values["timeout-ms"], 30_000, 100),
          budgetUsd: budget,
          ...(values["target-commit"] ? { targetCommit: values["target-commit"] } : {}),
        },
        config,
      );
    }
    case "compare": {
      const { positionals } = parseArgs({ args: rest, strict: true, allowPositionals: true, options: {} });
      if (positionals.length !== 2) throw new UsageError("compare needs two run ids");
      return compareCommand(positionals[0]!, positionals[1]!, config);
    }
    case "gate": {
      const { values } = parseArgs({
        args: rest,
        strict: true,
        options: {
          "min-pass-rate": { type: "string", default: "0.85" },
          "max-regressions": { type: "string", default: "0" },
          run: { type: "string" },
        },
      });
      const minPassRate = Number(values["min-pass-rate"]);
      if (!(minPassRate >= 0 && minPassRate <= 1)) throw new UsageError("--min-pass-rate must be between 0 and 1");
      const maxRegressions =
        values["max-regressions"] === "none" ? null : integer("max-regressions", values["max-regressions"], 0, 0);
      return gateCommand({ minPassRate, maxRegressions, runId: values.run }, config);
    }
    case "list":
      return listCommand(config);
    default:
      throw new UsageError(`unknown command "${command}"`);
  }
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    const expected = err instanceof UsageError || err instanceof DatasetError || err instanceof RunStoreError;
    console.error(expected ? (err as Error).message : err);
    if (err instanceof UsageError) console.error(`\n${USAGE}`);
    process.exitCode = err instanceof UsageError ? 2 : 1;
  });
