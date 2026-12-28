# AgentEval Studio

A full-stack studio for evaluating **AI agent and RAG responses** — build golden datasets, run a deterministic evaluator, and track scores, pass rates and latency over time.

Built by [Divanshu Bansal](https://github.com/Divanshu-Bansal), a Senior Software Engineer working on AI agents. The scoring model mirrors how production agent teams sanity-check RAG quality before wiring up an LLM-as-judge: is the answer close to the expected answer, is it grounded in the retrieved context, and does it cite its sources?

## Features

- **Datasets & cases** — CRUD for evaluation datasets; each case holds a question, expected answer, candidate (agent) answer and the retrieved context it should be grounded in
- **Deterministic evaluator** — exact-match detection, keyword-overlap F1, context-grounding ratio, citation detection, simulated latency; weighted score with a 70% pass threshold
- **Runs & history** — every evaluation is persisted; compare score / pass-rate / latency trends across runs
- **Dashboard** — summary stats, score-trend and latency charts (Recharts), recent runs
- **Search & filter** datasets by name, description or tag
- **Seed data** — realistic support-agent, coding-agent and sales-copilot datasets, including deliberately failing (hallucinated) answers so pass/fail is visible immediately
- **Tests + CI** — Vitest unit tests for the evaluator, Supertest API tests, GitHub Actions on every push/PR

## Screenshots

<!-- TODO: add screenshots
![Dashboard](docs/screenshots/dashboard.png)
![Dataset detail](docs/screenshots/dataset.png)
![Run detail](docs/screenshots/run.png)
-->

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

## Getting started

Requires Node.js ≥ 22 (uses the built-in `node:sqlite`, so there are no native modules to compile).

```bash
npm install
npm run dev        # API on :4000, web app on http://localhost:5173
```

The API seeds demo datasets (with a baseline run each) on first start. Delete `backend/agent-eval.db` to reset.

```bash
npm test           # backend unit + API tests
npm run build      # type-check and build both packages
```

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/stats` | Totals + run trend for the dashboard |
| GET | `/api/datasets?q=` | List/search datasets with latest score |
| POST | `/api/datasets` | Create dataset |
| GET | `/api/datasets/:id` | Dataset with cases and runs |
| DELETE | `/api/datasets/:id` | Delete dataset (cascades) |
| POST | `/api/datasets/:id/cases` | Add a case |
| DELETE | `/api/cases/:id` | Delete a case |
| POST | `/api/datasets/:id/runs` | Run evaluation, returns scored results |
| GET | `/api/runs?datasetId=` | List runs |
| GET | `/api/runs/:id` | Run detail with per-case breakdown |

## Design decisions

- **`node:sqlite` over an ORM/native driver** — zero install friction, real SQL, and the schema is small enough that hand-written queries stay readable. Swapping in Postgres later only touches `backend/src/db.ts`.
- **Deterministic evaluator first** — an LLM-as-judge is powerful but non-reproducible and costs money per run. Cheap lexical/grounding signals catch most regressions in CI; the judge can be layered on as an optional scorer.
- **Scores persisted per run** — evaluation is only useful as a trend. Every run stores its full per-case breakdown so regressions can be diffed, not just noticed.
- **No auth (yet)** — this is a local/single-team tool; adding auth before multi-tenancy would be premature.

## Roadmap

- [ ] LLM-as-judge scorer (pluggable, bring-your-own API key)
- [ ] Import cases from CSV/JSON; export run reports
- [ ] Regression alerts when pass rate drops between runs
- [ ] Live agent endpoint mode: send questions to an HTTP agent instead of stored candidate answers
- [ ] Auth + multi-user workspaces

## License

MIT © Divanshu Bansal
