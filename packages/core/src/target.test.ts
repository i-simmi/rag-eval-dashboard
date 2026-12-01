import { describe, expect, it } from "vitest";
import {
  createHttpTarget,
  TargetProtocolError,
  TargetUnavailableError,
} from "./target.ts";

const validReply = {
  answer: "Refunds are allowed within 14 days.",
  citations: [{ id: "returns-policy#refund-window", title: "Returns", url: "/returns", snippet: "14 days" }],
  refused: false,
  handoff: false,
  usage: { inputTokens: 120, outputTokens: 30, costUsd: 0.00003 },
  provider: "offline",
  model: "mock-v2",
};

/** A fetch stand-in that records the request and returns the given response. */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return respond();
  }) as typeof fetch;
  return { fetchImpl, requests };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("createHttpTarget", () => {
  it("posts the contract body to /api/chat and returns the validated reply", async () => {
    const { fetchImpl, requests } = fakeFetch(() => json(validReply));
    const target = createHttpTarget({ baseUrl: "http://localhost:8787/", fetch: fetchImpl });
    const out = await target.ask({ question: "How long?", sessionId: "s1" });
    expect(out.answer).toContain("14 days");
    expect(requests[0]!.url).toBe("http://localhost:8787/api/chat");
    expect(requests[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      question: "How long?",
      sessionId: "s1",
      stream: false,
    });
  });

  it("omits sessionId when none is given", async () => {
    const { fetchImpl, requests } = fakeFetch(() => json(validReply));
    await createHttpTarget({ baseUrl: "http://t", fetch: fetchImpl }).ask({ question: "q" });
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({ question: "q", stream: false });
  });

  it("treats a connection failure as retryable", async () => {
    const { fetchImpl } = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    await expect(createHttpTarget({ baseUrl: "http://t", fetch: fetchImpl }).ask({ question: "q" })).rejects.toBeInstanceOf(
      TargetUnavailableError,
    );
  });

  it("treats 429 and 5xx as retryable", async () => {
    for (const status of [429, 503]) {
      const { fetchImpl } = fakeFetch(() => new Response("busy", { status }));
      await expect(createHttpTarget({ baseUrl: "http://t", fetch: fetchImpl }).ask({ question: "q" })).rejects.toBeInstanceOf(
        TargetUnavailableError,
      );
    }
  });

  it("treats other HTTP errors as protocol errors, not retryable", async () => {
    const { fetchImpl } = fakeFetch(() => new Response("nope", { status: 404 }));
    await expect(createHttpTarget({ baseUrl: "http://t", fetch: fetchImpl }).ask({ question: "q" })).rejects.toBeInstanceOf(
      TargetProtocolError,
    );
  });

  it("rejects a reply that is not JSON or does not match the contract", async () => {
    const notJson = fakeFetch(() => new Response("<html>", { status: 200 }));
    await expect(createHttpTarget({ baseUrl: "http://t", fetch: notJson.fetchImpl }).ask({ question: "q" })).rejects.toThrow(
      /not JSON/,
    );
    const wrongShape = fakeFetch(() => json({ answer: "x" }));
    await expect(createHttpTarget({ baseUrl: "http://t", fetch: wrongShape.fetchImpl }).ask({ question: "q" })).rejects.toThrow(
      /does not match the contract/,
    );
  });

  it("uses the host as the default name", () => {
    expect(createHttpTarget({ baseUrl: "http://localhost:8787" }).name).toBe("localhost:8787");
  });
});
