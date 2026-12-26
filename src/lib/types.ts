import type { CanonicalPolicy, InvariantCategory, InvariantSeverity } from '../shared/ast';

export type SolverStatus = 'SAT' | 'UNSAT' | 'UNKNOWN';

export interface CounterexampleTrace {
  inputsAndPriorState: Record<string, number | boolean | string>;
  computedOutputs: Record<string, number | boolean | string>;
  nextState: Record<string, number | boolean | string>;
  concreteConfirmed: boolean;
  financialImpactCents?: number;
}

export interface InvariantCheckResult {
  invariantId: string;
  name: string;
  category: InvariantCategory;
  severity: InvariantSeverity;
  description: string;
  solverStatus: SolverStatus;
  verdict: 'VIOLATED' | 'PASSED' | 'NOT_VERIFIED' | 'VACUOUS';
  explanation: string;
  durationMs: number;
  nodesExplored: number;
  simplexCalls: number;
  counterexample?: CounterexampleTrace;
  realisticCounterexample?: CounterexampleTrace;
  financialImpactCents?: number;
  financialImpactNote?: string;
}

export interface BranchReachabilityResult {
  ruleId: string;
  ruleName: string;
  thenReachable: SolverStatus;
  elseReachable: SolverStatus;
  warning?: string;
}

export interface VerificationRunResult {
  id: string;
  policyId: string;
  policyName: string;
  policyVersion: string;
  compilerVersion: string;
  timestamp: string;
  overallStatus: 'VULNERABLE' | 'VERIFIED' | 'NOT_VERIFIED' | 'VACUOUS';
  canonicalSpecSha256: string;
  vacuity: {
    status: SolverStatus;
    satisfiable: boolean;
    message: string;
    witness?: Record<string, number | boolean | string>;
  };
  invariantResults: InvariantCheckResult[];
  reachability: BranchReachabilityResult[];
  differentialCheck: {
    totalCases: number;
    passedCases: number;
    failedCases: number;
  };
  totalDurationMs: number;
  violationsCount: number;
  maxExposureCents: number;
  solverEngineNote: string;
}

export interface DashboardPayload {
  stats: {
    totalPolicies: number;
    totalRuns: number;
    vulnerabilitiesDiscovered: number;
    verifiedPolicies: number;
    vulnerablePolicies: number;
    maxSingleExposureCents: number;
  };
  recentRuns: VerificationRunResult[];
  policies: CanonicalPolicy[];
  trustMeta: {
    astVersion: string;
    compilerVersion: string;
    geminiConfigured: boolean;
  };
}

export interface AmbiguityFinding {
  id: string;
  category:
    | 'missing_condition'
    | 'conflicting_interpretation'
    | 'undefined_limit'
    | 'ambiguous_time_window'
    | 'missing_state_assumption'
    | 'unclear_eligibility';
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  pass1Reading: string;
  pass2Reading: string;
  confirmationQuestion: string;
  suggestedDefault: string;
}

export interface AmbiguityCheckResponse {
  provider: string;
  model: string;
  methodLabel: string;
  agreementSummary: string;
  requiresUserConfirmation: boolean;
  findings: AmbiguityFinding[];
  pass1Summary: string;
  pass2Summary: string;
}

export interface InterpretationResponse {
  provider: string;
  model: string;
  summary: string;
  assumptionsMade: string[];
  extractedVariables: Array<{
    name: string;
    type: 'Int' | 'Bool' | 'Enum';
    role: 'input' | 'state' | 'output' | 'derived';
    min?: number;
    max?: number;
    unit?: string;
    description: string;
  }>;
  extractedRules: Array<{
    name: string;
    targetVar: string;
    conditionSummary: string;
    valueSummary: string;
  }>;
  policy: CanonicalPolicy;
  validationIssues: string[];
}

export interface RepairResponse {
  mode: 'reference_demo' | 'ai_cegis';
  provider?: string;
  model?: string;
  attempt?: number;
  rationale: string;
  changedRules: Array<{
    ruleId: string;
    ruleName: string;
    changeSummary: string;
  }>;
  validationValid: boolean;
  validationIssues: string[];
  repairedPolicy: CanonicalPolicy;
  originalRun: VerificationRunResult;
  repairedRun: VerificationRunResult | null;
}

export interface CodeExportResponse {
  policyId: string;
  policyName: string;
  astVersion: string;
  compilerVersion: string;
  canonicalSpecSha256: string;
  pythonCode: string;
  z3PythonCode: string;
  smtLib2: string;
}
