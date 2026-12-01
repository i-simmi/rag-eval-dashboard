// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Comparison } from "../lib/api.ts";
import { CompareView } from "./CompareView.tsx";

const comparison: Comparison = {
  before: { id: "run-v1", label: "v1" },
  after: { id: "run-v2", label: "v2" },
  pairedCases: 32,
  passRateBefore: 0.6875,
  passRateAfter: 0.75,
  delta: 0.0625,
  interval: { low: -0.125, high: 0.25 },
  verdict: "no clear change",
  regressions: [{ caseId: "exchange-size", tags: ["direct"], before: true, after: false }],
  fixes: [
    { caseId: "multi-two-warranties", tags: ["multi-part"], before: false, after: true },
    { caseId: "paraphrase-send-back", tags: ["paraphrase"], before: false, after: true },
  ],
  unchanged: 29,
  onlyBefore: [],
  onlyAfter: [],
  metrics: { "fact-recall": { before: 0.66, after: 0.88, delta: 0.22 } },
};

describe("CompareView", () => {
  afterEach(() => cleanup());

  it("names the verdict and explains the chance-adjusted range", () => {
    render(<CompareView comparison={comparison} />);
    expect(screen.getByRole("heading", { name: "v1 to v2: no clear change" })).toBeInTheDocument();
    expect(screen.getByText(/within what chance could produce/)).toBeInTheDocument();
    expect(screen.getByText("-12.5 to 25.0 points")).toBeInTheDocument();
  });

  it("lists regressions and fixes side by side with their counts", () => {
    render(<CompareView comparison={comparison} />);
    expect(screen.getByRole("heading", { name: "Regressions (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Fixes (2)" })).toBeInTheDocument();
    expect(screen.getByText("exchange-size")).toBeInTheDocument();
    expect(screen.getByText("paraphrase-send-back")).toBeInTheDocument();
  });

  it("shows the metric change in percentage points", () => {
    render(<CompareView comparison={comparison} />);
    expect(screen.getByText("+22.0 pts")).toBeInTheDocument();
  });

  it("says when a run has no regressions", () => {
    render(<CompareView comparison={{ ...comparison, regressions: [] }} />);
    expect(screen.getByText("No case that passed before fails now.")).toBeInTheDocument();
  });
});
