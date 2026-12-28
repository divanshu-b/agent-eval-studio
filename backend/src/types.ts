export interface EvalCaseInput {
  question: string;
  expectedAnswer: string;
  candidateAnswer: string;
  retrievedContext: string;
}
export interface ScoreBreakdown {
  exactMatch: boolean;
  keywordF1: number;
  citationPresent: boolean;
  contextGrounding: number;
  simulatedLatencyMs: number;
  score: number;
  passed: boolean;
}
