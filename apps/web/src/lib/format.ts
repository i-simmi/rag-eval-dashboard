/** A 0..1 rate as a percentage, or a dash when there is no value. */
export function pct(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? "-" : `${(value * 100).toFixed(digits)}%`;
}

export function usd(value: number): string {
  return `$${value.toFixed(4)}`;
}

export function ms(value: number): string {
  return `${Math.round(value)} ms`;
}

export function shortDate(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}
