import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { DatasetError, loadDataset, RunStoreError, type CaseResult, type RunRecord } from "@rag-eval/core";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import type { Logger } from "pino";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { ApiConfig } from "./config.ts";
import { HttpError } from "./errors.ts";
import { HourlyLimiter } from "./rate-limit.ts";
import type { RunService } from "./run-service.ts";

const RUN_ID = /^[a-z0-9][a-z0-9._-]{0,120}$/;
const DATASET_FILE = /^[a-z0-9][a-z0-9-]*\.(json|ya?ml)$/;

const StartBody = z.object({
  target: z.url(),
  dataset: z.string().regex(DATASET_FILE, "use a dataset file name from the datasets folder"),
  label: z.string().trim().min(1).max(60),
  judge: z.boolean().default(false),
  repeat: z.number().int().min(1).max(5).default(1),
});

export interface AppDeps {
  config: ApiConfig;
  service: RunService;
  logger: Logger;
  /** The caller's address for rate limiting. Tests replace it; the server reads the socket. */
  clientAddress?: (c: Context) => string;
}

const socketAddress = (c: Context): string => getConnInfo(c).remote.address ?? "unknown";

type Env = { Variables: { requestId: string } };

/** Stored runs without their per-case results: the list page does not need them. */
function summarise(run: RunRecord) {
  return {
    id: run.id,
    label: run.label,
    createdAt: run.createdAt,
    status: run.status,
    stopReason: run.stopReason,
    target: run.target,
    dataset: run.dataset,
    config: run.config,
    summary: run.summary,
  };
}

export function createApp({ config, service, logger, clientAddress = socketAddress }: AppDeps) {
  const app = new Hono<Env>();
  const limiter = new HourlyLimiter(config.RUN_RATE_LIMIT_PER_HOUR);
  const allowedTargets = new Set(config.ALLOWED_TARGETS.map((u) => u.replace(/\/+$/, "")));

  app.use(requestId());
  app.use(secureHeaders());
  app.use(
    "/api/*",
    cors({ origin: config.CORS_ORIGINS, allowMethods: ["GET", "POST"], allowHeaders: ["content-type"] }),
  );
  app.use(async (c, next) => {
    const started = performance.now();
    await next();
    logger.info({
      requestId: c.get("requestId"),
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Math.round(performance.now() - started),
    });
  });
  app.use("/api/runs", bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: "too_large" }, 413) }));

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.get("/api/runs", async (c) => {
    const runs = await service.list();
    return c.json({ runs: runs.map(summarise) });
  });

  app.get("/api/runs/:id", async (c) => {
    const id = c.req.param("id");
    if (!RUN_ID.test(id)) throw new HttpError(400, "invalid_id", "not a valid run id");
    return c.json(await service.get(id));
  });

  app.get("/api/compare", async (c) => {
    const parsed = z
      .object({ a: z.string().regex(RUN_ID), b: z.string().regex(RUN_ID) })
      .safeParse({ a: c.req.query("a"), b: c.req.query("b") });
    if (!parsed.success) throw new HttpError(400, "invalid_request", "give two run ids as ?a= and ?b=");
    return c.json(await service.compare(parsed.data.a, parsed.data.b));
  });

  app.get("/api/datasets", async (c) => {
    const names = (await readdir(config.DATASETS_DIR)).filter((n) => DATASET_FILE.test(n));
    const datasets = await Promise.all(
      names.map(async (file) => {
        const loaded = await loadDataset(join(config.DATASETS_DIR, file));
        return { file, name: loaded.dataset.name, caseCount: loaded.dataset.cases.length, hash: loaded.hash };
      }),
    );
    return c.json({ datasets });
  });

  app.post("/api/runs", async (c) => {
    const raw = await c.req.json().catch(() => {
      throw new HttpError(400, "invalid_json", "body must be JSON");
    });
    const parsed = StartBody.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new HttpError(400, "invalid_request", `${issue?.path.join(".") || "body"}: ${issue?.message}`);
    }
    const input = parsed.data;
    if (!allowedTargets.has(input.target.replace(/\/+$/, ""))) {
      throw new HttpError(400, "target_not_allowed", "that target is not in ALLOWED_TARGETS");
    }
    const ip = clientAddress(c);
    if (!limiter.allow(ip)) {
      throw new HttpError(429, "rate_limited", `at most ${config.RUN_RATE_LIMIT_PER_HOUR} runs per hour from one address`);
    }
    if (service.isBusy()) throw new HttpError(409, "busy", "another run is in progress; wait for it to finish");

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "started", data: JSON.stringify({ label: input.label }) });
      try {
        const record = await service.start(input, {
          onProgress: (done, total, result: CaseResult) => {
            void stream.writeSSE({
              event: "progress",
              data: JSON.stringify({ done, total, caseId: result.caseId, status: result.status, passed: result.passed }),
            });
          },
        });
        await stream.writeSSE({
          event: "done",
          data: JSON.stringify({ id: record.id, status: record.status, passRate: record.summary.passRate, costUsd: record.summary.costUsd }),
        });
      } catch (err) {
        logger.error({ requestId: c.get("requestId"), err }, "run failed");
        await stream.writeSSE({ event: "error", data: JSON.stringify({ message: publicMessage(err) }) });
      }
    });
  });

  if (config.WEB_DIST_DIR) {
    app.use("/*", serveStatic({ root: config.WEB_DIST_DIR }));
    app.get("*", serveStatic({ root: config.WEB_DIST_DIR, path: "index.html" }));
  }

  app.notFound((c) => c.json({ error: "not_found" }, 404));

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status);
    if (err instanceof DatasetError) return c.json({ error: "invalid_dataset", message: err.message }, 400);
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return c.json({ error: "not_found" }, 404);
    }
    logger.error({ requestId: c.get("requestId"), err }, "unhandled error");
    return c.json({ error: "internal", requestId: c.get("requestId") }, 500);
  });

  return app;
}

/** Messages that are safe to show in the browser: our own errors, never file paths or stacks. */
function publicMessage(err: unknown): string {
  if (err instanceof HttpError || err instanceof DatasetError || err instanceof RunStoreError) return err.message;
  return "the run failed; see the server log";
}
