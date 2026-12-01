import { useEffect, useState } from "react";
import { api, type RunSummary } from "../lib/api.ts";
import { ms, pct, shortDate, usd } from "../lib/format.ts";
import { LineChart, type Series } from "../components/LineChart.tsx";

/** Runs oldest first, with one line for the pass rate and one per metric. */
function chartData(runs: RunSummary[]): { labels: string[]; series: Series[] } {
  const labels = runs.map((r) => r.label);
  const metricNames = [...new Set(runs.flatMap((r) => Object.keys(r.summary.metrics)))].sort();
  const series: Series[] = [
    { name: "pass rate", values: runs.map((r) => r.summary.passRate) },
    ...metricNames.map((name) => ({
      name,
      values: runs.map((r) => r.summary.metrics[name]?.mean ?? null),
    })),
  ];
  return { labels, series };
}

export function Dashboard() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .runs()
      .then((list) => setRuns(list))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="error">Could not load runs: {error}</p>;
  if (!runs) return <p className="muted">Loading runs…</p>;
  if (runs.length === 0) {
    return (
      <section>
        <h1>No runs yet</h1>
        <p>
          Start one from the <a href="#/start">start a run</a> page, or from the command line with{" "}
          <code>pnpm eval run --target http://localhost:8787 --dataset datasets/bike-shop.json --label v2</code>.
        </p>
      </section>
    );
  }

  const ordered = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const { labels, series } = chartData(ordered);
  return (
    <section>
      <h1>Runs over time</h1>
      <p className="muted">
        Each point is one run of the bike-shop dataset. The pass rate is the share of scored cases that passed every
        check; the lines below it are the mean of each check.
      </p>
      <LineChart title="Pass rate and metric means per run" labels={labels} series={series} />

      <h2>All runs</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Target</th>
              <th className="num">Pass rate</th>
              <th className="num">Scored</th>
              <th className="num">Errors</th>
              <th className="num">Cost</th>
              <th className="num">p95 latency</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {[...ordered].reverse().map((r) => (
              <tr key={r.id}>
                <td>
                  <a href={`#/runs/${encodeURIComponent(r.id)}`}>{r.label}</a>
                  <div className="muted">{shortDate(r.createdAt)}</div>
                </td>
                <td>{r.target.name}</td>
                <td className="num">{pct(r.summary.passRate)}</td>
                <td className="num">{r.summary.scored}</td>
                <td className="num">{r.summary.errors}</td>
                <td className="num">{usd(r.summary.costUsd)}</td>
                <td className="num">{ms(r.summary.latencyMs.p95)}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ordered.length >= 2 && (
        <p>
          <a href={`#/compare?a=${encodeURIComponent(ordered[ordered.length - 2]!.id)}&b=${encodeURIComponent(ordered[ordered.length - 1]!.id)}`}>
            Compare the last two runs
          </a>
        </p>
      )}
    </section>
  );
}
