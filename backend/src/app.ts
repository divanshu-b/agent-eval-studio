import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, type Db } from './db.js';
import { seedIfEmpty } from './seed.js';
import { runEvaluation, getRun, compareRuns } from './runs.js';
import { config, VERSION } from './config.js';
import { exportDataset, importDataset, runResultsCsv } from './transfer.js';
import { judgeConfigFromEnv } from './judge.js';
import { askLiveAgent, validateAgentUrl, type FetchFn } from './liveAgent.js';

// Built frontend lives at <repo>/frontend/dist; both backend/src (tsx dev)
 // and backend/dist (compiled) are two levels below the repo root.
const defaultFrontendDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');

export function createApp(db: Db = openDb(), opts: { frontendDist?: string; seedDemo?: boolean; fetchFn?: FetchFn } = {}) {
  if (opts.seedDemo ?? config.seedDemo) seedIfEmpty(db);
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' })); // headroom for dataset imports

  app.get('/api/health', (_req, res) => {
    let dbOk = true;
    try { db.prepare('SELECT 1').get(); } catch { dbOk = false; }
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      service: 'agent-eval-studio',
      version: VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // LLM-judge is opt-in (bring your own key via JUDGE_API_KEY); report only
  // whether it is configured and with which model — never the key itself.
  app.get('/api/judge/status', (_req, res) => {
    const judge = judgeConfigFromEnv();
    res.json({ enabled: judge !== null, model: judge?.model ?? null, scorer: judge ? 'deterministic+llm-judge' : 'deterministic' });
  });

  app.get('/api/version', (_req, res) => res.json({ service: 'agent-eval-studio', version: VERSION }));

  app.get('/api/stats', (_req, res) => {
    const totals = db.prepare(`SELECT (SELECT COUNT(*) FROM datasets) AS datasets,
      (SELECT COUNT(*) FROM cases) AS cases, (SELECT COUNT(*) FROM runs) AS runs,
      (SELECT COALESCE(AVG(avg_score),0) FROM runs) AS avgScore,
      (SELECT COALESCE(AVG(pass_rate),0) FROM runs) AS avgPassRate,
      (SELECT COALESCE(AVG(avg_latency_ms),0) FROM runs) AS avgLatencyMs`).get();
    const trend = db.prepare(`SELECT r.id, r.created_at, r.avg_score, r.pass_rate, r.avg_latency_ms, d.name AS dataset
      FROM runs r JOIN datasets d ON d.id = r.dataset_id ORDER BY r.id DESC LIMIT 20`).all().reverse();
    res.json({ totals, trend });
  });

  app.get('/api/datasets', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const rows = db.prepare(`SELECT d.*, COUNT(c.id) AS case_count,
        (SELECT avg_score FROM runs WHERE dataset_id = d.id ORDER BY id DESC LIMIT 1) AS latest_score,
        (SELECT pass_rate FROM runs WHERE dataset_id = d.id ORDER BY id DESC LIMIT 1) AS latest_pass_rate
      FROM datasets d LEFT JOIN cases c ON c.dataset_id = d.id
      WHERE (? = '' OR d.name LIKE '%' || ? || '%' OR d.description LIKE '%' || ? || '%' OR d.tags LIKE '%' || ? || '%')
      GROUP BY d.id ORDER BY d.id DESC`).all(q, q, q, q);
    res.json(rows);
  });

  app.post('/api/datasets', (req, res) => {
    const { name, description = '', tags = '' } = req.body ?? {};
    if (!name?.trim()) return res.status(400).json({ error: 'name is required' });
    const id = Number(db.prepare('INSERT INTO datasets (name, description, tags) VALUES (?, ?, ?)').run(name.trim(), description, tags).lastInsertRowid);
    res.status(201).json(db.prepare('SELECT * FROM datasets WHERE id = ?').get(id));
  });

  app.post('/api/datasets/import', (req, res) => {
    try {
      res.status(201).json(importDataset(db, req.body));
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'import failed' });
    }
  });

  app.get('/api/datasets/:id/export', (req, res) => {
    const data = exportDataset(db, Number(req.params.id));
    if (!data) return res.status(404).json({ error: 'dataset not found' });
    const slug = data.dataset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dataset';
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.agent-eval.json"`);
    res.json(data);
  });

  app.get('/api/datasets/:id', (req, res) => {
    const dataset = db.prepare('SELECT * FROM datasets WHERE id = ?').get(req.params.id) as any;
    if (!dataset) return res.status(404).json({ error: 'dataset not found' });
    const cases = db.prepare('SELECT * FROM cases WHERE dataset_id = ? ORDER BY id').all(req.params.id);
    const runs = db.prepare('SELECT * FROM runs WHERE dataset_id = ? ORDER BY id DESC').all(req.params.id);
    res.json({ ...dataset, cases, runs });
  });

  app.delete('/api/datasets/:id', (req, res) => {
    const info = db.prepare('DELETE FROM datasets WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'dataset not found' });
    res.status(204).end();
  });

  app.post('/api/datasets/:id/cases', (req, res) => {
    const dataset = db.prepare('SELECT id FROM datasets WHERE id = ?').get(req.params.id);
    if (!dataset) return res.status(404).json({ error: 'dataset not found' });
    const { question, expectedAnswer, candidateAnswer = '', retrievedContext = '' } = req.body ?? {};
    if (!question?.trim() || !expectedAnswer?.trim()) return res.status(400).json({ error: 'question and expectedAnswer are required' });
    const id = Number(db.prepare('INSERT INTO cases (dataset_id, question, expected_answer, candidate_answer, retrieved_context) VALUES (?, ?, ?, ?, ?)')
      .run(req.params.id, question.trim(), expectedAnswer.trim(), candidateAnswer, retrievedContext).lastInsertRowid);
    res.status(201).json(db.prepare('SELECT * FROM cases WHERE id = ?').get(id));
  });

  app.patch('/api/cases/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM cases WHERE id = ?').get(req.params.id) as any;
    if (!existing) return res.status(404).json({ error: 'case not found' });
    const { question, expectedAnswer, candidateAnswer, retrievedContext } = req.body ?? {};
    const next = {
      question: question ?? existing.question,
      expected_answer: expectedAnswer ?? existing.expected_answer,
      candidate_answer: candidateAnswer ?? existing.candidate_answer,
      retrieved_context: retrievedContext ?? existing.retrieved_context,
    };
    if (!String(next.question).trim() || !String(next.expected_answer).trim()) {
      return res.status(400).json({ error: 'question and expectedAnswer are required' });
    }
    db.prepare('UPDATE cases SET question = ?, expected_answer = ?, candidate_answer = ?, retrieved_context = ? WHERE id = ?')
      .run(String(next.question).trim(), String(next.expected_answer).trim(), next.candidate_answer, next.retrieved_context, req.params.id);
    res.json(db.prepare('SELECT * FROM cases WHERE id = ?').get(req.params.id));
  });

  app.delete('/api/cases/:id', (req, res) => {
    const info = db.prepare('DELETE FROM cases WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'case not found' });
    res.status(204).end();
  });

  app.post('/api/datasets/:id/runs', (req, res) => {
    try {
      const run = runEvaluation(db, Number(req.params.id), String(req.body?.label ?? ''));
      res.status(201).json(run);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'run failed' });
    }
  });

  // Live mode: send each question to an HTTP agent endpoint and score the
  // answers it returns (measured latency, optional returned context).
  app.post('/api/datasets/:id/runs/live', async (req, res) => {
    try {
      const endpointUrl = validateAgentUrl(req.body?.endpointUrl);
      const dataset = db.prepare('SELECT id FROM datasets WHERE id = ?').get(req.params.id);
      if (!dataset) return res.status(404).json({ error: 'dataset not found' });
      const cases = db.prepare('SELECT id, question FROM cases WHERE dataset_id = ? ORDER BY id').all(req.params.id) as any[];
      if (cases.length === 0) return res.status(400).json({ error: 'Dataset has no cases to evaluate' });
      const overrides = new Map<number, { candidateAnswer: string; retrievedContext?: string; latencyMs: number }>();
      for (const c of cases) overrides.set(c.id, await askLiveAgent(endpointUrl, c.question, c.id, opts.fetchFn));
      const run = runEvaluation(db, Number(req.params.id), String(req.body?.label ?? 'live'), overrides);
      res.status(201).json(run);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'live run failed' });
    }
  });

  app.get('/api/runs', (req, res) => {
    const datasetId = req.query.datasetId ? String(req.query.datasetId) : undefined;
    const rows = datasetId
      ? db.prepare('SELECT r.*, d.name AS dataset FROM runs r JOIN datasets d ON d.id=r.dataset_id WHERE r.dataset_id=? ORDER BY r.id DESC').all(datasetId)
      : db.prepare('SELECT r.*, d.name AS dataset FROM runs r JOIN datasets d ON d.id=r.dataset_id ORDER BY r.id DESC LIMIT 50').all();
    res.json(rows);
  });

  app.get('/api/runs/:id/export.csv', (req, res) => {
    const csv = runResultsCsv(db, Number(req.params.id));
    if (!csv) return res.status(404).json({ error: 'run not found' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="run-${req.params.id}-results.csv"`);
    res.send(csv);
  });

  app.get('/api/runs/:id/compare', (req, res) => {
    const against = req.query.against ? Number(req.query.against) : undefined;
    const comparison = compareRuns(db, Number(req.params.id), against);
    if (!comparison) return res.status(404).json({ error: 'run not found' });
    res.json(comparison);
  });

  app.get('/api/runs/:id', (req, res) => {
    const run = getRun(db, Number(req.params.id));
    if (!run) return res.status(404).json({ error: 'run not found' });
    res.json(run);
  });

  // Unknown API routes stay JSON 404s (never swallowed by the SPA fallback).
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

  // Production mode: serve the built frontend from this same server/port,
  // with an SPA fallback so client-side routes survive a refresh.
  const frontendDist = opts.frontendDist ?? config.frontendDist ?? defaultFrontendDist;
  const indexHtml = path.join(frontendDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(frontendDist));
    app.get('*', (_req, res) => res.sendFile(indexHtml));
  }

  return app;
}
