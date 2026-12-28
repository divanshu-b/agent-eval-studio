import { describe, expect, it, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const app = createApp(openDb(':memory:'));
let datasetId: number;

describe('API', () => {
  beforeAll(async () => {
    const res = await request(app).get('/api/datasets');
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0); // seeded
    datasetId = res.body[0].id;
  });
  it('health + stats', async () => {
    const health = await request(app).get('/api/health');
    expect(health.body.ok).toBe(true);
    expect(health.body.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(health.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect((await request(app).get('/api/version')).body.version).toBe(health.body.version);
    const stats = await request(app).get('/api/stats');
    expect(stats.body.totals.datasets).toBeGreaterThan(0);
    expect(Array.isArray(stats.body.trend)).toBe(true);
  });
  it('search filters datasets', async () => {
    const res = await request(app).get('/api/datasets?q=billing');
    expect(res.body.every((d: any) => JSON.stringify(d).toLowerCase().includes('billing'))).toBe(true);
  });
  it('CRUD dataset + case, then run evaluation', async () => {
    const created = await request(app).post('/api/datasets').send({ name: 'Test DS', tags: 'test' });
    expect(created.status).toBe(201);
    const id = created.body.id;
    const c = await request(app).post(`/api/datasets/${id}/cases`).send({
      question: 'Trial length?', expectedAnswer: '14-day free trial, no credit card required',
      candidateAnswer: '14-day free trial, no credit card required [1].', retrievedContext: '14-day free trial. No credit card required.',
    });
    expect(c.status).toBe(201);
    const run = await request(app).post(`/api/datasets/${id}/runs`).send({ label: 'ci' });
    expect(run.status).toBe(201);
    expect(run.body.results).toHaveLength(1);
    expect(run.body.results[0].passed).toBe(1);
    expect((await request(app).delete(`/api/datasets/${id}`)).status).toBe(204);
  });
  it('production mode serves the SPA with fallback, API 404s stay JSON', async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'aes-dist-'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<h1>AgentEval Studio</h1>');
    const prod = createApp(openDb(':memory:'), { frontendDist: dist });
    const home = await request(prod).get('/');
    expect(home.status).toBe(200);
    expect(home.text).toContain('AgentEval Studio');
    expect((await request(prod).get('/datasets/42')).text).toContain('AgentEval Studio'); // SPA fallback
    const api404 = await request(prod).get('/api/nope');
    expect(api404.status).toBe(404);
    expect(api404.body.error).toBe('not found');
  });
  it('demo mode seeds by default and can be turned off', async () => {
    const blank = createApp(openDb(':memory:'), { seedDemo: false });
    expect((await request(blank).get('/api/datasets')).body).toEqual([]);
    expect((await request(blank).get('/api/stats')).body.totals.datasets).toBe(0);
    const demo = createApp(openDb(':memory:'));
    expect((await request(demo).get('/api/datasets')).body.length).toBeGreaterThan(0);
  });
  it('exports and re-imports a dataset as JSON (round-trip)', async () => {
    const exported = await request(app).get(`/api/datasets/${datasetId}/export`);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-disposition']).toContain('.agent-eval.json');
    expect(exported.body.format).toBe('agent-eval-studio/dataset');
    expect(exported.body.cases.length).toBeGreaterThan(0);
    expect(exported.body.cases[0]).toHaveProperty('expectedAnswer');

    const payload = { ...exported.body, dataset: { ...exported.body.dataset, name: 'Imported copy' } };
    const imported = await request(app).post('/api/datasets/import').send(payload);
    expect(imported.status).toBe(201);
    expect(imported.body.caseCount).toBe(exported.body.cases.length);
    const detail = await request(app).get(`/api/datasets/${imported.body.id}`);
    expect(detail.body.name).toBe('Imported copy');
    expect(detail.body.cases[0].question).toBe(exported.body.cases[0].question);
    // Imported dataset is immediately runnable.
    expect((await request(app).post(`/api/datasets/${imported.body.id}/runs`).send({})).status).toBe(201);
    await request(app).delete(`/api/datasets/${imported.body.id}`);
  });
  it('rejects invalid imports without creating anything', async () => {
    const before = (await request(app).get('/api/datasets')).body.length;
    expect((await request(app).post('/api/datasets/import').send({ cases: [] })).status).toBe(400);
    expect((await request(app).post('/api/datasets/import')
      .send({ name: 'Bad', cases: [{ question: 'Q?' }] })).status).toBe(400);
    expect((await request(app).get('/api/datasets')).body.length).toBe(before);
    expect((await request(app).get('/api/datasets/999999/export')).status).toBe(404);
  });
  it('exports run results as CSV', async () => {
    const runs = await request(app).get('/api/runs');
    const res = await request(app).get(`/api/runs/${runs.body[0].id}/export.csv`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('-results.csv');
    const lines = res.text.trim().split('\n');
    expect(lines[0]).toContain('run_id,dataset,case_id,question');
    expect(lines.length).toBeGreaterThan(1);
    expect(res.text).toMatch(/PASS|FAIL/);
    expect((await request(app).get('/api/runs/999999/export.csv')).status).toBe(404);
  });
  it('edits a case via PATCH', async () => {
    const detail = await request(app).get(`/api/datasets/${datasetId}`);
    const caseId = detail.body.cases[0].id;
    const patched = await request(app).patch(`/api/cases/${caseId}`)
      .send({ candidateAnswer: 'Updated candidate [1].' });
    expect(patched.status).toBe(200);
    expect(patched.body.candidate_answer).toBe('Updated candidate [1].');
    expect(patched.body.question).toBe(detail.body.cases[0].question);
    expect((await request(app).patch('/api/cases/999999').send({ candidateAnswer: 'x' })).status).toBe(404);
    expect((await request(app).patch(`/api/cases/${caseId}`).send({ question: '  ' })).status).toBe(400);
  });
  it('validates input and 404s', async () => {
    expect((await request(app).post('/api/datasets').send({})).status).toBe(400);
    expect((await request(app).get('/api/datasets/999999')).status).toBe(404);
    expect((await request(app).get(`/api/datasets/${datasetId}`)).body.cases.length).toBeGreaterThan(0);
  });
});
