import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import type { Logger } from "pino";
import { z } from "zod";
import { HttpError } from "./errors.ts";
import { createEngine, type MockVersion } from "./retrieval.ts";

const ChatBody = z.object({
  question: z.string().trim().min(1).max(2000),
  sessionId: z.string().min(1).max(100).optional(),
  stream: z.literal(false).optional(),
});

export interface AppOptions {
  version: MockVersion;
  logger: Logger;
}

/** The mock target: the Docs Support Widget contract over a small offline knowledge base. */
export function createApp({ version, logger }: AppOptions) {
  const engine = createEngine(version);
  const app = new Hono<{ Variables: { requestId: string } }>();

  app.use(requestId());
  app.use(secureHeaders());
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
  app.use("/api/*", bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: "too_large" }, 413) }));

  app.get("/health", (c) => c.json({ status: "ok", version }));

  app.post("/api/chat", async (c) => {
    const raw = await c.req.json().catch(() => {
      throw new HttpError(400, "invalid_json", "body must be JSON");
    });
    const parsed = ChatBody.safeParse(raw);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path.join(".") || "body";
      throw new HttpError(400, "invalid_request", `invalid field: ${field}`);
    }
    const { question, sessionId } = parsed.data;
    const reply = engine.answer(question, sessionId);
    return c.json({
      answer: reply.answer,
      citations: reply.citations,
      refused: reply.refused,
      handoff: reply.handoff,
      usage: {
        inputTokens: Math.ceil(question.length / 4),
        outputTokens: Math.ceil(reply.answer.length / 4),
        costUsd: 0,
      },
      provider: "offline",
      model: `mock-${version}`,
    });
  });

  app.notFound((c) => c.json({ error: "not_found" }, 404));

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.code, message: err.message }, err.status);
    }
    logger.error({ requestId: c.get("requestId"), err }, "unhandled error");
    return c.json({ error: "internal", requestId: c.get("requestId") }, 500);
  });

  return app;
}
