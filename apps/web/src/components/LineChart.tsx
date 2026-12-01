import { useId, useState, type MouseEvent } from "react";
import { pct } from "../lib/format.ts";

export interface Series {
  name: string;
  /** One value per label; null where a run has no value for this series. */
  values: (number | null)[];
}

interface Props {
  title: string;
  labels: string[];
  series: Series[];
}

const WIDTH = 640;
const HEIGHT = 280;
const PAD = { left: 44, right: 16, top: 16, bottom: 44 };
const GRID = [0, 0.25, 0.5, 0.75, 1];

/**
 * Rates over runs, one line per series on a single 0-100% axis. Hover (or tab through the
 * table) to read every series at one run. The legend and the data table mean colour is never
 * the only way to tell series apart.
 */
export function LineChart({ title, labels, series }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (i: number) => PAD.left + (labels.length === 1 ? plotW / 2 : (i * plotW) / (labels.length - 1));
  const yOf = (v: number) => PAD.top + plotH * (1 - v);

  function onMove(event: MouseEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * WIDTH;
    const index = labels.length === 1 ? 0 : Math.round(((x - PAD.left) / plotW) * (labels.length - 1));
    setHover(Math.min(labels.length - 1, Math.max(0, index)));
  }

  const hoverLeft = hover === null ? 0 : (xOf(hover) / WIDTH) * 100;

  return (
    <figure>
      <div className="chart">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={titleId}>
          <title id={titleId}>{title}</title>
          {GRID.map((g) => (
            <g key={g}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={yOf(g)} y2={yOf(g)} stroke="var(--border)" />
              <text x={PAD.left - 6} y={yOf(g) + 4} textAnchor="end" fontSize="11" fill="var(--text-secondary)">
                {Math.round(g * 100)}%
              </text>
            </g>
          ))}
          {labels.map((label, i) => (
            <text
              key={`${label}-${i}`}
              x={xOf(i)}
              y={HEIGHT - PAD.bottom + 16}
              textAnchor="middle"
              fontSize="11"
              fill="var(--text-secondary)"
            >
              {label}
            </text>
          ))}
          {series.map((s, si) => {
            const color = `var(--series-${(si % 6) + 1})`;
            const points = s.values
              .map((v, i) => (v === null ? null : { x: xOf(i), y: yOf(v), i }))
              .filter((p): p is { x: number; y: number; i: number } => p !== null);
            return (
              <g key={s.name} data-series={s.name}>
                {points.length > 1 && (
                  <polyline
                    points={points.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none"
                    stroke={color}
                    strokeWidth="2"
                  />
                )}
                {points.map((p) => (
                  <circle key={p.i} cx={p.x} cy={p.y} r="4" fill={color} />
                ))}
              </g>
            );
          })}
          {hover !== null && (
            <line
              x1={xOf(hover)}
              x2={xOf(hover)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              stroke="var(--text-secondary)"
              strokeDasharray="4 3"
            />
          )}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${Math.min(hoverLeft, 70)}%`, top: 8 }}>
            <strong>{labels[hover]}</strong>
            {series.map((s, si) => (
              <div key={s.name}>
                <span style={{ color: `var(--series-${(si % 6) + 1})` }}>■</span> {s.name}:{" "}
                {pct(s.values[hover] ?? null)}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="legend" aria-label="Legend">
        {series.map((s, si) => (
          <span key={s.name} style={{ ["--swatch" as string]: `var(--series-${(si % 6) + 1})` }}>
            {s.name}
          </span>
        ))}
      </div>
      <details>
        <summary>Data table</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Run</th>
                {series.map((s) => (
                  <th key={s.name} className="num">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((label, i) => (
                <tr key={`${label}-${i}`}>
                  <td>{label}</td>
                  {series.map((s) => (
                    <td key={s.name} className="num">
                      {pct(s.values[i] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
