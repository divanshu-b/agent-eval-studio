import type { EvalCaseInput, ScoreBreakdown } from './types.js';

const STOP = new Set('a an the is are was were to of in on for and or with as by at from it this that be can you your'.split(' '));
export const PASS_THRESHOLD = 0.7;

export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t && !STOP.has(t));
}
function normalize(text: string): string { return tokenize(text).join(' '); }

export function keywordF1(expected: string, candidate: string): number {
  const e = new Set(tokenize(expected));
  const c = new Set(tokenize(candidate));
  if (e.size === 0 || c.size === 0) return 0;
  const hits = [...e].filter((t) => c.has(t)).length;
  const precision = hits / c.size;
  const recall = hits / e.size;
  return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
}

export function hasCitation(text: string): boolean {
  return /\[\d+\]/.test(text) || /source\s*:/i.test(text) || /https?:\/\//.test(text);
}

/** Fraction of candidate content tokens that appear in the retrieved context. */
export function contextGrounding(candidate: string, context: string): number {
  const c = new Set(tokenize(candidate));
  if (c.size === 0) return 0;
  const ctx = new Set(tokenize(context));
  return [...c].filter((t) => ctx.has(t)).length / c.size;
}

/** Deterministic pseudo-latency so demos/tests are reproducible without a live model. */
export function simulatedLatency(input: EvalCaseInput): number {
  const chars = input.question.length + input.retrievedContext.length + input.candidateAnswer.length;
  return Math.round(180 + chars * 0.9);
}

export function evaluateCase(input: EvalCaseInput): ScoreBreakdown {
  const exactMatch = normalize(input.expectedAnswer) === normalize(input.candidateAnswer);
  const f1 = keywordF1(input.expectedAnswer, input.candidateAnswer);
  const citationPresent = hasCitation(input.candidateAnswer);
  const grounding = contextGrounding(input.candidateAnswer, input.retrievedContext);
  const score = exactMatch ? 1 : Math.min(1, 0.55 * f1 + 0.3 * grounding + (citationPresent ? 0.15 : 0));
  return {
    exactMatch,
    keywordF1: round(f1),
    citationPresent,
    contextGrounding: round(grounding),
    simulatedLatencyMs: simulatedLatency(input),
    score: round(score),
    passed: score >= PASS_THRESHOLD,
  };
}
function round(n: number): number { return Math.round(n * 1000) / 1000; }
