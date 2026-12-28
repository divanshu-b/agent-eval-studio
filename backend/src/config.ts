import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Runtime configuration, all via environment variables (see .env.example).
 * Defaults keep `npm run dev` / `npm start` working with zero setup.
 */
export const VERSION = '1.0.0';

export const config = {
  /** Port the single production server (API + frontend) listens on. */
  port: Number(process.env.PORT ?? 4000),
  /** SQLite database file. Point this at a persistent volume in production. */
  dbPath: process.env.DB_PATH ?? path.join(backendDir, 'agent-eval.db'),
  /** Optional override for the built-frontend directory served in production. */
  frontendDist: process.env.FRONTEND_DIST,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  /**
   * Seed demo datasets (with baseline runs) on first run against an empty
   * database, so a fresh deploy is explorable immediately. Set
   * SEED_DEMO=false to start with a blank workspace instead.
   */
  seedDemo: !['false', '0', 'no'].includes((process.env.SEED_DEMO ?? 'true').toLowerCase()),
};
