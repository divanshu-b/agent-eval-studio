import { openDb, type Db } from './db.js';
import { SEED } from './seedData.js';
import { runEvaluation } from './runs.js';

export function seedIfEmpty(db: Db): boolean {
  const row = db.prepare('SELECT COUNT(*) AS n FROM datasets').get() as { n: number };
  if (row.n > 0) return false;
  const insD = db.prepare('INSERT INTO datasets (name, description, tags) VALUES (?, ?, ?)');
  const insC = db.prepare('INSERT INTO cases (dataset_id, question, expected_answer, candidate_answer, retrieved_context) VALUES (?, ?, ?, ?, ?)');
  for (const d of SEED) {
    const id = Number(insD.run(d.name, d.description, d.tags).lastInsertRowid);
    for (const c of d.cases) insC.run(id, c.question, c.expectedAnswer, c.candidateAnswer, c.retrievedContext);
    runEvaluation(db, id, 'baseline');
  }
  return true;
}

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  const db = openDb();
  console.log(seedIfEmpty(db) ? 'Seeded demo datasets.' : 'Database already has data; nothing seeded.');
}
