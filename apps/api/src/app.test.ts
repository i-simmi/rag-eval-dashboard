import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Target, TargetAnswer } from "@rag-eval/core";
import { createApp } from "./app.ts";
import { loadApiConfig, type ApiConfig } from "./config.ts";
import { createRunService } from "./run-service.ts";

const ALLOWED = "http://fake-target.test";

const answer: TargetAnswer = {
  answer: "Refunds are allowed within 14 days.",
  citations: [{ id: "returns-policy#refund-window", title: "t", url: "/", snippet: "14 days" }],
  refused: false,
  handoff: false,
  usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
  provider: "offline",
  model: "fake",
};

const fastTarget: Target = { name: "fake", ask: async () => answer };

/** A target that waits until `release` is called, so a test can hold a run open. */
function heldTarget(): { target: Target; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { target: { name: "held", ask: async () => (await gate, answer) }, release };
}

describe("dashboard API", () => {
  let runsDir: string;
  let config: ApiConfig;

  const build = (target: Target = fastTarget) => {
    const service = createRunService({ config, createTarget: () => target });
    const app = createApp({ config, service, logger: pino({ enabled: false }), clientAddress: () => "test-client" });
    return { app, service };
  };

  beforeEach(async () => {
    runsDir = await mkdtemp(join(tmpdir(), "rag-api-"));
    config = loadApiConfig({
      RUNS_DIR: runsDir,
      DATASETS_DIR: "datasets",
      ALLOWED_TARGETS: ALLOWED,
      RUN_RATE_LIMIT_PER_HOUR: "5",
    });
  });

  afterEach(async () => {
    await rm(runsDir, { recursive: true, force: true });
  });

  it("answers the health check with security headers", async () => {
    const { app } = build();
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("lists an empty store as no runs", async () => {
    const { app } = build();
    expect(await (await app.request("/api/runs")).json()).toEqual({ runs: [] });
  });

  it("lists the bundled datasets with their case counts", async () => {
    const { app } = build();
    const body = (await (await app.request("/api/datasets")).json()) as { datasets: { file: string; caseCount: number }[] };
    expect(body.datasets.find((d) => d.file === "bike-shop.json")?.caseCount).toBeGreaterThan(20);
  });

  it("refuses a target that is not on the allowlist", async () => {
    const { app } = build();
    const res = await app.request("/api/runs", post({ target: "http://elsewhere.test", dataset: "bike-shop.json", label: "x" }));
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: string }).toMatchObject({ error: "target_not_allowed" });
  });

  it("refuses a dataset name that is not a plain file name", async () => {
    const { app } = build();
    for (const dataset of ["../secrets.json", "bike-shop.txt", "/etc/passwd"]) {
      const res = await app.request("/api/runs", post({ target: ALLOWED, dataset, label: "x" }));
      expect(res.status, dataset).toBe(400);
    }
  });

  it("refuses a body that is not valid JSON", async () => {
    const { app } = build();
    const res = await app.request("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    expect(res.status).toBe(400);
  });

  it("streams progress and a final event, then stores the run", async () => {
    const { app } = build();
    const res = await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "dash" }));
    const text = await res.text();
    expect(text).toContain("event: started");
    expect(text).toContain("event: progress");
    expect(text).toContain("event: done");
    const list = (await (await app.request("/api/runs")).json()) as { runs: { label: string }[] };
    expect(list.runs.map((r) => r.label)).toEqual(["dash"]);
  });

  it("returns a stored run, and 404 for one that does not exist", async () => {
    const { app } = build();
    await (await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "one" }))).text();
    const [{ id }] = ((await (await app.request("/api/runs")).json()) as { runs: { id: string }[] }).runs as [{ id: string }];
    expect((await app.request(`/api/runs/${id}`)).status).toBe(200);
    expect((await app.request("/api/runs/missing-run")).status).toBe(404);
    expect((await app.request("/api/runs/..%2Fsecret")).status).toBe(400);
  });

  it("compares two stored runs", async () => {
    const { app } = build();
    await (await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "a" }))).text();
    await (await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "b" }))).text();
    const runs = ((await (await app.request("/api/runs")).json()) as { runs: { id: string }[] }).runs;
    const res = await app.request(`/api/compare?a=${runs[0]!.id}&b=${runs[1]!.id}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { verdict: string }).verdict).toBe("no clear change");
  });

  it("refuses a second run while one is still in progress", async () => {
    const held = heldTarget();
    const { app, service } = build(held.target);
    const first = app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "slow" }));
    await waitUntil(() => service.isBusy());
    const second = await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "fast" }));
    expect(second.status).toBe(409);
    held.release();
    expect((await first).status).toBe(200);
    await (await first).text();
  });

  it("limits how many runs one client can start per hour", async () => {
    config = loadApiConfig({ RUNS_DIR: runsDir, DATASETS_DIR: "datasets", ALLOWED_TARGETS: ALLOWED, RUN_RATE_LIMIT_PER_HOUR: "1" });
    const { app } = build();
    await (await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "one" }))).text();
    const second = await app.request("/api/runs", post({ target: ALLOWED, dataset: "bike-shop.json", label: "two" }));
    expect(second.status).toBe(429);
  });

  it("returns a generic message, not a stack, for an unknown route", async () => {
    const { app } = build();
    const res = await app.request("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("at ");
  });
});

function post(body: unknown): RequestInit {
  return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

async function waitUntil(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("condition was never met");
}
