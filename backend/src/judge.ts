import type { EvalCaseInput } from './types.js';

/**
 * Optional LLM-as-judge scorer (bring your own key).
 *
 * The deterministic evaluator stays the default: it is reproducible and free.
 * When JUDGE_API_KEY is set, a judge can be layered on top to grade semantic
 * correctness + grounding with any OpenAI-compatible chat-completions API
 * (OpenAI, Azure OpenAI gateways, Ollama/LM Studio via their /v1 endpoints…).
 * The key is read from the environment only and is never persisted or logged.
 */
export interface JudgeVerdict {
  /** 0..1 semantic correctness vs the expected answer. */
  correctness: number;
  /** 0..1 how well the candidate is grounded in the retrieved context. */
  groundedness: number;
  rationale: string;
  model: string;
}

export interface Judge {
  readonly name: string;
  judge(input: EvalCaseInput): Promise<JudgeVerdict>;
}

export interface JudgeConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
}

export function judgeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): JudgeConfig | null {
  const apiKey = env.JUDGE_API_KEY?.trim();
  if (!apiKey) return null; // judge disabled — deterministic scoring only
  return {
    apiKey,
    model: env.JUDGE_MODEL?.trim() || 'gpt-4o-mini',
    baseUrl: (env.JUDGE_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    timeoutMs: Number(env.JUDGE_TIMEOUT_MS ?? 30_000),
  };
}

export function buildJudgePrompt(input: EvalCaseInput): string {
  return [
    'You are grading an AI agent answer. Reply with ONLY a JSON object:',
    '{"correctness": <0..1>, "groundedness": <0..1>, "rationale": "<one sentence>"}',
    'correctness = semantic agreement with the expected answer.',
    'groundedness = share of claims supported by the retrieved context (penalise invented facts).',
    '',
    `Question: ${input.question}`,
    `Expected answer: ${input.expectedAnswer}`,
    `Candidate answer: ${input.candidateAnswer}`,
    `Retrieved context: ${input.retrievedContext}`,
  ].join('\n');
}

/** Parse a judge reply, tolerating code fences / surrounding prose. */
export function parseJudgeVerdict(text: string, model: string): JudgeVerdict {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('judge reply contained no JSON object');
  const raw = JSON.parse(match[0]) as Record<string, unknown>;
  const clamp = (v: unknown, field: string): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`judge reply missing numeric ${field}`);
    return Math.min(1, Math.max(0, n));
  };
  return {
    correctness: clamp(raw.correctness, 'correctness'),
    groundedness: clamp(raw.groundedness, 'groundedness'),
    rationale: String(raw.rationale ?? '').slice(0, 500),
    model,
  };
}

type FetchFn = typeof fetch;

export function createHttpJudge(config: JudgeConfig, fetchFn: FetchFn = fetch): Judge {
  return {
    name: `llm-judge:${config.model}`,
    async judge(input) {
      const res = await fetchFn(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [{ role: 'user', content: buildJudgePrompt(input) }],
        }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (!res.ok) throw new Error(`judge request failed: HTTP ${res.status}`);
      const data = (await res.json()) as any;
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string') throw new Error('judge reply had no message content');
      return parseJudgeVerdict(text, config.model);
    },
  };
}

/** Blend a judge verdict into the deterministic score (judge is a signal, not the whole grade). */
export function blendJudgeScore(deterministicScore: number, verdict: JudgeVerdict, judgeWeight = 0.4): number {
  const judgeScore = 0.6 * verdict.correctness + 0.4 * verdict.groundedness;
  const blended = (1 - judgeWeight) * deterministicScore + judgeWeight * judgeScore;
  return Math.round(Math.min(1, Math.max(0, blended)) * 1000) / 1000;
}
