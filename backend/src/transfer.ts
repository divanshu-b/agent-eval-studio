import type { Db } from './db.js';

/**
 * Portable dataset format for import/export. Deliberately plain JSON so
 * evaluators can generate it from their own pipelines, diff it in git, and
 * move datasets between AgentEval Studio instances.
 */
export const EXPORT_FORMAT = 'agent-eval-studio/dataset';
export const EXPORT_VERSION = 1;

export interface ExportedCase {
  question: string;
  expectedAnswer: string;
  candidateAnswer: string;
  retrievedContext: string;
}

export function exportDataset(db: Db, datasetId: number) {
  const dataset = db.prepare('SELECT * FROM datasets WHERE id = ?').get(datasetId) as any;
  if (!dataset) return null;
  const cases = (db.prepare('SELECT * FROM cases WHERE dataset_id = ? ORDER BY id').all(datasetId) as any[]).map(
    (c): ExportedCase => ({
      question: c.question,
      expectedAnswer: c.expected_answer,
      candidateAnswer: c.candidate_answer,
      retrievedContext: c.retrieved_context,
    }),
  );
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    dataset: { name: dataset.name, description: dataset.description, tags: dataset.tags },
    cases,
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Accepts the export format, or a bare { name, description, tags, cases }. */
export function importDataset(db: Db, payload: any) {
  const meta = payload?.dataset ?? payload ?? {};
  const name = str(meta.name).trim();
  if (!name) throw new Error('dataset name is required');
  const rawCases = payload?.cases ?? meta.cases ?? [];
  if (!Array.isArray(rawCases)) throw new Error('cases must be an array');
  const cases: ExportedCase[] = rawCases.map((c: any, i: number) => {
    const question = str(c?.question).trim();
    const expectedAnswer = str(c?.expectedAnswer ?? c?.expected_answer).trim();
    if (!question || !expectedAnswer) throw new Error(`case ${i + 1}: question and expectedAnswer are required`);
    return {
      question,
      expectedAnswer,
      candidateAnswer: str(c?.candidateAnswer ?? c?.candidate_answer),
      retrievedContext: str(c?.retrievedContext ?? c?.retrieved_context),
    };
  });

  db.exec('BEGIN');
  try {
    const id = Number(
      db.prepare('INSERT INTO datasets (name, description, tags) VALUES (?, ?, ?)')
        .run(name, str(meta.description), str(meta.tags)).lastInsertRowid,
    );
    const ins = db.prepare(
      'INSERT INTO cases (dataset_id, question, expected_answer, candidate_answer, retrieved_context) VALUES (?, ?, ?, ?, ?)',
    );
    for (const c of cases) ins.run(id, c.question, c.expectedAnswer, c.candidateAnswer, c.retrievedContext);
    db.exec('COMMIT');
    return { id, name, caseCount: cases.length };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Per-case run results as CSV, for spreadsheets and offline analysis. */
export function runResultsCsv(db: Db, runId: number): string | null {
  const run = db.prepare(
    'SELECT r.*, d.name AS dataset FROM runs r JOIN datasets d ON d.id = r.dataset_id WHERE r.id = ?',
  ).get(runId) as any;
  if (!run) return null;
  const results = db.prepare(
    `SELECT r.*, c.question, c.expected_answer, c.candidate_answer
     FROM results r JOIN cases c ON c.id = r.case_id WHERE r.run_id = ? ORDER BY r.score ASC`,
  ).all(runId) as any[];
  const header = [
    'run_id', 'dataset', 'case_id', 'question', 'expected_answer', 'candidate_answer',
    'score', 'passed', 'exact_match', 'keyword_f1', 'context_grounding',
    'citation_present', 'simulated_latency_ms',
  ];
  const lines = results.map((r) => [
    run.id, run.dataset, r.case_id, r.question, r.expected_answer, r.candidate_answer,
    r.score.toFixed(4), r.passed ? 'PASS' : 'FAIL', r.exact_match,
    r.keyword_f1.toFixed(4), r.context_grounding.toFixed(4), r.citation_present,
    r.simulated_latency_ms,
  ].map(csvCell).join(','));
  return [header.join(','), ...lines].join('\n') + '\n';
}
