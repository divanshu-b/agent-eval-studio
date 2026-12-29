/**
 * Live agent endpoint mode: POST each case question to an HTTP agent and
 * score the answer it returns, instead of the stored candidate answer.
 *
 * Contract: request  { question, caseId }
 *           response { answer | response | output, context? | retrievedContext? }
 * A plain-text response body is also accepted as the answer.
 */
export interface LiveAnswer { candidateAnswer: string; retrievedContext?: string; latencyMs: number }
export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export function validateAgentUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('endpointUrl is required');
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new Error('endpointUrl must be a valid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('endpointUrl must use http or https');
  }
  return url.toString();
}

export async function askLiveAgent(
  endpointUrl: string,
  question: string,
  caseId: number,
  fetchFn: FetchFn = fetch,
  timeoutMs = 10_000,
): Promise<LiveAnswer> {
  const started = Date.now();
  let res: Response;
  try {
    res = await fetchFn(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, caseId }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new Error(`live agent request failed for case ${caseId}: ${e instanceof Error ? e.message : 'network error'}`);
  }
  if (!res.ok) throw new Error(`live agent returned HTTP ${res.status} for case ${caseId}`);
  const text = await res.text();
  let candidateAnswer = text.trim();
  let retrievedContext: string | undefined;
  try {
    const body = JSON.parse(text);
    candidateAnswer = String(body.answer ?? body.response ?? body.output ?? '').trim();
    const ctx = body.retrievedContext ?? body.context;
    if (typeof ctx === 'string') retrievedContext = ctx;
  } catch { /* plain-text answer */ }
  if (!candidateAnswer) throw new Error(`live agent returned an empty answer for case ${caseId}`);
  return { candidateAnswer, retrievedContext, latencyMs: Date.now() - started };
}
