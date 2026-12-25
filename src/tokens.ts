/**
 * Deterministic token estimator used for every measurement in this repo.
 * chars/4 is the widely used rule of thumb for English + code mixed text.
 * The same estimator is applied to baseline and retrieved context, so the
 * SAVINGS RATIO is meaningful even if absolute counts differ from a
 * specific vendor tokenizer. Swap this one function for a real BPE
 * tokenizer if you need vendor-exact numbers.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function recordText(title: string, body: string, tags: string[]): string {
  return `${title}\n${tags.join(" ")}\n${body}`;
}
