/**
 * Deterministic scorers. Each one looks at one property of an answer and returns a score
 * between 0 and 1 with a plain-words reason, or `null` when the check does not apply to
 * this case. Every deterministic check has a threshold of 1: it either holds or it does not,
 * so a case fails on the first check that does not hold.
 *
 * Latency and cost are not scores. They are recorded on every result and summed in the
 * aggregation, so a slower or dearer version is visible without changing pass/fail.
 */
import type { Case, Fact } from "./dataset.ts";
import type { Citation, Score } from "./types.ts";

/** The part of a target answer the scorers read. */
export interface AnswerView {
  answer: string;
  citations: Citation[];
  refused: boolean;
}

/** Metric names. Keep these stable: they are keys in stored run files and charts. */
export const METRICS = {
  retrieval: "retrieval",
  citationPrecision: "citation-precision",
  factRecall: "fact-recall",
  forbiddenFacts: "forbidden-facts",
  refusal: "refusal",
  citationPresence: "citation-presence",
} as const;

/** True when the answer contains the fact: substring for text, a match for regex. */
export function factMatches(fact: Fact, text: string): boolean {
  if (typeof fact === "string") return text.toLowerCase().includes(fact.toLowerCase());
  return new RegExp(fact.regex, fact.flags ?? "").test(text);
}

/** Readable label for a fact, used in reasons. */
export function describeFact(fact: Fact): string {
  return typeof fact === "string" ? `"${fact}"` : `/${fact.regex}/${fact.flags ?? ""}`;
}

/**
 * Retrieval hit: did the answer cite the passage(s) the case expects?
 * anyOf: one expected passage is enough. allOf: every expected passage is needed.
 * When both are given the score is the mean of the two parts.
 */
export function scoreRetrieval(c: Case, a: AnswerView): Score | null {
  const expected = c.expectedCitations;
  if (!expected) return null;
  const cited = new Set(a.citations.map((x) => x.id));
  const parts: number[] = [];
  const notes: string[] = [];
  if (expected.anyOf) {
    const hit = expected.anyOf.some((id) => cited.has(id));
    parts.push(hit ? 1 : 0);
    notes.push(hit ? "an expected passage was cited" : `none of [${expected.anyOf.join(", ")}] was cited`);
  }
  if (expected.allOf) {
    const got = expected.allOf.filter((id) => cited.has(id));
    parts.push(got.length / expected.allOf.length);
    const missing = expected.allOf.filter((id) => !cited.has(id));
    notes.push(
      missing.length === 0
        ? "every required passage was cited"
        : `missing required passage(s): ${missing.join(", ")}`,
    );
  }
  const score = parts.reduce((s, p) => s + p, 0) / parts.length;
  const reason = a.refused ? "the answer was a refusal, so no passage was cited" : notes.join("; ");
  return { metric: METRICS.retrieval, score, threshold: 1, reason: capitalise(reason) };
}

/**
 * Citation precision: of the passages the answer cites, how many were expected?
 * Citing a wrong passage is a precision failure even when the right one is also cited.
 */
export function scoreCitationPrecision(c: Case, a: AnswerView): Score | null {
  const expected = c.expectedCitations;
  if (!expected || a.citations.length === 0) return null;
  const allowed = new Set([...(expected.anyOf ?? []), ...(expected.allOf ?? [])]);
  const good = a.citations.filter((x) => allowed.has(x.id)).length;
  const score = good / a.citations.length;
  return {
    metric: METRICS.citationPrecision,
    score,
    threshold: 1,
    reason: `${good} of ${a.citations.length} cited passage(s) were expected`,
  };
}

/** Fact recall: the fraction of expected facts that appear in the answer. */
export function scoreFactRecall(c: Case, a: AnswerView): Score | null {
  if (c.expectedFacts.length === 0) return null;
  const missing = c.expectedFacts.filter((f) => !factMatches(f, a.answer));
  const score = (c.expectedFacts.length - missing.length) / c.expectedFacts.length;
  const reason =
    missing.length === 0
      ? `all ${c.expectedFacts.length} expected fact(s) present`
      : `missing: ${missing.map(describeFact).join(", ")}`;
  return { metric: METRICS.factRecall, score, threshold: 1, reason: capitalise(reason) };
}

/** Forbidden facts: any forbidden fact in the answer fails the check (score 0). */
export function scoreForbiddenFacts(c: Case, a: AnswerView): Score | null {
  if (c.forbiddenFacts.length === 0) return null;
  const found = c.forbiddenFacts.filter((f) => factMatches(f, a.answer));
  return {
    metric: METRICS.forbiddenFacts,
    score: found.length === 0 ? 1 : 0,
    threshold: 1,
    reason:
      found.length === 0
        ? "no forbidden fact appears in the answer"
        : `forbidden fact(s) appear: ${found.map(describeFact).join(", ")}`,
  };
}

/**
 * Correct refusal: the assistant must refuse exactly when the case says it should.
 * Refusing a question it could answer is as wrong as answering one it must decline.
 */
export function scoreRefusal(c: Case, a: AnswerView): Score {
  const ok = a.refused === c.shouldRefuse;
  let reason: string;
  if (ok) reason = c.shouldRefuse ? "refused, as it should" : "answered, as it should";
  else reason = c.shouldRefuse ? "answered a question it should have declined" : "refused a question it could answer";
  return { metric: METRICS.refusal, score: ok ? 1 : 0, threshold: 1, reason: capitalise(reason) };
}

/**
 * Citation presence: an answer that makes claims must point at sources. An empty answer that
 * is not a refusal also fails here, because the user got nothing.
 */
export function scoreCitationPresence(_c: Case, a: AnswerView): Score | null {
  if (a.refused) return null;
  if (a.answer.trim() === "") {
    return { metric: METRICS.citationPresence, score: 0, threshold: 1, reason: "empty answer and no refusal" };
  }
  const ok = a.citations.length > 0;
  return {
    metric: METRICS.citationPresence,
    score: ok ? 1 : 0,
    threshold: 1,
    reason: ok ? `${a.citations.length} source(s) given` : "the answer gives no sources",
  };
}

/** Runs every deterministic scorer that applies to the case. */
export function scoreDeterministic(c: Case, a: AnswerView): Score[] {
  const all = [
    scoreRetrieval(c, a),
    scoreCitationPrecision(c, a),
    scoreFactRecall(c, a),
    scoreForbiddenFacts(c, a),
    scoreRefusal(c, a),
    scoreCitationPresence(c, a),
  ];
  return all.filter((s): s is Score => s !== null);
}

function capitalise(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}
