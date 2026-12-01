export interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
}

export const PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  "claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
  "claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
};

export function estimateCost(
  model: string,
  usage: { inputTokens: number; outputTokens: number },
): number {
  const known = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
  return (
    (usage.inputTokens * known.inputPerMTok + usage.outputTokens * known.outputPerMTok) / 1_000_000
  );
}
