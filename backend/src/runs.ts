import type { Db } from './db.js';
import { evaluateCase } from './evaluator.js';

export interface CandidateOverride { candidateAnswer: string; retrievedContext?: string; latencyMs?: number }

export function runEvaluation(db: Db, datasetId: number, label = '', overrides?: Map<number, CandidateOverride>) {
  const cases = db.prepare('SELECT * FROM cases WHERE dataset_id = ? ORDER BY id').all(datasetId) as any[];
  if (cases.length === 0) throw new Error('Dataset has no cases to evaluate');
  const scored = cases.map((c) => {
    const o = overrides?.get(c.id);
    const breakdown = evaluateCase({
      question: c.question, expectedAnswer: c.expected_answer,
      candidateAnswer: o?.candidateAnswer ?? c.candidate_answer,
      retrievedContext: o?.retrievedContext ?? c.retrieved_context,
    });
    // Live runs record measured agent latency instead of the simulated value.
    return { caseId: c.id, ...breakdown, simulatedLatencyMs: o?.latencyMs ?? breakdown.simulatedLatencyMs };
  });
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

/**
 * Compare a run against an earlier run of the same dataset (default: the
 * immediately previous run). This is the regression check: which cases
 * flipped pass->fail, and did pass rate / average score drop?
 */
export function compareRuns(db: Db, runId: number, againstId?: number) {
  const current = getRun(db, runId) as any;
  if (!current) return null;
  const baselineRow = againstId
    ? db.prepare('SELECT * FROM runs WHERE id = ? AND dataset_id = ?').get(againstId, current.dataset_id) as any
    : db.prepare('SELECT * FROM runs WHERE dataset_id = ? AND id < ? ORDER BY id DESC LIMIT 1').get(current.dataset_id, runId) as any;
  if (!baselineRow) return { current: summarize(current), baseline: null, regressed: false, cases: [] };
  const baseline = getRun(db, baselineRow.id) as any;
  const before = new Map<number, any>(baseline.results.map((r: any) => [r.case_id, r]));
  const cases = current.results.map((r: any) => {
    const b = before.get(r.case_id);
    return {
      caseId: r.case_id,
      question: r.question,
      scoreBefore: b?.score ?? null,
      scoreAfter: r.score,
      scoreDelta: b ? round3(r.score - b.score) : null,
      passedBefore: b ? Boolean(b.passed) : null,
      passedAfter: Boolean(r.passed),
      flippedToFail: Boolean(b?.passed) && !r.passed,
      flippedToPass: b ? !b.passed && Boolean(r.passed) : false,
    };
  });
  const passRateDelta = round3(current.pass_rate - baseline.pass_rate);
  const avgScoreDelta = round3(current.avg_score - baseline.avg_score);
  return {
    current: summarize(current),
    baseline: summarize(baseline),
    passRateDelta,
    avgScoreDelta,
    latencyDeltaMs: Math.round(current.avg_latency_ms - baseline.avg_latency_ms),
    // Any pass-rate drop, or a >=5pt average-score drop, counts as a regression.
    regressed: passRateDelta < 0 || avgScoreDelta <= -0.05,
    flippedToFail: cases.filter((c: any) => c.flippedToFail).length,
    flippedToPass: cases.filter((c: any) => c.flippedToPass).length,
    cases,
  };
}
function summarize(run: any) {
  return { id: run.id, datasetId: run.dataset_id, label: run.label, avgScore: round3(run.avg_score), passRate: round3(run.pass_rate), avgLatencyMs: Math.round(run.avg_latency_ms), createdAt: run.created_at };
}
function round3(n: number): number { return Math.round(n * 1000) / 1000; }
