import { useCallback, useEffect, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, BarChart, Bar } from 'recharts';
import { api, download, pct, type Dataset, type Run, type Stats } from './api';

type View = { kind: 'dashboard' } | { kind: 'datasets' } | { kind: 'dataset'; id: number } | { kind: 'run'; id: number };

export default function App() {
  const [view, setView] = useState<View>({ kind: 'dashboard' });
  const [error, setError] = useState('');
  const guard = async (fn: () => Promise<void>) => { try { setError(''); await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); } };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">AgentEval<span> Studio</span></div>
        <p className="tagline">Evaluate AI agent &amp; RAG responses against expected answers, retrieved context and citations.</p>
        <nav className="nav">
          <button className={view.kind === 'dashboard' ? 'active' : ''} onClick={() => setView({ kind: 'dashboard' })}>Dashboard</button>
          <button className={view.kind !== 'dashboard' ? 'active' : ''} onClick={() => setView({ kind: 'datasets' })}>Datasets</button>
        </nav>
      </aside>
      <main className="main">
        {error && <div className="error">{error}</div>}
        {view.kind === 'dashboard' && <Dashboard go={setView} guard={guard} />}
        {view.kind === 'datasets' && <Datasets go={setView} guard={guard} />}
        {view.kind === 'dataset' && <DatasetDetail id={view.id} go={setView} guard={guard} />}
        {view.kind === 'run' && <RunDetail id={view.id} go={setView} guard={guard} />}
      </main>
    </div>
  );
}

type Props = { go: (v: View) => void; guard: (fn: () => Promise<void>) => Promise<void> };

function Dashboard({ go, guard }: Props) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  useEffect(() => { guard(async () => { setStats(await api.stats()); setRuns(await api.runs()); }); }, []);
  if (!stats) return <p className="muted">Loading dashboard…</p>;
  const trend = stats.trend.map((t) => ({ name: `#${t.id}`, score: Math.round(t.avg_score * 100), passRate: Math.round(t.pass_rate * 100), latency: Math.round(t.avg_latency_ms) }));
  return (<>
    <h1>Evaluation dashboard</h1>
    <p className="sub">Score = keyword F1 (55%) + context grounding (30%) + citation bonus (15%). Pass threshold 70%.</p>
    {stats.totals.datasets === 0 ? (
      <div className="card empty"><h3>No datasets yet</h3>
        <p className="muted">Create your first golden dataset, add cases with expected and candidate answers, then run an evaluation.</p>
        <button className="btn" onClick={() => go({ kind: 'datasets' })}>Create a dataset</button></div>
    ) : (
      <div className="card demo-note"><strong>Try the demo:</strong> the seeded datasets include deliberately hallucinated answers, so FAIL cases are visible right away. Open a dataset, tweak a candidate answer, and re-run to watch the score move.</div>
    )}
    <div className="grid">
      <div className="card"><div className="label">Datasets</div><div className="stat">{stats.totals.datasets}</div></div>
      <div className="card"><div className="label">Test cases</div><div className="stat">{stats.totals.cases}</div></div>
      <div className="card"><div className="label">Avg score</div><div className="stat">{pct(stats.totals.avgScore)}</div></div>
      <div className="card"><div className="label">Avg pass rate</div><div className="stat">{pct(stats.totals.avgPassRate)}</div></div>
      <div className="card"><div className="label">Avg latency</div><div className="stat">{Math.round(stats.totals.avgLatencyMs)}ms</div></div>
    </div>
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(320px,100%),1fr))' }}>
      <div className="card"><h3>Score trend</h3><ResponsiveContainer width="100%" height={240}><LineChart data={trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis domain={[0, 100]} /><Tooltip /><Line type="monotone" dataKey="score" stroke="#0f766e" strokeWidth={2} /><Line type="monotone" dataKey="passRate" stroke="#b45309" strokeWidth={2} /></LineChart></ResponsiveContainer></div>
      <div className="card"><h3>Latency by run (ms)</h3><ResponsiveContainer width="100%" height={240}><BarChart data={trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Bar dataKey="latency" fill="#134e4a" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
    </div>
    <div className="card"><h3>Recent runs</h3><RunTable runs={runs.slice(0, 8)} go={go} /></div>
  </>);
}

function RunTable({ runs, go }: { runs: Run[]; go: (v: View) => void }) {
  if (!runs.length) return <p className="muted">No runs yet. Open a dataset and run an evaluation.</p>;
  return <div className="table-wrap"><table><thead><tr><th>Run</th><th>Dataset</th><th>Score</th><th>Pass rate</th><th>Latency</th><th>When</th><th /></tr></thead>
    <tbody>{runs.map((r) => <tr key={r.id}><td>#{r.id} {r.label}</td><td>{r.dataset ?? r.dataset_id}</td>
      <td><div className="row"><div className="bar"><div style={{ width: pct(r.avg_score) }} /></div>{pct(r.avg_score)}</div></td>
      <td>{pct(r.pass_rate)}</td><td>{Math.round(r.avg_latency_ms)}ms</td><td className="muted">{r.created_at}</td>
      <td><button className="btn ghost" onClick={() => go({ kind: 'run', id: r.id })}>View</button></td></tr>)}</tbody></table></div>;
}

function Datasets({ go, guard }: Props) {
  const [items, setItems] = useState<Dataset[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', description: '', tags: '' });
  const load = useCallback(() => guard(async () => setItems(await api.datasets(q))), [q]);
  useEffect(() => { load(); }, [load]);
  return (<>
    <h1>Datasets</h1><p className="sub">Golden question sets for your agents. Search by name, description or tag.</p>
    <div className="card row" style={{ marginBottom: 16 }}>
      <div style={{ flex: 1 }}><input aria-label="Search datasets" placeholder="Search datasets… (e.g. billing, rag, coding)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <label className="btn ghost" style={{ cursor: 'pointer' }}>Import JSON
        <input type="file" accept="application/json,.json" hidden onChange={(e) => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (file) guard(async () => { let payload: unknown; try { payload = JSON.parse(await file.text()); } catch { throw new Error('That file is not valid JSON. Export a dataset from AgentEval Studio and import that file.'); } const imported = await api.importDataset(payload); go({ kind: 'dataset', id: imported.id }); });
        }} />
      </label>
    </div>
    {items === null && <p className="muted">Loading datasets…</p>}
    {items !== null && items.length === 0 && (
      <div className="card empty" style={{ marginBottom: 16 }}>
        <h3>{q ? `No datasets match “${q}”` : 'No datasets yet'}</h3>
        <p className="muted">{q ? 'Try a different search, or clear it to see every dataset.' : 'Create your first dataset below — a golden set of questions, expected answers and candidate agent answers.'}</p>
      </div>
    )}
    <div className="grid">{(items ?? []).map((d) => (
      <div className="card" key={d.id}>
        <h3 style={{ marginTop: 0 }}>{d.name}</h3><p className="muted small">{d.description}</p>
        <p className="row">{d.tags.split(',').filter(Boolean).map((t) => <span className="badge tag" key={t}>{t.trim()}</span>)}</p>
        <p className="small">{d.case_count} cases · latest score <strong>{pct(d.latest_score)}</strong> · pass {pct(d.latest_pass_rate)}</p>
        <div className="row"><button className="btn" onClick={() => go({ kind: 'dataset', id: d.id })}>Open</button>
        <button className="btn danger" onClick={() => { if (window.confirm(`Delete dataset "${d.name}" and all its cases and runs?`)) guard(async () => { await api.deleteDataset(d.id); load(); }); }}>Delete</button></div>
      </div>))}
    </div>
    <form className="card" onSubmit={(e) => { e.preventDefault(); guard(async () => { await api.createDataset(form); setForm({ name: '', description: '', tags: '' }); load(); }); }}>
      <h3 style={{ marginTop: 0 }}>New dataset</h3>
      <div className="field"><input aria-label="Dataset name" required placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div className="field"><textarea aria-label="Dataset description" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
      <div className="field"><input aria-label="Dataset tags" placeholder="Tags, comma separated" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} /></div>
      <button className="btn">Create dataset</button>
    </form>
  </>);
}

function DatasetDetail({ id, go, guard }: Props & { id: number }) {
  const [d, setD] = useState<Dataset | null>(null);
  const [form, setForm] = useState({ question: '', expectedAnswer: '', candidateAnswer: '', retrievedContext: '' });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [liveUrl, setLiveUrl] = useState('');
  const load = useCallback(() => guard(async () => setD(await api.dataset(id))), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <p className="muted">Loading…</p>;
  return (<>
    <button className="btn ghost" onClick={() => go({ kind: 'datasets' })}>← Datasets</button>
    <div className="row spread" style={{ marginTop: 16 }}><div><h1>{d.name}</h1><p className="sub">{d.description}</p></div>
      <div className="row">
        <button className="btn ghost" onClick={() => download(`/api/datasets/${id}/export`)}>Export JSON</button>
        <button className="btn" disabled={(d.cases?.length ?? 0) === 0} title={(d.cases?.length ?? 0) === 0 ? 'Add a case before running' : undefined} onClick={() => guard(async () => { const run = await api.run(id); go({ kind: 'run', id: run.id }); })}>▶ Run evaluation</button>
      </div></div>
    <div className="card" style={{ marginBottom: 16 }}><h3 style={{ marginTop: 0 }}>Cases ({d.cases?.length ?? 0})</h3>
      {(d.cases?.length ?? 0) === 0
        ? <div className="empty"><h3>No cases yet</h3><p className="muted">Add your first case below: a question, the expected answer, your agent's candidate answer, and the retrieved context it should be grounded in.</p></div>
        : <div className="table-wrap"><table><thead><tr><th>Question</th><th>Expected</th><th>Candidate answer</th><th /></tr></thead>
      <tbody>{d.cases?.map((c) => <tr key={c.id}><td>{c.question}</td><td className="muted">{c.expected_answer}</td><td>{c.candidate_answer}</td>
        <td><div className="row"><button className="btn ghost" onClick={() => { setEditingId(c.id); setForm({ question: c.question, expectedAnswer: c.expected_answer, candidateAnswer: c.candidate_answer, retrievedContext: c.retrieved_context }); }}>Edit</button>
        <button className="btn danger" onClick={() => { if (window.confirm('Delete this case?')) guard(async () => { if (editingId === c.id) setEditingId(null); await api.deleteCase(c.id); load(); }); }}>Delete</button></div></td></tr>)}</tbody></table></div>}</div>
    <form className="card" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); guard(async () => { if (editingId) await api.updateCase(editingId, form); else await api.addCase(id, form); setEditingId(null); setForm({ question: '', expectedAnswer: '', candidateAnswer: '', retrievedContext: '' }); load(); }); }}>
      <h3 style={{ marginTop: 0 }}>{editingId ? 'Edit case' : 'Add case'}</h3>
      {(['question', 'expectedAnswer', 'candidateAnswer', 'retrievedContext'] as const).map((k) => (
        <div className="field" key={k}><textarea aria-label={k.replace(/([A-Z])/g, ' $1')} required={k === 'question' || k === 'expectedAnswer'} placeholder={k.replace(/([A-Z])/g, ' $1')} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>))}
      <div className="row"><button className="btn">{editingId ? 'Save changes' : 'Add case'}</button>
      {editingId && <button type="button" className="btn ghost" onClick={() => { setEditingId(null); setForm({ question: '', expectedAnswer: '', candidateAnswer: '', retrievedContext: '' }); }}>Cancel</button>}</div>
    </form>
    <div className="card" style={{ marginBottom: 16 }}><h3 style={{ marginTop: 0 }}>Live agent endpoint</h3>
      <p className="muted">POST each question as JSON {"{ question, caseId }"} to your agent; it should reply {"{ answer, context? }"}. Answers are scored with measured latency.</p>
      <div className="row"><input aria-label="Live agent endpoint URL" placeholder="https://your-agent.example.com/answer" value={liveUrl} onChange={(e) => setLiveUrl(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
      <button className="btn" disabled={!liveUrl.trim() || (d.cases?.length ?? 0) === 0} onClick={() => guard(async () => { const run = await api.runLive(id, liveUrl.trim()); go({ kind: 'run', id: run.id }); })}>▶ Run live</button></div></div>
    <div className="card"><h3 style={{ marginTop: 0 }}>Runs</h3><RunTable runs={(d.runs ?? []).map((r) => ({ ...r, dataset: d.name }))} go={go} /></div>
  </>);
}

function RunDetail({ id, go, guard }: Props & { id: number }) {
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => { guard(async () => setRun(await api.runDetail(id))); }, [id]);
  if (!run) return <p className="muted">Loading run…</p>;
  return (<>
    <button className="btn ghost" onClick={() => go({ kind: 'dashboard' })}>← Dashboard</button>
    <h1 style={{ marginTop: 16 }}>Run #{run.id} {run.label && <span className="muted">({run.label})</span>}</h1>
    <div className="row spread"><p className="sub">Avg score {pct(run.avg_score)} · pass rate {pct(run.pass_rate)} · avg latency {Math.round(run.avg_latency_ms)}ms · {run.created_at}</p>
      <button className="btn ghost" onClick={() => download(`/api/runs/${id}/export.csv`)}>Download CSV</button></div>
    <div className="card"><div className="table-wrap"><table><thead><tr><th>Result</th><th>Question</th><th>Candidate</th><th>Score</th><th>F1</th><th>Grounded</th><th>Cited</th><th>Latency</th></tr></thead>
      <tbody>{run.results?.map((r) => <tr key={r.id}>
        <td><span className={`badge ${r.passed ? 'pass' : 'fail'}`}>{r.passed ? 'PASS' : 'FAIL'}</span></td>
        <td>{r.question}<div className="muted small">Expected: {r.expected_answer}</div></td>
        <td>{r.candidate_answer}</td><td><strong>{pct(r.score)}</strong></td><td>{pct(r.keyword_f1)}</td>
        <td>{pct(r.context_grounding)}</td><td>{r.citation_present ? 'Yes' : 'No'}</td><td>{r.simulated_latency_ms}ms</td></tr>)}</tbody></table></div></div>
  </>);
}
