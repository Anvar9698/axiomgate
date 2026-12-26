import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import {
  AST_VERSION,
  validateCanonicalPolicy,
  type CanonicalPolicy,
} from '../../src/shared/ast.ts';
import type { VerificationRunResult } from '../solver/verifier.ts';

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

export interface RequirementInterpretationResult {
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

export interface AmbiguityCheckResult {
  provider: string;
  model: string;
  methodLabel: string;
  agreementSummary: string;
  requiresUserConfirmation: boolean;
  findings: AmbiguityFinding[];
  pass1Summary: string;
  pass2Summary: string;
}

export interface RepairProposalResult {
  provider: string;
  model: string;
  attempt: number;
  rationale: string;
  changedRules: Array<{
    ruleId: string;
    ruleName: string;
    changeSummary: string;
  }>;
  repairedPolicy: CanonicalPolicy;
  validationValid: boolean;
  validationIssues: string[];
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to run AI requirement extraction, ambiguity checks, or repair proposals.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const DEFAULT_MODEL = 'gemini-helium';

const AST_SCHEMA_DESCRIPTION = `
Canonical AST rules (strict QF_LIA subset — integer cents only, NO floats, NO div/mod, NO variable*variable):
- Expr kinds ONLY:
  { "kind": "int", "value": integer }
  { "kind": "bool", "value": boolean }
  { "kind": "enum", "value": string }
  { "kind": "var", "name": string }
  { "kind": "add", "left": Expr, "right": Expr }
  { "kind": "sub", "left": Expr, "right": Expr }
  { "kind": "mul_const", "expr": Expr, "constant": integer }
  { "kind": "cmp", "op": "=="|"!="|"<"|"<="|">"|">=", "left": Expr, "right": Expr }
  { "kind": "and", "args": [Expr, ...] }
  { "kind": "or", "args": [Expr, ...] }
  { "kind": "not", "arg": Expr }
  { "kind": "ite", "cond": Expr, "thenExpr": Expr, "elseExpr": Expr }
- All Int variables MUST have integer min and max bounds.
- Money MUST be represented in integer cents (e.g. $20 = 2000, $100 = 10000, $500 = 50000).
- Every rule in "rules" has: { id, name, description, targetVar, condition (Expr | null), value (Expr), elseValue (Expr | null) }.
- Only one rule per targetVar.
`;

function safeParseJson<T>(raw: string | undefined, context: string): T {
  if (!raw || !raw.trim()) {
    throw new Error(`Model returned empty output for ${context}`);
  }
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    throw new Error(`Failed to parse structured JSON for ${context}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function interpretRequirements(
  naturalLanguageSpec: string,
  policyName?: string,
  templatePolicy?: CanonicalPolicy
): Promise<RequirementInterpretationResult> {
  const ai = getAiClient();

  const systemInstruction = `You are AxiomGate's requirement-to-AST translator.
Extract natural language financial business rules into a strictly typed canonical AST JSON object.
${AST_SCHEMA_DESCRIPTION}
Do NOT invent safety guarantees. Preserve subtle defects or omissions from the user's phrasing faithfully (for example, if the user did not mention rejecting negative days or checking bonus_already_issued, reflect what was actually specified and list the omission in assumptionsMade).
Return valid JSON matching the requested schema.`;

  const prompt = [
    `Policy name: ${policyName || 'Custom Financial Policy'}`,
    `Natural language requirements:\n${naturalLanguageSpec}`,
    templatePolicy
      ? `\nReference variable schema (reuse these exact variable names, bounds, stateTransitions, and invariants where applicable so verification checks line up seamlessly):\n${JSON.stringify({
          variables: templatePolicy.variables,
          assumptions: templatePolicy.assumptions,
          stateTransitions: templatePolicy.stateTransitions,
          invariants: templatePolicy.invariants,
        })}`
      : '',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: { thinking_level: 'medium' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          assumptionsMade: { type: 'array', items: { type: 'string' } },
          policyJson: { type: 'string', description: 'JSON-encoded CanonicalPolicy AST object' },
          extractedVariables: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string', enum: ['Int', 'Bool', 'Enum'] },
                role: { type: 'string', enum: ['input', 'state', 'output', 'derived'] },
                min: { type: 'integer' },
                max: { type: 'integer' },
                unit: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['name', 'type', 'role', 'description'],
            },
          },
          extractedRules: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                targetVar: { type: 'string' },
                conditionSummary: { type: 'string' },
                valueSummary: { type: 'string' },
              },
              required: ['name', 'targetVar', 'conditionSummary', 'valueSummary'],
            },
          },
        },
        required: ['summary', 'assumptionsMade', 'policyJson', 'extractedVariables', 'extractedRules'],
      },
    },
  });

  const parsed = safeParseJson<{
    summary: string;
    assumptionsMade: string[];
    policyJson: string;
    extractedVariables: RequirementInterpretationResult['extractedVariables'];
    extractedRules: RequirementInterpretationResult['extractedRules'];
  }>(interaction.output_text, 'requirement interpretation');

  let candidatePolicy: CanonicalPolicy;
  try {
    const rawPol = JSON.parse(parsed.policyJson) as Partial<CanonicalPolicy>;
    candidatePolicy = {
      ...rawPol,
      id: rawPol.id || `pol_${crypto.randomBytes(4).toString('hex')}`,
      name: policyName || rawPol.name || 'Interpreted Financial Policy',
      version: AST_VERSION,
      summary: parsed.summary,
      naturalLanguageSpec,
      domain: rawPol.domain || 'refunds',
      isDemo: false,
      variables: rawPol.variables || templatePolicy?.variables || [],
      assumptions: rawPol.assumptions || templatePolicy?.assumptions || [],
      rules: rawPol.rules || [],
      stateTransitions: rawPol.stateTransitions || templatePolicy?.stateTransitions || [],
      invariants: rawPol.invariants || templatePolicy?.invariants || [],
    } as CanonicalPolicy;
  } catch (err) {
    throw new Error(`Model generated invalid AST JSON string: ${err instanceof Error ? err.message : String(err)}`);
  }

  const validation = validateCanonicalPolicy(candidatePolicy);
  return {
    provider: 'google-genai',
    model: DEFAULT_MODEL,
    summary: parsed.summary,
    assumptionsMade: parsed.assumptionsMade,
    extractedVariables: parsed.extractedVariables,
    extractedRules: parsed.extractedRules,
    policy: validation.valid && validation.policy ? validation.policy : candidatePolicy,
    validationIssues: validation.issues.map((i) => `${i.path}: ${i.message}`),
  };
}

export async function runAmbiguityCheck(
  naturalLanguageSpec: string,
  pass1Summary?: string
): Promise<AmbiguityCheckResult> {
  const ai = getAiClient();

  // Pass 2: Independent adversarial interpretation focused on under-specified edge cases
  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    system_instruction: `You perform AxiomGate's "Requirement Ambiguity Check" (a two-pass interpretation comparison — NOT mathematical verification).
Compare a strict/conservative reading of the financial business requirements against a permissive/literal reading.
Identify EVERY ambiguity across:
- missing_condition (e.g. negative elapsed days, zero/negative refund requests)
- conflicting_interpretation
- undefined_limit (e.g. does $500 include bonus? per transaction or per day?)
- ambiguous_time_window (inclusive vs exclusive day 30, timezone, purchase vs delivery date)
- missing_state_assumption (prior refunds, bonus already issued, partial vs full refund)
- unclear_eligibility (does a partial refund trigger the full $20 bonus? once per order or per request?)
Never silently resolve an ambiguity — surface concrete questions for human confirmation.`,
    input: [
      `Business requirements:\n${naturalLanguageSpec}`,
      pass1Summary ? `\nPass 1 interpretation summary:\n${pass1Summary}` : '',
    ].join('\n'),
    store: false,
    generation_config: { thinking_level: 'medium' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          pass1Summary: { type: 'string' },
          pass2Summary: { type: 'string' },
          agreementSummary: { type: 'string' },
          findings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                category: {
                  type: 'string',
                  enum: [
                    'missing_condition',
                    'conflicting_interpretation',
                    'undefined_limit',
                    'ambiguous_time_window',
                    'missing_state_assumption',
                    'unclear_eligibility',
                  ],
                },
                severity: { type: 'string', enum: ['high', 'medium', 'low'] },
                title: { type: 'string' },
                detail: { type: 'string' },
                pass1Reading: { type: 'string' },
                pass2Reading: { type: 'string' },
                confirmationQuestion: { type: 'string' },
                suggestedDefault: { type: 'string' },
              },
              required: [
                'id',
                'category',
                'severity',
                'title',
                'detail',
                'pass1Reading',
                'pass2Reading',
                'confirmationQuestion',
                'suggestedDefault',
              ],
            },
          },
        },
        required: ['pass1Summary', 'pass2Summary', 'agreementSummary', 'findings'],
      },
    },
  });

  const parsed = safeParseJson<{
    pass1Summary: string;
    pass2Summary: string;
    agreementSummary: string;
    findings: AmbiguityFinding[];
  }>(interaction.output_text, 'requirement ambiguity check');

  return {
    provider: 'google-genai',
    model: DEFAULT_MODEL,
    methodLabel: 'Requirement Ambiguity Check (Two-Pass Interpretation Comparison)',
    agreementSummary: parsed.agreementSummary,
    requiresUserConfirmation: parsed.findings.length > 0,
    findings: parsed.findings,
    pass1Summary: parsed.pass1Summary,
    pass2Summary: parsed.pass2Summary,
  };
}

export async function proposeAstRepair(
  policy: CanonicalPolicy,
  verification: VerificationRunResult,
  attempt: number
): Promise<RepairProposalResult> {
  if (attempt > 3) {
    throw new Error('Automatic CEGIS repair attempts are limited to 3 per run.');
  }
  const ai = getAiClient();

  const violated = verification.invariantResults
    .filter((r) => r.verdict === 'VIOLATED')
    .map((r) => ({
      id: r.invariantId,
      name: r.name,
      description: r.description,
      counterexample: r.counterexample,
      financialImpactCents: r.financialImpactCents,
    }));

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    system_instruction: `You are AxiomGate's CEGIS-style AST repair proposer.
Modify ONLY the canonical AST rules ("rules" array) to eliminate the reported counterexamples while preserving legitimate business behavior (do NOT make the rule trivially return 0 for all inputs!).
Do NOT modify invariants or weaken assumptions to hide exploits.
Do NOT output Python source code as the repair mechanism.
${AST_SCHEMA_DESCRIPTION}
Return JSON containing a concise rationale, list of changedRules, and "rulesJson" (a JSON-encoded array of the full updated PolicyRule objects).`,
    input: JSON.stringify(
      {
        attempt,
        policyName: policy.name,
        variables: policy.variables,
        assumptions: policy.assumptions,
        currentRules: policy.rules,
        stateTransitions: policy.stateTransitions,
        violatedInvariants: violated,
      },
      null,
      2
    ),
    store: false,
    generation_config: { thinking_level: 'high' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          rationale: { type: 'string' },
          changedRules: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                ruleId: { type: 'string' },
                ruleName: { type: 'string' },
                changeSummary: { type: 'string' },
              },
              required: ['ruleId', 'ruleName', 'changeSummary'],
            },
          },
          rulesJson: { type: 'string', description: 'JSON-encoded array of updated PolicyRule objects' },
        },
        required: ['rationale', 'changedRules', 'rulesJson'],
      },
    },
  });

  const parsed = safeParseJson<{
    rationale: string;
    changedRules: RepairProposalResult['changedRules'];
    rulesJson: string;
  }>(interaction.output_text, 'AST repair proposal');

  let updatedRules = policy.rules;
  try {
    updatedRules = JSON.parse(parsed.rulesJson);
  } catch (err) {
    throw new Error(`Model returned invalid rulesJson: ${err instanceof Error ? err.message : String(err)}`);
  }

  const repairedPolicy: CanonicalPolicy = {
    ...structuredClone(policy),
    id: `${policy.id}_repair_${attempt}_${crypto.randomBytes(2).toString('hex')}`,
    name: `${policy.name.replace(/ \(Vulnerable\)$/i, '')} (Repair Attempt ${attempt})`,
    parentPolicyId: policy.id,
    isDemo: false,
    rules: updatedRules,
  };

  const validation = validateCanonicalPolicy(repairedPolicy);
  return {
    provider: 'google-genai',
    model: DEFAULT_MODEL,
    attempt,
    rationale: parsed.rationale,
    changedRules: parsed.changedRules,
    repairedPolicy: validation.valid && validation.policy ? validation.policy : repairedPolicy,
    validationValid: validation.valid,
    validationIssues: validation.issues.map((i) => `${i.path}: ${i.message}`),
  };
}
