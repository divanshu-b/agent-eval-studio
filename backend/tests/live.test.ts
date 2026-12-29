import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { validateAgentUrl } from '../src/liveAgent.js';

describe('live agent endpoint mode', () => {
  it('validates the endpoint URL', () => {
    expect(validateAgentUrl(' https://agent.example.com/answer ')).toBe('https://agent.example.com/answer');
    expect(() => validateAgentUrl('')).toThrow(/required/);
    expect(() => validateAgentUrl('not a url')).toThrow(/valid URL/);
    expect(() => validateAgentUrl('file:///etc/passwd')).toThrow(/http/);
  });

  it('scores answers returned by the live agent, not stored candidates', async () => {
    const seen: string[] = [];
    const fetchFn = async (_url: string, init: RequestInit) => {
      const { question } = JSON.parse(String(init.body));
      seen.push(question);
      return new Response(JSON.stringify({
        answer: '14-day free trial, no credit card required [1].',
        context: '14-day free trial. No credit card required.',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = createApp(openDb(':memory:'), { seedDemo: false, fetchFn });
    const ds = await request(app).post('/api/datasets').send({ name: 'Live DS' });
    await request(app).post(`/api/datasets/${ds.body.id}/cases`).send({
      question: 'Trial length?', expectedAnswer: '14-day free trial, no credit card required',
      candidateAnswer: 'totally wrong stored answer', retrievedContext: '',
    });
    const run = await request(app).post(`/api/datasets/${ds.body.id}/runs/live`)
      .send({ endpointUrl: 'https://agent.example.com/answer' });
    expect(run.status).toBe(201);
    expect(seen).toEqual(['Trial length?']);
    expect(run.body.label).toBe('live');
    expect(run.body.results[0].passed).toBe(1);
    expect(run.body.avg_latency_ms).toBeGreaterThanOrEqual(0);
  });

  it('rejects bad URLs and surfaces agent HTTP errors without persisting a run', async () => {
    const fetchFn = async () => new Response('boom', { status: 502 });
    const app = createApp(openDb(':memory:'), { seedDemo: false, fetchFn });
    const ds = await request(app).post('/api/datasets').send({ name: 'Live DS 2' });
    await request(app).post(`/api/datasets/${ds.body.id}/cases`).send({
      question: 'Q?', expectedAnswer: 'A', candidateAnswer: 'A', retrievedContext: 'A',
    });
    const bad = await request(app).post(`/api/datasets/${ds.body.id}/runs/live`).send({ endpointUrl: 'ftp://x' });
    expect(bad.status).toBe(400);
    const failed = await request(app).post(`/api/datasets/${ds.body.id}/runs/live`)
      .send({ endpointUrl: 'https://agent.example.com/answer' });
    expect(failed.status).toBe(400);
    expect(failed.body.error).toMatch(/HTTP 502/);
    const runs = await request(app).get(`/api/runs?datasetId=${ds.body.id}`);
    expect(runs.body).toHaveLength(0);
  });
});
