import { serve } from "@hono/node-server";
import pino from "pino";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const logger = pino({ name: "mock-target" }, pino.destination(1));

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  logger.fatal({ err }, (err as Error).message);
  process.exit(1);
}

const server = serve({ fetch: createApp({ version: config.MOCK_VERSION, logger }).fetch, port: config.MOCK_PORT }, (info) => {
  logger.info({ port: info.port, version: config.MOCK_VERSION }, "mock target listening");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "shutting down");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
