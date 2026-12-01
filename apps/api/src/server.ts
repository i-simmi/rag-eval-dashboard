import { serve } from "@hono/node-server";
import pino from "pino";
import { createApp } from "./app.ts";
import { loadApiConfig } from "./config.ts";
import { createRunService } from "./run-service.ts";

const logger = pino({ name: "api", level: process.env.LOG_LEVEL ?? "info" });

let config;
try {
  config = loadApiConfig(process.env);
} catch (err) {
  logger.fatal({ err }, (err as Error).message);
  process.exit(1);
}

const service = createRunService({ config });
const app = createApp({ config, service, logger });

const server = serve({ fetch: app.fetch, port: config.API_PORT }, (info) => {
  logger.info({ port: info.port, runsDir: config.RUNS_DIR, judge: Boolean(config.ANTHROPIC_API_KEY) }, "api listening");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "shutting down; letting an active run finish");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
