// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { CaseResult } from "../lib/api.ts";
import { CaseTable, orderCases } from "./CaseTable.tsx";

function result(caseId: string, over: Partial<CaseResult>): CaseResult {
  return {
    caseId,
    repeat: 1,
    tags: ["direct"],
    status: "scored",
    passed: true,
    scores: [{ metric: "refusal", score: 1, threshold: 1, reason: "answered, as it should" }],
    latencyMs: 10,
    costUsd: 0,
    question: `question for ${caseId}`,
    answer: "an answer",
    citations: [],
    refused: false,
    ...over,
  };
}

const results: CaseResult[] = [
  result("a-pass", { passed: true }),
  result("b-fail", {
    passed: false,
    scores: [{ metric: "fact-recall", score: 0.5, threshold: 1, reason: "missing: \"14 days\"" }],
  }),
  result("c-error", { status: "error", passed: null, scores: [], error: "no answer within 30000 ms" }),
  result("d-fail", { passed: false }),
];

describe("orderCases", () => {
  it("puts failures first, then errors, then passes, keeping dataset order inside each group", () => {
    expect(orderCases(results, "all").map((r) => r.caseId)).toEqual(["b-fail", "d-fail", "c-error", "a-pass"]);
  });

  it("keeps only the rows the filter asks for", () => {
    expect(orderCases(results, "passed").map((r) => r.caseId)).toEqual(["a-pass"]);
    expect(orderCases(results, "errors").map((r) => r.caseId)).toEqual(["c-error"]);
    expect(orderCases(results, "failed")).toHaveLength(2);
  });
});

describe("CaseTable", () => {
  afterEach(() => cleanup());

  it("opens on failures and shows each failed check with its reason", async () => {
    render(<CaseTable results={results} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("b-fail")).toBeInTheDocument();
    expect(screen.getByText(/missing: "14 days"/)).toBeInTheDocument();
  });

  it("switches to passed cases when that filter is chosen", async () => {
    const user = userEvent.setup();
    render(<CaseTable results={results} />);
    await user.click(screen.getByRole("button", { name: "Passed" }));
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Passed" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says so when no case matches", async () => {
    const user = userEvent.setup();
    render(<CaseTable results={[result("a", { passed: true })]} />);
    await user.click(screen.getByRole("button", { name: "Errors" }));
    expect(screen.getByText("No cases match this filter.")).toBeInTheDocument();
  });

  it("shows the error text for a case the target did not answer", async () => {
    const user = userEvent.setup();
    render(<CaseTable results={results} />);
    await user.click(screen.getByRole("button", { name: "Errors" }));
    expect(screen.getByText("no answer within 30000 ms")).toBeInTheDocument();
  });
});
