# AgentEval Studio

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](https://nodejs.org)

A full-stack studio for evaluating **AI agent and RAG responses** — build golden datasets, run a deterministic evaluator, and track scores, pass rates and latency over time.

Built by [Divanshu Bansal](https://github.com/divanshu-b), a Senior Software Engineer working on AI agents. The scoring model mirrors how production agent teams sanity-check RAG quality before wiring up an LLM-as-judge: is the answer close to the expected answer, is it grounded in the retrieved context, and does it cite its sources?

## Features

- **Datasets & cases** — CRUD for evaluation datasets; each case holds a question, expected answer, candidate (agent) answer and the retrieved context it should be grounded in
- **Deterministic evaluator** — exact-match detection, keyword-overlap F1, context-grounding ratio, citation detection, simulated latency; weighted score with a 70% pass threshold
- **Runs & history** — every evaluation is persisted; compare score / pass-rate / latency trends across runs, with a regression endpoint that flags pass-rate drops and cases that flipped pass→fail
- **Optional LLM-as-judge** — bring your own key (`JUDGE_API_KEY`) to layer semantic correctness + groundedness grading from any OpenAI-compatible endpoint on top of the deterministic score; off by default, key never persisted
- **Dashboard** — summary stats, score-trend and latency charts (Recharts), recent runs
- **Search & filter** datasets by name, description or tag
- **Import / export** — move datasets between instances (or generate them from your own pipeline) as portable JSON; download per-case run results as CSV for spreadsheets
- **Demo mode** — realistic support-agent, coding-agent and sales-copilot datasets seeded on first run, including deliberately failing (hallucinated) answers so pass/fail is visible immediately (`SEED_DEMO=false` for a blank workspace)
- **One-process production mode** — the Express server serves the built frontend and API on a single port; Docker image and Compose file included
- **Live agent endpoint mode** — POST each case question to your HTTP agent (`{question, caseId}` → `{answer, context?}`) and score the real answers with measured latency, instead of stored candidates
- **Tests** — Vitest unit tests for the evaluator/judge/live mode, Supertest API tests (run `npm test`)

## Demo snapshot

![AgentEval Studio demo snapshot](docs/demo-snapshot.svg)

> Seeded demo: 3 datasets / 8 cases with deliberately hallucinated answers, so PASS/FAIL, score trends and regression flips are visible on first run (`docker compose up --build`, then http://localhost:4000).

## Architecture

```mermaid
flowchart LR
  UI[React + TypeScript + Vite<br/>dashboard · datasets · run detail]
  API[Express REST API<br/>Node.js + TypeScript]
  EVAL[Evaluator<br/>F1 · grounding · citations · latency]
  DB[(SQLite<br/>node:sqlite)]
  UI -- "/api (Vite proxy in dev)" --> API
  API --> EVAL
  API --> DB
  EVAL -- "scores + pass/fail" --> DB
```

Monorepo with npm workspaces: `frontend/` and `backend/` share one install and one CI pipeline.

## Scoring model

| Signal | Weight | What it measures |
| --- | --- | --- |
| Keyword F1 | 55% | Token overlap between candidate and expected answer |
| Context grounding | 30% | Share of candidate tokens present in retrieved context (hallucination proxy) |
| Citation bonus | 15% | `[1]`-style citation, `Source:` line, or URL present |
| Exact match | — | Normalized exact match short-circuits to 100% |

Latency is simulated deterministically from input size so demos and tests are reproducible without calling a live model.

## Try the demo

One command, with Docker:

```bash
docker compose up --build   # then open http://localhost:4000
```

Demo datasets (with baseline runs) are seeded on first start, so the dashboard, pass/fail breakdowns and charts are populated immediately. Data persists in a Docker volume across restarts.

Or without Docker (requires Node.js ≥ 22 — the built-in `node:sqlite` means no native modules to compile):

```bash
npm install
npm run build
npm start          # API + web app together on http://localhost:4000
```

For development with hot reload:

```bash
npm run dev        # API on :4000, web app on http://localhost:5173
npm test           # backend unit + API tests
```

Delete `backend/agent-eval.db` to reset the demo data, or set `SEED_DEMO=false` to start blank.

## Deploy

The app is a single Node process serving both the API and the built frontend, configured entirely by environment variables (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | Port for the API + frontend |
| `DB_PATH` | `backend/agent-eval.db` | SQLite file — point at a persistent volume/disk |
| `SEED_DEMO` | `true` | Seed demo datasets on first run |
| `FRONTEND_DIST` | `frontend/dist` | Override for the built-frontend directory |

**Render** — New Web Service from this repo, Docker runtime (or Node: build `npm ci && npm run build`, start `npm start`). Add a persistent disk mounted at `/var/data` and set `DB_PATH=/var/data/agent-eval.db`. Health check path: `/api/health`.

**Railway** — Deploy from the GitHub repo; the `Dockerfile` is detected automatically. Add a volume mounted at `/data` and set `DB_PATH=/data/agent-eval.db` (`PORT` is provided by Railway).

**Fly.io** — `fly launch` picks up the `Dockerfile`; then `fly volumes create data`, mount it at `/data` in `fly.toml` (`[[mounts]] source = "data", destination = "/data"`), set `DB_PATH=/data/agent-eval.db`, and keep `internal_port = 4000`.

**Any Docker host** — `docker build -t agent-eval-studio . && docker run -p 4000:4000 -v agent-eval-data:/data agent-eval-studio`.

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check (status, version, uptime; 503 if the DB is unreachable) |
| GET | `/api/version` | Service name and version |
| GET | `/api/stats` | Totals + run trend for the dashboard |
| GET | `/api/datasets?q=` | List/search datasets with latest score |
| POST | `/api/datasets` | Create dataset |
| GET | `/api/datasets/:id` | Dataset with cases and runs |
| DELETE | `/api/datasets/:id` | Delete dataset (cascades) |
| POST | `/api/datasets/:id/cases` | Add a case |
| DELETE | `/api/cases/:id` | Delete a case |
| POST | `/api/datasets/import` | Import a dataset from exported JSON |
| GET | `/api/datasets/:id/export` | Download dataset as portable JSON |
| POST | `/api/datasets/:id/runs` | Run evaluation on stored candidate answers |
| POST | `/api/datasets/:id/runs/live` | Live mode: `{endpointUrl}` — POST each question to an HTTP agent, score returned answers with measured latency |
| GET | `/api/runs/:id/export.csv` | Download per-case run results as CSV |
| GET | `/api/runs?datasetId=` | List runs |
| GET | `/api/runs/:id` | Run detail with per-case breakdown |
| GET | `/api/runs/:id/compare?against=` | Regression comparison vs previous (or given) run: deltas + flipped cases |
| GET | `/api/judge/status` | Whether the optional LLM judge is configured (never returns the key) |

## Design decisions

- **`node:sqlite` over an ORM/native driver** — zero install friction, real SQL, and the schema is small enough that hand-written queries stay readable. Swapping in Postgres later only touches `backend/src/db.ts`.
- **Deterministic evaluator first** — an LLM-as-judge is powerful but non-reproducible and costs money per run. Cheap lexical/grounding signals catch most regressions in CI; the judge can be layered on as an optional scorer.
- **Scores persisted per run** — evaluation is only useful as a trend. Every run stores its full per-case breakdown so regressions can be diffed, not just noticed.
- **No auth (yet)** — this is a local/single-team tool; adding auth before multi-tenancy would be premature.

## Roadmap

- [x] LLM-as-judge scorer (pluggable, bring-your-own API key)
- [x] Import datasets from JSON; export datasets (JSON) and run reports (CSV)
- [x] Regression comparison when pass rate drops between runs (`/api/runs/:id/compare`)
- [x] Live agent endpoint mode: send questions to an HTTP agent instead of stored candidate answers
- [ ] Auth + multi-user workspaces

## License

MIT © Divanshu Bansal
