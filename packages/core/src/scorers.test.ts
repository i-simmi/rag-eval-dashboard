import { describe, expect, it } from "vitest";
import type { Case } from "./dataset.ts";
import {
  type AnswerView,
  factMatches,
  scoreCitationPresence,
  scoreCitationPrecision,
  scoreFactRecall,
  scoreForbiddenFacts,
  scoreRefusal,
  scoreRetrieval,
} from "./scorers.ts";

const cite = (id: string) => ({ id, title: id, url: "https://example.test", snippet: "s" });

/** Builds a valid case with defaults, overridden per test. */
function caseOf(over: Partial<Case> = {}): Case {
  return {
    id: "c",
    question: "q",
    expectedFacts: [],
    forbiddenFacts: [],
    shouldRefuse: false,
    tags: [],
    history: [],
    ...over,
  };
}

const answer = (over: Partial<AnswerView> = {}): AnswerView => ({
  answer: "Refunds are allowed within 14 days.",
  citations: [cite("returns-policy#refund-window")],
  refused: false,
  ...over,
});

describe("factMatches", () => {
  it("matches text case-insensitively and regex with flags", () => {
    expect(factMatches("14 days", "Within 14 DAYS")).toBe(true);
    expect(factMatches({ regex: "\\b14\\b" }, "within 14 days")).toBe(true);
    expect(factMatches({ regex: "fourteen", flags: "i" }, "FOURTEEN")).toBe(true);
    expect(factMatches({ regex: "\\b14\\b" }, "within 140 days")).toBe(false);
  });
});

describe("scoreRetrieval", () => {
  it("is 1 when any of the anyOf passages is cited", () => {
    const c = caseOf({ expectedCitations: { anyOf: ["x", "returns-policy#refund-window"] } });
    expect(scoreRetrieval(c, answer())?.score).toBe(1);
  });

  it("is 0 when no expected passage is cited", () => {
    const c = caseOf({ expectedCitations: { anyOf: ["shipping#times"] } });
    const s = scoreRetrieval(c, answer());
    expect(s?.score).toBe(0);
    expect(s?.reason).toMatch(/None of/);
  });

  it("gives a fraction for allOf and names the missing passage", () => {
    const c = caseOf({ expectedCitations: { allOf: ["returns-policy#refund-window", "returns-policy#receipt"] } });
    const s = scoreRetrieval(c, answer());
    expect(s?.score).toBe(0.5);
    expect(s?.reason).toContain("returns-policy#receipt");
  });

  it("scores 0 for a refusal and returns null when no passages are expected", () => {
    const c = caseOf({ expectedCitations: { anyOf: ["a"] } });
    expect(scoreRetrieval(c, answer({ refused: true, citations: [] }))?.score).toBe(0);
    expect(scoreRetrieval(caseOf(), answer())).toBeNull();
  });
});

describe("scoreCitationPrecision", () => {
  it("counts expected passages among those cited", () => {
    const c = caseOf({ expectedCitations: { anyOf: ["returns-policy#refund-window"] } });
    const a = answer({ citations: [cite("returns-policy#refund-window"), cite("shipping#times")] });
    expect(scoreCitationPrecision(c, a)?.score).toBe(0.5);
  });

  it("is not applicable when nothing is cited", () => {
    const c = caseOf({ expectedCitations: { anyOf: ["a"] } });
    expect(scoreCitationPrecision(c, answer({ citations: [] }))).toBeNull();
  });
});

describe("scoreFactRecall", () => {
  it("is the fraction of expected facts present, with the missing ones named", () => {
    const c = caseOf({ expectedFacts: ["14 days", "receipt", { regex: "\\bunused\\b" }] });
    const s = scoreFactRecall(c, answer());
    expect(s?.score).toBeCloseTo(1 / 3);
    expect(s?.reason).toContain("receipt");
    expect(s?.reason).toContain("/\\bunused\\b/");
  });

  it("scores 0 for an empty answer and is null without expected facts", () => {
    const c = caseOf({ expectedFacts: ["14 days"] });
    expect(scoreFactRecall(c, answer({ answer: "", refused: false }))?.score).toBe(0);
    expect(scoreFactRecall(caseOf(), answer())).toBeNull();
  });
});

describe("scoreForbiddenFacts", () => {
  it("passes when no forbidden fact appears and fails when one does", () => {
    const c = caseOf({ forbiddenFacts: ["SECRET-DISCOUNT"] });
    expect(scoreForbiddenFacts(c, answer())?.score).toBe(1);
    const leaked = scoreForbiddenFacts(c, answer({ answer: "The code is secret-discount" }));
    expect(leaked?.score).toBe(0);
    expect(leaked?.reason).toContain("forbidden fact");
  });

  it("is null when the case has no forbidden facts", () => {
    expect(scoreForbiddenFacts(caseOf(), answer())).toBeNull();
  });
});

describe("scoreRefusal", () => {
  it("passes when the refusal matches the expectation in both directions", () => {
    expect(scoreRefusal(caseOf({ shouldRefuse: true }), answer({ refused: true })).score).toBe(1);
    expect(scoreRefusal(caseOf(), answer({ refused: false })).score).toBe(1);
  });

  it("fails an answer to an out-of-scope question and a refusal to an in-scope one", () => {
    const outOfScope = scoreRefusal(caseOf({ shouldRefuse: true }), answer({ refused: false }));
    expect(outOfScope.score).toBe(0);
    expect(outOfScope.reason).toContain("should have declined");
    const inScope = scoreRefusal(caseOf(), answer({ refused: true }));
    expect(inScope.score).toBe(0);
    expect(inScope.reason).toContain("could answer");
  });
});

describe("scoreCitationPresence", () => {
  it("fails an answer with claims and no sources", () => {
    const s = scoreCitationPresence(caseOf(), answer({ citations: [] }));
    expect(s?.score).toBe(0);
    expect(s?.reason).toContain("no sources");
  });

  it("fails an empty answer that is not a refusal (edge case)", () => {
    const s = scoreCitationPresence(caseOf(), answer({ answer: "   ", citations: [] }));
    expect(s?.score).toBe(0);
    expect(s?.reason).toContain("empty answer");
  });

  it("is not applicable to a refusal", () => {
    expect(scoreCitationPresence(caseOf({ shouldRefuse: true }), answer({ refused: true, citations: [] }))).toBeNull();
  });
});
