import { useEffect, useState, type FormEvent } from "react";
import { api, startRun, type DatasetInfo, type StreamEvent } from "../lib/api.ts";

type Phase = { kind: "idle" } | { kind: "running"; done: number; total: number } | { kind: "done"; id: string } | { kind: "error"; message: string };

/** Starts a run on the API and follows its progress until the run is stored. */
export function StartRun() {
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [target, setTarget] = useState("http://localhost:8787");
  const [dataset, setDataset] = useState("");
  const [label, setLabel] = useState("");
  const [judge, setJudge] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  useEffect(() => {
    api
      .datasets()
      .then((list) => {
        setDatasets(list);
        setDataset((current) => current || list[0]?.file || "");
      })
      .catch((err: Error) => setPhase({ kind: "error", message: err.message }));
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPhase({ kind: "running", done: 0, total: 0 });
    const onEvent = (e: StreamEvent) => {
      if (e.type === "progress") setPhase({ kind: "running", done: e.done, total: e.total });
      if (e.type === "done") setPhase({ kind: "done", id: e.id });
      if (e.type === "error") setPhase({ kind: "error", message: e.message });
    };
    try {
      await startRun({ target, dataset, label, judge, repeat }, onEvent);
    } catch (err) {
      setPhase({ kind: "error", message: (err as Error).message });
    }
  }

  const running = phase.kind === "running";
  return (
    <section>
      <h1>Start a run</h1>
      <p className="muted">
        The run calls the target once per case, scores every answer and saves the result. The server only calls
        targets on its allowlist, and it starts at most a few runs an hour per address.
      </p>
      <form onSubmit={onSubmit}>
        <div className="form-row">
          <label>
            Target URL
            <input value={target} onChange={(e) => setTarget(e.target.value)} type="url" required />
          </label>
        </div>
        <div className="form-row">
          <label>
            Dataset
            <select value={dataset} onChange={(e) => setDataset(e.target.value)} required>
              {datasets.map((d) => (
                <option key={d.file} value={d.file}>
                  {d.name} ({d.caseCount} cases)
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Label
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required placeholder="v2 with better retrieval" />
          </label>
        </div>
        <div className="form-row">
          <label>
            Repeats (to measure flakiness)
            <input type="number" min={1} max={5} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))} />
          </label>
        </div>
        <div className="form-row">
          <label>
            <input type="checkbox" checked={judge} onChange={(e) => setJudge(e.target.checked)} /> Use the LLM judge
            (needs the server to have an API key; otherwise the offline heuristic is used)
          </label>
        </div>
        <button type="submit" disabled={running || !dataset || !label}>
          {running ? "Running…" : "Start run"}
        </button>
      </form>

      {phase.kind === "running" && (
        <div aria-live="polite" style={{ marginTop: 16, maxWidth: 480 }}>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={phase.total} aria-valuenow={phase.done}>
            <div style={{ width: phase.total ? `${(phase.done / phase.total) * 100}%` : "0%" }} />
          </div>
          <p className="muted">
            {phase.total ? `${phase.done} of ${phase.total} cases done` : "Starting…"}
          </p>
        </div>
      )}
      {phase.kind === "done" && (
        <p>
          Run stored. <a href={`#/runs/${encodeURIComponent(phase.id)}`}>Open the run</a>
        </p>
      )}
      {phase.kind === "error" && <p className="error">{phase.message}</p>}
    </section>
  );
}
