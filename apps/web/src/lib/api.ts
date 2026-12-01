import type { CaseChange, CaseResult, Comparison, RunRecord } from "@rag-eval/core";

export type { CaseChange, CaseResult, Comparison, RunRecord };

export type RunSummary = Omit<RunRecord, "results">;

export interface DatasetInfo {
  file: string;
  name: string;
  caseCount: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { accept: "application/json" } });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
    throw new ApiError(res.status, body.message ?? body.error ?? `request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  runs: () => getJson<{ runs: RunSummary[] }>("/api/runs").then((b) => b.runs),
  run: (id: string) => getJson<RunRecord>(`/api/runs/${encodeURIComponent(id)}`),
  compare: (a: string, b: string) =>
    getJson<Comparison>(`/api/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  datasets: () => getJson<{ datasets: DatasetInfo[] }>("/api/datasets").then((b) => b.datasets),
};

export interface StartRunRequest {
  target: string;
  dataset: string;
  label: string;
  judge: boolean;
  repeat: number;
}

export type StreamEvent =
  | { type: "started" }
  | { type: "progress"; done: number; total: number; caseId: string; passed: boolean | null }
  | { type: "done"; id: string; status: string; passRate: number | null }
  | { type: "error"; message: string };

/** Starts a run and reads its Server-Sent Events until the stream ends. */
export async function startRun(request: StartRunRequest, onEvent: (event: StreamEvent) => void): Promise<void> {
  const res = await fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(request),
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ApiError(res.status, body.message ?? `could not start the run (${res.status})`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const parsed = parseFrame(frame);
      if (parsed) onEvent(parsed);
    }
  }
}

/** Turns one SSE frame ("event: x" and "data: {...}" lines) into a typed event. */
export function parseFrame(frame: string): StreamEvent | null {
  let event = "";
  let data = "";
  for (const line of frame.split("\n")) {
    if (line.startsWith("event: ")) event = line.slice(7);
    if (line.startsWith("data: ")) data += line.slice(6);
  }
  if (!event) return null;
  const json = data ? (JSON.parse(data) as Record<string, unknown>) : {};
  switch (event) {
    case "started":
      return { type: "started" };
    case "progress":
      return {
        type: "progress",
        done: Number(json.done),
        total: Number(json.total),
        caseId: String(json.caseId),
        passed: (json.passed as boolean | null) ?? null,
      };
    case "done":
      return {
        type: "done",
        id: String(json.id),
        status: String(json.status),
        passRate: (json.passRate as number | null) ?? null,
      };
    case "error":
      return { type: "error", message: String(json.message) };
    default:
      return null;
  }
}
