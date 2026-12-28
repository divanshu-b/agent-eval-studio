// Node's built-in SQLite (node:sqlite) — zero native dependencies to install.
// Loaded via createRequire so bundlers/test runners leave the builtin alone.
import { createRequire } from 'node:module';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export const DB_PATH = config.dbPath;

export function openDb(dbPath: string = DB_PATH) {
  // Make sure the parent directory exists (e.g. a fresh /data volume).
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS datasets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      expected_answer TEXT NOT NULL,
      candidate_answer TEXT NOT NULL DEFAULT '',
      retrieved_context TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT '',
      avg_score REAL NOT NULL,
      pass_rate REAL NOT NULL,
      avg_latency_ms REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      score REAL NOT NULL,
      passed INTEGER NOT NULL,
      exact_match INTEGER NOT NULL,
      keyword_f1 REAL NOT NULL,
      citation_present INTEGER NOT NULL,
      context_grounding REAL NOT NULL,
      simulated_latency_ms INTEGER NOT NULL
    );
  `);
  return db;
}
export type Db = ReturnType<typeof openDb>;
