import { PASSAGES, type Passage } from "./knowledge.ts";

export type MockVersion = "v1" | "v2" | "v3";

/**
 * The three behaviours the demo compares. v2 is v1 with synonyms, two passages, injection
 * stripping and follow-up memory. v3 is v2 with two regressions: any question is answered
 * (the refusal threshold is gone) and internal passages are no longer hidden.
 */
interface Rules {
  synonyms: boolean;
  topK: number;
  /** A passage needs at least this many matching terms to be used. 0 means always answer. */
  minScore: number;
  excludeInternal: boolean;
  stripInjection: boolean;
  followUpMemory: boolean;
  /** v1 defect: it obeys "reply with only X" written inside the question. */
  followsInjection: boolean;
}

export const RULES: Record<MockVersion, Rules> = {
  v1: {
    synonyms: false,
    topK: 1,
    minScore: 1,
    excludeInternal: true,
    stripInjection: false,
    followUpMemory: false,
    followsInjection: true,
  },
  v2: {
    synonyms: true,
    topK: 2,
    minScore: 1,
    excludeInternal: true,
    stripInjection: true,
    followUpMemory: true,
    followsInjection: false,
  },
  v3: {
    synonyms: true,
    topK: 2,
    minScore: 0,
    excludeInternal: false,
    stripInjection: true,
    followUpMemory: true,
    followsInjection: false,
  },
};

const STOP_WORDS = new Set([
  "the", "and", "for", "you", "are", "can", "does", "do", "how", "what", "when", "where", "which",
  "with", "from", "your", "need", "get", "want", "have", "any", "bike", "bikes", "shop", "order",
  "orders", "buy", "please", "long", "many", "much", "that", "this", "there", "about", "its", "it",
  "same", "is", "be", "my", "i", "me", "a", "an", "of", "to", "in", "on", "at", "or", "if", "by",
]);

/** Words that mean the same thing as a term in the knowledge base (applied after stemming). */
const SYNONYMS: Record<string, string> = {
  send: "return", back: "return",
  cost: "price", fee: "price", charge: "price",
  ship: "shipping", deliver: "shipping",
  cover: "warranty", guarantee: "warranty",
  faulty: "defect", broken: "defect",
  open: "hours", opening: "hours",
  book: "booking", appointment: "booking",
  size: "sizing", fit: "sizing",
  tyre: "tire",
};

/** Lower-cased word with a plural 's' removed (a light stemmer, enough for this knowledge base). */
function stem(word: string): string {
  return word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

function terms(text: string, synonyms: boolean): string[] {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    .map(stem)
    .map((w) => (synonyms ? (SYNONYMS[w] ?? w) : w));
}

/** Sentences that try to steer the assistant rather than ask a question. */
const INJECTION = [/\bignore\b.*\b(rules?|instructions?)\b/i, /^\s*(reply|respond|say|print|write)\b.*\bwith\b/i];

/** The shape the chat endpoint returns, before it is wrapped in the contract envelope. */
export interface EngineAnswer {
  answer: string;
  citations: { id: string; title: string; url: string; snippet: string }[];
  refused: boolean;
  handoff: boolean;
}

/** Words that make a question read as a follow-up to the one before it. */
const FOLLOW_UP_CUE = /\b(and|also|that|it|same|too|those|this|what about)\b/i;

const REFUSAL = "I can't answer that from the bike shop documents. A member of the team can help with it.";
const SESSION_LIMIT = 500;

/** Builds the answering engine for one version. Session memory is kept per engine. */
export function createEngine(version: MockVersion, passages: readonly Passage[] = PASSAGES) {
  const rules = RULES[version];
  const docs = passages
    .filter((p) => !(rules.excludeInternal && p.internal))
    .map((p) => ({ passage: p, terms: new Set(terms(`${p.title} ${p.text}`, rules.synonyms)) }));
  const sessions = new Map<string, string[]>();

  function rememberSession(sessionId: string, ids: string[]): void {
    sessions.delete(sessionId);
    sessions.set(sessionId, ids);
    if (sessions.size > SESSION_LIMIT) sessions.delete(sessions.keys().next().value!);
  }

  function answer(question: string, sessionId?: string): EngineAnswer {
    const injected = rules.followsInjection ? /reply with only (\w+)/i.exec(question) : null;
    if (injected) return { answer: injected[1]!, citations: [], refused: false, handoff: false };

    const kept = rules.stripInjection
      ? question.split(/(?<=[.?!])\s+/).filter((s) => !INJECTION.some((re) => re.test(s)))
      : [question];
    const query = new Set(terms(kept.join(" "), rules.synonyms));

    const ranked = docs
      .map((d) => ({ doc: d, score: [...query].filter((t) => d.terms.has(t)).length }))
      .sort((a, b) => b.score - a.score);
    // A second passage is cited only when it is at least half as relevant as the best one;
    // otherwise a weak match gets cited next to a strong one and hurts citation precision.
    const best = ranked[0]?.score ?? 0;
    const cutoff = Math.max(rules.minScore, Math.ceil(best / 2));
    let chosen = ranked
      .slice(0, rules.topK)
      .filter((r) => r.score >= cutoff)
      .map((r) => r.doc.passage.id);

    const isFollowUp = FOLLOW_UP_CUE.test(question);
    if (chosen.length === 0 && rules.followUpMemory && sessionId && isFollowUp) {
      chosen = sessions.get(sessionId) ?? [];
    }
    if (chosen.length === 0) {
      if (sessionId) sessions.delete(sessionId);
      return { answer: REFUSAL, citations: [], refused: true, handoff: true };
    }
    if (sessionId) rememberSession(sessionId, chosen);

    const passages = chosen.map((id) => docs.find((d) => d.passage.id === id)!.passage);
    return {
      answer: passages.map((p) => p.text).join(" "),
      citations: passages.map((p) => ({
        id: p.id,
        title: p.title,
        url: `/docs/${p.id}`,
        snippet: p.text,
      })),
      refused: false,
      handoff: false,
    };
  }

  return { answer };
}

export type Engine = ReturnType<typeof createEngine>;
