/**
 * What an AI call costs, in Foggie credits (pure; no network). Shared by every Edge Function that calls Gemini, so the
 * text, listening and Character Guide pools are all charged the same way: by the real token count Gemini returns.
 *
 * 1 credit = CREDIT_USD of Gemini spend. Monthly pools per plan live in the database (private.plan_limits, migration
 * 20261212120000_entitlements.sql); see docs/planning/pricing-economics.md §4.1 and §6.
 */

/** One Foggie credit = this much Gemini spend (US$). 1 credit ≈ a short chat or one character proposal. */
export const CREDIT_USD = 0.0005;
/**
 * Paid-tier Gemini prices in US$ per 1M tokens (input, output incl. thinking), from ai.google.dev pricing, 2026-12.
 * A model that is not listed is charged at UNKNOWN_PRICE, so switching GEMINI_MODEL can never make calls cheaper on paper.
 */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  'gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.50 },
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50 },
};
export const UNKNOWN_PRICE = { input: 2.50, output: 15.00 };
export function priceOf(model: string) { return MODEL_PRICES[String(model || '').replace(/^models\//, '').replace(/-(latest|preview.*|\d{3})$/, '')] || UNKNOWN_PRICE; }
export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = priceOf(model);
  return (Math.max(0, inputTokens) * p.input + Math.max(0, outputTokens) * p.output) / 1_000_000;
}
export function creditsFor(usd: number): number { return Math.max(1, Math.ceil(usd / CREDIT_USD - 1e-9)); }
/** Tokens counted by Gemini (usageMetadata); null when the answer has none. */
export function usageOf(json: unknown): { input: number; output: number } | null {
  const u = (json as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } } | null)?.usageMetadata;
  if (!u || typeof u.promptTokenCount !== 'number') return null;
  return { input: u.promptTokenCount, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}
/** A safe upper estimate of a request's input tokens (about 3 characters per token; real English is ~4). */
export function estimateInputTokens(body: unknown): number { return Math.ceil(JSON.stringify(body ?? '').length / 3); }

/** The most a request can cost: its input estimate plus the whole output budget. Reserved before the call. */
export function maxCredits(model: string, body: unknown, maxOutputTokens: number): number {
  return creditsFor(costUsd(model, estimateInputTokens(body), maxOutputTokens));
}
/** What a finished call cost: Gemini's own count, or (no count) the input estimate plus the answer's length / 3. */
export function actualCredits(model: string, body: unknown, json: unknown): number {
  const u = usageOf(json);
  if (u) return creditsFor(costUsd(model, u.input, u.output));
  const outChars = JSON.stringify((json as { candidates?: unknown[] } | null)?.candidates || []).length;
  return creditsFor(costUsd(model, estimateInputTokens(body), Math.ceil(outChars / 3)));
}
