import type { CaseChange, Comparison } from "../lib/api.ts";
import { pct } from "../lib/format.ts";

const VERDICT_TEXT: Record<Comparison["verdict"], string> = {
  improved: "The pass rate went up by more than chance would explain.",
  regressed: "The pass rate went down by more than chance would explain.",
  "no clear change": "The difference is within what chance could produce on this many cases.",
  "nothing to compare": "The two runs share no cases.",
};

function ChangeList({ title, changes, empty }: { title: string; changes: CaseChange[]; empty: string }) {
  return (
    <section>
      <h2>
        {title} ({changes.length})
      </h2>
      {changes.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul>
          {changes.map((c) => (
            <li key={c.caseId}>
              <code>{c.caseId}</code> <span className="muted">{c.tags.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Two runs side by side: the verdict, the chance-adjusted interval, regressions, fixes and metric deltas. */
export function CompareView({ comparison: c }: { comparison: Comparison }) {
  const interval = c.interval
    ? `${(c.interval.low * 100).toFixed(1)} to ${(c.interval.high * 100).toFixed(1)} points`
    : "not available";
  return (
    <div>
      <h2>
        {c.before.label} to {c.after.label}: {c.verdict}
      </h2>
      <p>{VERDICT_TEXT[c.verdict]}</p>
      <div className="cards">
        <div className="card">
          <div className="muted">Pass rate {c.before.label}</div>
          <div className="value">{pct(c.passRateBefore)}</div>
        </div>
        <div className="card">
          <div className="muted">Pass rate {c.after.label}</div>
          <div className="value">{pct(c.passRateAfter)}</div>
        </div>
        <div className="card">
          <div className="muted">95% range of the change</div>
          <div className="value">{interval}</div>
        </div>
        <div className="card">
          <div className="muted">Shared cases</div>
          <div className="value">{c.pairedCases}</div>
        </div>
      </div>
      <div className="cards" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <ChangeList title="Regressions" changes={c.regressions} empty="No case that passed before fails now." />
        <ChangeList title="Fixes" changes={c.fixes} empty="No case that failed before passes now." />
      </div>
      {(c.onlyBefore.length > 0 || c.onlyAfter.length > 0) && (
        <p className="muted">
          Only in {c.before.label}: {c.onlyBefore.join(", ") || "none"}. Only in {c.after.label}:{" "}
          {c.onlyAfter.join(", ") || "none"}.
        </p>
      )}
      <h2>Metrics</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">{c.before.label}</th>
              <th className="num">{c.after.label}</th>
              <th className="num">Change</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(c.metrics).map(([name, m]) => (
              <tr key={name}>
                <td>{name}</td>
                <td className="num">{pct(m.before)}</td>
                <td className="num">{pct(m.after)}</td>
                <td className="num">
                  {m.delta === null ? "-" : `${m.delta >= 0 ? "+" : ""}${(m.delta * 100).toFixed(1)} pts`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
