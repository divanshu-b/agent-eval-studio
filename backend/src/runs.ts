import type { Db } from './db.js';
import { evaluateCase } from './evaluator.js';

export function runEvaluation(db: Db, datasetId: number, label = '') {
  const cases = db.prepare('SELECT * FROM cases WHERE dataset_id = ? ORDER BY id').all(datasetId) as any[];
  if (cases.length === 0) throw new Error('Dataset has no cases to evaluate');
  const scored = cases.map((c) => ({
    caseId: c.id,
    ...evaluateCase({ question: c.question, expectedAnswer: c.expected_answer, candidateAnswer: c.candidate_answer, retrievedContext: c.retrieved_context }),
  }));
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const run = db.prepare('INSERT INTO runs (dataset_id, label, avg_score, pass_rate, avg_latency_ms) VALUES (?, ?, ?, ?, ?)')
    .run(datasetId, label, avg(scored.map((s) => s.score)), avg(scored.map((s) => (s.passed ? 1 : 0))), avg(scored.map((s) => s.simulatedLatencyMs)));
  const runId = Number(run.lastInsertRowid);
  const ins = db.prepare(`INSERT INTO results (run_id, case_id, score, passed, exact_match, keyword_f1, citation_present, context_grounding, simulated_latency_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const s of scored) ins.run(runId, s.caseId, s.score, s.passed ? 1 : 0, s.exactMatch ? 1 : 0, s.keywordF1, s.citationPresent ? 1 : 0, s.contextGrounding, s.simulatedLatencyMs);
  return getRun(db, runId);
}

export function getRun(db: Db, runId: number) {
  const run = db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as any;
  if (!run) return null;
  const results = db.prepare(`SELECT r.*, c.question, c.expected_answer, c.candidate_answer
    FROM results r JOIN cases c ON c.id = r.case_id WHERE r.run_id = ? ORDER BY r.score ASC`).all(runId);
  return { ...run, results };
}
