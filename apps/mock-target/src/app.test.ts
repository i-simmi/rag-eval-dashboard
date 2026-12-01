import pino from "pino";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import type { MockVersion } from "./retrieval.ts";

const logger = pino({ enabled: false });

function appFor(version: MockVersion = "v2") {
  return createApp({ version, logger });
}

async function chat(version: MockVersion, body: unknown) {
  const res = await appFor(version).request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/chat", () => {
  it("returns the contract shape with usage and the provider name", async () => {
    const { status, json } = await chat("v2", { question: "How long is the refund window?" });
    expect(status).toBe(200);
    expect(Object.keys(json).sort()).toEqual(["answer", "citations", "handoff", "model", "provider", "refused", "usage"]);
    expect(json.provider).toBe("offline");
    expect(json.model).toBe("mock-v2");
    expect(json.usage).toMatchObject({ costUsd: 0 });
  });

  it("rejects a body that is not JSON", async () => {
    const { status, json } = await chat("v2", "{nope");
    expect(status).toBe(400);
    expect(json.error).toBe("invalid_json");
  });

  it("rejects an empty question and names the field", async () => {
    const { status, json } = await chat("v2", { question: "   " });
    expect(status).toBe(400);
    expect(json.message).toBe("invalid field: question");
  });

  it("rejects an unknown streaming flag", async () => {
    expect((await chat("v2", { question: "hi", stream: true })).status).toBe(400);
  });

  it("rejects a body over the size limit", async () => {
    const { status } = await chat("v2", { question: "x".repeat(20_000) });
    expect(status).toBe(413);
  });

  it("returns a generic 500 without leaking detail when something unexpected throws", async () => {
    const app = appFor();
    app.get("/boom", () => {
      throw new Error("secret internals");
    });
    const res = await app.request("/boom");
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret internals");
  });
});

describe("GET /health", () => {
  it("reports the version", async () => {
    const res = await appFor("v1").request("/health");
    expect(await res.json()).toEqual({ status: "ok", version: "v1" });
  });
});

describe("loadConfig", () => {
  it("defaults to v2 on port 8787", () => {
    expect(loadConfig({})).toEqual({ MOCK_VERSION: "v2", MOCK_PORT: 8787, LOG_LEVEL: "info" });
  });

  it("names the bad field when a value is invalid", () => {
    expect(() => loadConfig({ MOCK_VERSION: "v9" })).toThrow(/MOCK_VERSION/);
  });
});
