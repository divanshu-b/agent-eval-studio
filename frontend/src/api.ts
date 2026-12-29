export interface Dataset { id: number; name: string; description: string; tags: string; case_count?: number; latest_score?: number | null; latest_pass_rate?: number | null; cases?: EvalCase[]; runs?: Run[]; }
export interface EvalCase { id: number; dataset_id: number; question: string; expected_answer: string; candidate_answer: string; retrieved_context: string; }
export interface Run { id: number; dataset_id: number; label: string; avg_score: number; pass_rate: number; avg_latency_ms: number; created_at: string; dataset?: string; results?: Result[]; }
export interface Result { id: number; case_id: number; question: string; expected_answer: string; candidate_answer: string; score: number; passed: number; keyword_f1: number; citation_present: number; context_grounding: number; simulated_latency_ms: number; }
export interface Stats { totals: { datasets: number; cases: number; runs: number; avgScore: number; avgPassRate: number; avgLatencyMs: number }; trend: Array<{ id: number; dataset: string; avg_score: number; pass_rate: number; avg_latency_ms: number; created_at: string }>; }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.status === 204 ? (undefined as T) : res.json();
}
export const api = {
  stats: () => req<Stats>('/api/stats'),
  datasets: (q = '') => req<Dataset[]>(`/api/datasets?q=${encodeURIComponent(q)}`),
  dataset: (id: number) => req<Dataset>(`/api/datasets/${id}`),
  createDataset: (body: object) => req<Dataset>('/api/datasets', { method: 'POST', body: JSON.stringify(body) }),
  deleteDataset: (id: number) => req<void>(`/api/datasets/${id}`, { method: 'DELETE' }),
  addCase: (id: number, body: object) => req<EvalCase>(`/api/datasets/${id}/cases`, { method: 'POST', body: JSON.stringify(body) }),
  updateCase: (caseId: number, body: object) => req<EvalCase>(`/api/cases/${caseId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCase: (id: number) => req<void>(`/api/cases/${id}`, { method: 'DELETE' }),
  run: (id: number) => req<Run>(`/api/datasets/${id}/runs`, { method: 'POST', body: JSON.stringify({ label: 'manual' }) }),
  runLive: (id: number, endpointUrl: string) => req<Run>(`/api/datasets/${id}/runs/live`, { method: 'POST', body: JSON.stringify({ endpointUrl, label: 'live' }) }),
  runs: () => req<Run[]>('/api/runs'),
  runDetail: (id: number) => req<Run>(`/api/runs/${id}`),
  importDataset: (payload: unknown) => req<{ id: number; name: string; caseCount: number }>('/api/datasets/import', { method: 'POST', body: JSON.stringify(payload) }),
};
export const pct = (n?: number | null) => (n == null ? '—' : `${Math.round(n * 100)}%`);

/** Trigger a browser download from an API endpoint that returns a file. */
export function download(path: string) {
  const a = document.createElement('a');
  a.href = path;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
