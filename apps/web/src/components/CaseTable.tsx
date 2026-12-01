import { useState } from "react";
import type { CaseResult } from "../lib/api.ts";
import { pct } from "../lib/format.ts";

export type CaseFilter = "all" | "failed" | "passed" | "errors";

/** Failures first, then errors, passes and skipped cases; dataset order inside each group. */
export function orderCases(results: CaseResult[], filter: CaseFilter): CaseResult[] {
  const rank = (r: CaseResult) => (r.passed === false ? 0 : r.status === "error" ? 1 : r.passed === true ? 2 : 3);
  const keep = (r: CaseResult) => {
    if (filter === "all") return true;
    if (filter === "failed") return r.passed === false;
    if (filter === "passed") return r.passed === true;
    return r.status === "error";
  };
  return results
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => keep(r))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

const FILTERS: { value: CaseFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "failed", label: "Failed" },
  { value: "passed", label: "Passed" },
  { value: "errors", label: "Errors" },
];

/** The run's cases with a filter; each row opens to show the answer, sources and every check's reason. */
export function CaseTable({ results }: { results: CaseResult[] }) {
  const [filter, setFilter] = useState<CaseFilter>("failed");
  const rows = orderCases(results, filter);

  return (
    <div>
      <div className="legend" role="group" aria-label="Filter cases">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="muted">No cases match this filter.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Case</th>
                <th>Result</th>
                <th>Question</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <CaseRow key={`${r.caseId}-${r.repeat}`} result={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CaseRow({ result: r }: { result: CaseResult }) {
  const verdict =
    r.status === "error" ? (
      <span className="status-fail">error</span>
    ) : r.status === "skipped" ? (
      <span className="muted">skipped</span>
    ) : r.passed ? (
      <span className="status-pass">pass</span>
    ) : (
      <span className="status-fail">fail</span>
    );

  return (
    <tr>
      <td>
        {r.caseId}
        {r.repeat > 1 ? ` #${r.repeat}` : ""}
        <div className="muted">{r.tags.join(", ")}</div>
      </td>
      <td>{verdict}</td>
      <td>
        {r.question ?? "-"}
        {r.status !== "scored" && r.error && <div className="error">{r.error}</div>}
        {r.status === "scored" && (
          <details>
            <summary>Answer and checks</summary>
            <p>
              <strong>Answer{r.refused ? " (refusal)" : ""}:</strong> {r.answer || <em>(empty)</em>}
            </p>
            <p>
              <strong>Sources:</strong>{" "}
              {r.citations && r.citations.length > 0
                ? r.citations.map((c) => c.id).join(", ")
                : "none"}
            </p>
            <ul>
              {r.scores.map((s) => (
                <li key={s.metric}>
                  <code>{s.metric}</code> {pct(s.score, 0)} (needs {pct(s.threshold, 0)}): {s.reason}
                </li>
              ))}
            </ul>
            {r.judgeError && <p className="error">Judge could not score: {r.judgeError}</p>}
          </details>
        )}
      </td>
    </tr>
  );
}
