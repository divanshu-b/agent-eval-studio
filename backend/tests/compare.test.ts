import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

describe('run comparison / regression check', () => {
  it('flags pass-rate drops and cases that flipped to fail', async () => {
    const app = createApp(openDb(':memory:'), { seedDemo: false });
    const ds = (await request(app).post('/api/datasets').send({ name: 'Regression DS' })).body;
    const good = { question: 'Trial?', expectedAnswer: '14-day free trial, no credit card', candidateAnswer: '14-day free trial, no credit card [1]', retrievedContext: '14-day free trial, no credit card required' };
    const c1 = (await request(app).post(`/api/datasets/${ds.id}/cases`).send(good)).body;
    const run1 = (await request(app).post(`/api/datasets/${ds.id}/runs`).send({ label: 'baseline' })).body;
    expect(run1.pass_rate).toBe(1);
    // Agent regresses: answer becomes a hallucination.
    await request(app).patch(`/api/cases/${c1.id}`).send({ candidateAnswer: 'You get 90 days and a free pony' });
    const run2 = (await request(app).post(`/api/datasets/${ds.id}/runs`).send({ label: 'after-change' })).body;
    const cmp = (await request(app).get(`/api/runs/${run2.id}/compare`)).body;
    expect(cmp.baseline.id).toBe(run1.id);
    expect(cmp.regressed).toBe(true);
    expect(cmp.passRateDelta).toBe(-1);
    expect(cmp.flippedToFail).toBe(1);
    expect(cmp.cases[0].flippedToFail).toBe(true);
    // First run has no baseline; unknown run 404s.
    expect((await request(app).get(`/api/runs/${run1.id}/compare`)).body.baseline).toBeNull();
    expect((await request(app).get('/api/runs/99999/compare')).status).toBe(404);
  });
});
