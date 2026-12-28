import { describe, expect, it } from 'vitest';
import { blendJudgeScore, buildJudgePrompt, createHttpJudge, judgeConfigFromEnv, parseJudgeVerdict } from '../src/judge.js';

const input = { question: 'Trial?', expectedAnswer: '14 days', candidateAnswer: '14 days [1]', retrievedContext: '14-day trial' };

describe('llm judge adapter', () => {
  it('is disabled without a key (deterministic-only default)', () => {
    expect(judgeConfigFromEnv({})).toBeNull();
    const cfg = judgeConfigFromEnv({ JUDGE_API_KEY: 'k', JUDGE_BASE_URL: 'http://localhost:11434/v1/' });
    expect(cfg?.model).toBe('gpt-4o-mini');
    expect(cfg?.baseUrl).toBe('http://localhost:11434/v1');
  });
  it('prompt carries question, expected, candidate and context', () => {
    const p = buildJudgePrompt(input);
    expect(p).toContain('14-day trial'); expect(p).toContain('correctness');
  });
  it('parses fenced JSON and clamps scores', () => {
    const v = parseJudgeVerdict('```json\n{"correctness":1.4,"groundedness":0.5,"rationale":"ok"}\n```', 'm');
    expect(v.correctness).toBe(1); expect(v.groundedness).toBe(0.5);
    expect(() => parseJudgeVerdict('no json', 'm')).toThrow();
  });
  it('calls an OpenAI-compatible endpoint with the BYO key', async () => {
    let seen: any;
    const fakeFetch = async (url: string, init: any) => {
      seen = { url, init };
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"correctness":0.9,"groundedness":1,"rationale":"grounded"}' } }] }) };
    };
    const judge = createHttpJudge({ apiKey: 'secret', model: 'm1', baseUrl: 'https://example.test/v1', timeoutMs: 1000 }, fakeFetch as any);
    const v = await judge.judge(input);
    expect(seen.url).toBe('https://example.test/v1/chat/completions');
    expect(seen.init.headers.Authorization).toBe('Bearer secret');
    expect(v.correctness).toBe(0.9); expect(v.model).toBe('m1');
  });
  it('blends judge and deterministic scores within [0,1]', () => {
    const v = { correctness: 1, groundedness: 1, rationale: '', model: 'm' };
    expect(blendJudgeScore(0.5, v)).toBeCloseTo(0.7);
    expect(blendJudgeScore(1, v)).toBe(1);
  });
});
