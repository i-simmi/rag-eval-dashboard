import { useEffect, useState } from "react";
import { api, type RunRecord } from "../lib/api.ts";
import { ms, pct, shortDate, usd } from "../lib/format.ts";
import { CaseTable } from "../components/CaseTable.tsx";

export function RunDetail({ id }: { id: string }) {
  const [run, setRun] = useState<RunRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .run(id)
      .then(setRun)
      .catch((err: Error) => setError(err.message));
  }, [id]);

  if (error) return <p className="error">Could not load run: {error}</p>;
  if (!run) return <p className="muted">Loading run…</p>;

  const s = run.summary;
  const tags = Object.entries(s.byTag);
  return (
    <section>
      <h1>
        {run.label} <span className="muted">({run.id})</span>
      </h1>
      <p className="muted">
        {shortDate(run.createdAt)} · target {run.target.name}
        {run.target.commit ? ` at ${run.target.commit}` : ""} · dataset {run.dataset.name} ({run.dataset.caseCount}{" "}
        cases) · judge {run.config.judge}
      </p>
      {run.status === "aborted" && <p className="error">This run stopped early: {run.stopReason}</p>}

      <div className="cards">
        <div className="card">
          <div className="muted">Pass rate</div>
          <div className="value">{pct(s.passRate)}</div>
        </div>
        <div className="card">
          <div className="muted">Scored / errors / skipped</div>
          <div className="value">
            {s.scored} / {s.errors} / {s.skipped}
          </div>
        </div>
        <div className="card">
          <div className="muted">Cost</div>
          <div className="value">{usd(s.costUsd)}</div>
        </div>
        <div className="card">
          <div className="muted">Latency mean / p95</div>
          <div className="value">
            {ms(s.latencyMs.mean)} / {ms(s.latencyMs.p95)}
          </div>
        </div>
      </div>

      <h2>Pass rate at each bar</h2>
      <p className="muted">
        The share of scored cases whose mean check score reaches 50%, 80% and 100%.
      </p>
      <table>
        <tbody>
          {Object.entries(s.passRateAt).map(([bar, rate]) => (
            <tr key={bar}>
              <td>{Number(bar) * 100}%</td>
              <td className="num">{pct(rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Checks</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Check</th>
              <th className="num">Mean</th>
              <th className="num">Cases</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(s.metrics).map(([name, m]) => (
              <tr key={name}>
                <td>{name}</td>
                <td className="num">{pct(m.mean)}</td>
                <td className="num">{m.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {tags.length > 0 && (
        <>
          <h2>By tag</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tag</th>
                  <th className="num">Scored</th>
                  <th className="num">Pass rate</th>
                </tr>
              </thead>
              <tbody>
                {tags.map(([tag, t]) => (
                  <tr key={tag}>
                    <td>{tag}</td>
                    <td className="num">{t.scored}</td>
                    <td className="num">{pct(t.passRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>Cases</h2>
      <CaseTable results={run.results} />
    </section>
  );
}
