import { useEffect, useState } from "react";
import { api, type Comparison, type RunSummary } from "../lib/api.ts";
import { CompareView } from "../components/CompareView.tsx";

interface Props {
  a: string | null;
  b: string | null;
}

/** Picks two runs and shows how the second differs from the first. */
export function Compare({ a, b }: Props) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.runs().then(setRuns).catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!a || !b) return;
    api
      .compare(a, b)
      .then(setResult)
      .catch((err: Error) => setError(err.message));
  }, [a, b]);

  function choose(which: "a" | "b", id: string) {
    const next = new URLSearchParams({ a: a ?? "", b: b ?? "" });
    next.set(which, id);
    window.location.hash = `#/compare?${next.toString()}`;
  }

  if (error) return <p className="error">Could not compare: {error}</p>;
  if (!runs) return <p className="muted">Loading runs…</p>;

  return (
    <section>
      <h1>Compare two runs</h1>
      <p className="muted">The first run is the baseline; the second is the change you are checking.</p>
      <div className="form-row">
        <label>
          Baseline
          <select value={a ?? ""} onChange={(e) => choose("a", e.target.value)}>
            <option value="">Choose a run</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} · {r.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Changed
          <select value={b ?? ""} onChange={(e) => choose("b", e.target.value)}>
            <option value="">Choose a run</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} · {r.id}
              </option>
            ))}
          </select>
        </label>
      </div>
      {result && <CompareView comparison={result} />}
    </section>
  );
}
