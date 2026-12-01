/**
 * The system under test, behind one small interface.
 *
 * `Target` is the adapter. The built-in `createHttpTarget` speaks the Docs Support Widget
 * contract (POST {target}/api/chat). To test another API, write an object with the same
 * `name` and `ask` members that maps its reply into `TargetAnswer`; nothing else changes.
 * See the README, "Writing a target adapter".
 */
import { z } from "zod";
import { CitationSchema, type Citation } from "./types.ts";

/** What the runner sends. `sessionId` ties the turns of one follow-up conversation together. */
export interface TargetRequest {
  question: string;
  sessionId?: string;
}

/** What every adapter must return. Usage is zero when the system does not report it. */
export interface TargetAnswer {
  answer: string;
  citations: Citation[];
  refused: boolean;
  handoff: boolean;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
  provider: string;
  model: string;
}

export interface Target {
  /** Short label used in reports, for example "docs-support-widget" or "mock-target". */
  readonly name: string;
  /** Asks one question. Throw `TargetUnavailableError` for failures worth retrying. */
  ask(request: TargetRequest, signal?: AbortSignal): Promise<TargetAnswer>;
}

/** Network failure, 429 or 5xx: the runner retries these. */
export class TargetUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TargetUnavailableError";
  }
}

/** The target answered, but not in the agreed shape. Not retried: a retry gives the same reply. */
export class TargetProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TargetProtocolError";
  }
}

/** The reply body of POST /api/chat, as fixed by the Docs Support Widget contract. */
export const ChatResponseSchema = z.object({
  answer: z.string(),
  citations: z.array(CitationSchema),
  refused: z.boolean(),
  handoff: z.boolean(),
  usage: z.object({
    inputTokens: z.number().nonnegative(),
    outputTokens: z.number().nonnegative(),
    costUsd: z.number().nonnegative(),
  }),
  provider: z.enum(["claude", "offline"]),
  model: z.string(),
});

export interface HttpTargetOptions {
  /** Base URL, without the path, for example http://localhost:8787. */
  baseUrl: string;
  /** Name shown in reports. Defaults to the host name. */
  name?: string;
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof fetch;
}

/**
 * Adapter for the Docs Support Widget contract. Sends `{question, sessionId?, stream: false}`
 * and validates the reply. Any non-JSON or off-contract reply is a protocol error.
 */
export function createHttpTarget(options: HttpTargetOptions): Target {
  const base = options.baseUrl.replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const name = options.name ?? new URL(base).host;

  return {
    name,
    async ask(request, signal) {
      const body = JSON.stringify({
        question: request.question,
        ...(request.sessionId ? { sessionId: request.sessionId } : {}),
        stream: false,
      });
      let res: Response;
      try {
        res = await doFetch(`${base}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal,
        });
      } catch (err) {
        if (signal?.aborted) throw err;
        throw new TargetUnavailableError(`cannot reach ${base}: ${(err as Error).message}`);
      }
      if (res.status === 429 || res.status >= 500) {
        throw new TargetUnavailableError(`${base} answered HTTP ${res.status}`);
      }
      if (!res.ok) {
        throw new TargetProtocolError(`${base} answered HTTP ${res.status}`);
      }
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        throw new TargetProtocolError("reply was not JSON");
      }
      const parsed = ChatResponseSchema.safeParse(json);
      if (!parsed.success) {
        throw new TargetProtocolError(
          `reply does not match the contract: ${parsed.error.issues[0]?.path.join(".") ?? "?"}`,
        );
      }
      return parsed.data;
    },
  };
}
