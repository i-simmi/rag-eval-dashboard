/**
 * Model prices in US dollars per million tokens. One table, so a price change is one edit.
 * Used to estimate the cost of the judge's own calls (the target reports its own cost).
 */
export interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
}

export const PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  "claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
  "claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
};

/**
 * Cost of one call in dollars. An unknown model is priced at the most expensive known rate,
 * so a budget cap errs on the side of stopping early rather than overspending.
 */
export function estimateCost(
  model: string,
  usage: { inputTokens: number; outputTokens: number },
): number {
  const known = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
  return (
    (usage.inputTokens * known.inputPerMTok + usage.outputTokens * known.outputPerMTok) / 1_000_000
  );
}
