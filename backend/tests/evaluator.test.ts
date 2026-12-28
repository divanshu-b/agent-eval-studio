import { describe, expect, it } from 'vitest';
import { evaluateCase, keywordF1, hasCitation, contextGrounding } from '../src/evaluator.js';

describe('evaluator', () => {
  it('scores exact matches as 1 and passes', () => {
    const r = evaluateCase({ question: 'q', expectedAnswer: 'Refunds take 5 days', candidateAnswer: 'Refunds take 5 days', retrievedContext: 'Refunds take 5 days' });
    expect(r.score).toBe(1); expect(r.passed).toBe(true); expect(r.exactMatch).toBe(true);
  });
  it('rewards grounded, cited paraphrases', () => {
    const r = evaluateCase({ question: 'q', expectedAnswer: 'Refunds are issued within 5 business days', candidateAnswer: 'Refunds are issued within 5 business days [1].', retrievedContext: 'Approved refunds are issued within 5 business days.' });
    expect(r.citationPresent).toBe(true); expect(r.score).toBeGreaterThan(0.7); expect(r.passed).toBe(true);
  });
  it('fails hallucinated answers with no context overlap', () => {
    const r = evaluateCase({ question: 'q', expectedAnswer: 'Access continues until the billing period ends', candidateAnswer: 'You lose access immediately and get money back', retrievedContext: 'Access continues until the end of the billing period.' });
    expect(r.passed).toBe(false); expect(r.score).toBeLessThan(0.7);
  });
  it('keywordF1 is symmetric-ish and bounded', () => {
    expect(keywordF1('alpha beta', 'alpha beta')).toBe(1);
    expect(keywordF1('alpha beta', 'gamma delta')).toBe(0);
  });
  it('detects citations and grounding', () => {
    expect(hasCitation('see [2]')).toBe(true);
    expect(hasCitation('no citation here')).toBe(false);
    expect(contextGrounding('alpha beta', 'alpha beta gamma')).toBe(1);
  });
  it('latency simulation is deterministic', () => {
    const input = { question: 'hello', expectedAnswer: 'world', candidateAnswer: 'world', retrievedContext: 'world' };
    expect(evaluateCase(input).simulatedLatencyMs).toBe(evaluateCase(input).simulatedLatencyMs);
  });
});
