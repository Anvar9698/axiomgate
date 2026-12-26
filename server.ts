import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import {
  AST_VERSION,
  COMPILER_VERSION,
  validateCanonicalPolicy,
  type CanonicalPolicy,
} from './src/shared/ast.ts';
import { DEMO_SCENARIOS } from './src/shared/demoPolicies.ts';
import {
  interpretRequirements,
  proposeAstRepair,
  runAmbiguityCheck,
} from './server/ai/geminiService.ts';
import { compileToPython, compileToSmtLib2, compileToZ3Python } from './server/solver/compilers.ts';
import { sha256Canonical, verifyPolicy } from './server/solver/verifier.ts';
import {
  getDashboardStats,
  getDb,
  getPolicyById,
  getRunById,
  listPolicies,
  listRuns,
  saveRun,
  upsertPolicy,
} from './server/storage/store.ts';

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '2mb' }));

// Warm up seeded store & initial real SMT solver runs
getDb();

// ============================================================================
// Dashboard & Policy Endpoints
// ============================================================================

app.get('/api/dashboard', (_req: Request, res: Response) => {
  res.json({
    stats: getDashboardStats(),
    recentRuns: listRuns().slice(0, 12),
    policies: listPolicies(),
    trustMeta: {
      astVersion: AST_VERSION,
      compilerVersion: COMPILER_VERSION,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    },
  });
});

app.get('/api/policies', (_req: Request, res: Response) => {
  res.json({ policies: listPolicies() });
});

app.get('/api/policies/:id', (req: Request, res: Response) => {
  const policy = getPolicyById(req.params.id);
  if (!policy) {
    res.status(404).json({ error: `Policy "${req.params.id}" not found` });
    return;
  }
  const latestRun = listRuns().find((r) => r.policyId === policy.id) ?? null;
  res.json({ policy, latestRun });
});

app.post('/api/policies/validate', (req: Request, res: Response) => {
  const result = validateCanonicalPolicy(req.body?.policy ?? req.body);
  if (!result.valid) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/policies', (req: Request, res: Response) => {
  const result = validateCanonicalPolicy(req.body?.policy ?? req.body);
  if (!result.valid || !result.policy) {
    res.status(400).json({ error: 'Invalid canonical AST', issues: result.issues });
    return;
  }
  const saved = upsertPolicy(result.policy);
  res.status(201).json({ policy: saved });
});

// ============================================================================
// Requirement Interpretation & Ambiguity Check (Gemini)
// ============================================================================

app.post('/api/requirements/interpret', async (req: Request, res: Response) => {
  try {
    const { requirements, policyName, useRefundTemplate } = req.body ?? {};
    if (typeof requirements !== 'string' || requirements.trim().length < 10) {
      res.status(400).json({ error: 'Please provide at least 10 characters of business requirements.' });
      return;
    }
    const template = useRefundTemplate !== false ? DEMO_SCENARIOS[0].vulnerable : undefined;
    const output = await interpretRequirements(requirements.trim(), policyName, template);
    res.json(output);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Requirement interpretation failed',
    });
  }
});

app.post('/api/requirements/ambiguity-check', async (req: Request, res: Response) => {
  try {
    const { requirements, pass1Summary } = req.body ?? {};
    if (typeof requirements !== 'string' || requirements.trim().length < 10) {
      res.status(400).json({ error: 'Please provide business requirements to inspect for ambiguity.' });
      return;
    }
    const output = await runAmbiguityCheck(requirements.trim(), pass1Summary);
    res.json(output);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Ambiguity check failed',
    });
  }
});

// ============================================================================
// Verification Engine Endpoints
// ============================================================================

app.post('/api/verification/run', (req: Request, res: Response) => {
  try {
    const { policyId, policy: rawPolicy, enabledInvariantIds, timeoutMs } = req.body ?? {};
    let policy: CanonicalPolicy | undefined;

    if (rawPolicy) {
      const check = validateCanonicalPolicy(rawPolicy);
      if (!check.valid || !check.policy) {
        res.status(400).json({
          error: 'Canonical AST validation failed. Unsupported operations are rejected instead of approximated.',
          issues: check.issues,
          detectedUnsupportedOps: check.detectedUnsupportedOps,
        });
        return;
      }
      policy = upsertPolicy(check.policy);
    } else if (typeof policyId === 'string') {
      policy = getPolicyById(policyId);
    }

    if (!policy) {
      res.status(404).json({ error: 'Policy not found for verification.' });
      return;
    }

    const boundedTimeout =
      typeof timeoutMs === 'number' && timeoutMs >= 50 && timeoutMs <= 10000 ? timeoutMs : 2500;
    const run = verifyPolicy(policy, {
      timeoutMs: boundedTimeout,
      enabledInvariantIds: Array.isArray(enabledInvariantIds) ? enabledInvariantIds : undefined,
    });
    saveRun(run);
    res.json({ run, policy });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Verification failed' });
  }
});

app.get('/api/verification/:id', (req: Request, res: Response) => {
  const run = getRunById(req.params.id);
  if (!run) {
    res.status(404).json({ error: `Verification run "${req.params.id}" not found` });
    return;
  }
  const policy = getPolicyById(run.policyId) ?? null;
  res.json({ run, policy });
});

app.get('/api/verification/:id/report', (req: Request, res: Response) => {
  const run = getRunById(req.params.id);
  if (!run) {
    res.status(404).json({ error: `Verification run "${req.params.id}" not found` });
    return;
  }
  const policy = getPolicyById(run.policyId);
  const report = {
    reportFormat: 'AxiomGate Verification Report',
    disclaimer:
      'The SHA-256 hash below is an integrity identifier for the canonical specification and build metadata, NOT a mathematical proof certificate. Formal results apply strictly to the modeled AST semantics and assumptions.',
    astVersion: AST_VERSION,
    compilerVersion: COMPILER_VERSION,
    timestamp: run.timestamp,
    canonicalSpecSha256: run.canonicalSpecSha256,
    policy: policy ?? null,
    overallStatus: run.overallStatus,
    vacuity: run.vacuity,
    invariantResults: run.invariantResults,
    reachability: run.reachability,
    differentialCheck: run.differentialCheck,
    metadataHash: sha256Canonical({
      runId: run.id,
      specHash: run.canonicalSpecSha256,
      compilerVersion: COMPILER_VERSION,
      overallStatus: run.overallStatus,
    }),
  };
  res.json(report);
});

// ============================================================================
// CEGIS Repair Endpoint (AST-level repair + mandatory re-verification)
// ============================================================================

app.post('/api/verification/repair', async (req: Request, res: Response) => {
  try {
    const { runId, attempt = 1, useReferenceDemoRepair = false } = req.body ?? {};
    const run = typeof runId === 'string' ? getRunById(runId) : undefined;
    if (!run) {
      res.status(404).json({ error: 'Verification run not found.' });
      return;
    }
    const originalPolicy = getPolicyById(run.policyId);
    if (!originalPolicy) {
      res.status(404).json({ error: 'Associated policy not found.' });
      return;
    }
    const attemptNum = Math.min(3, Math.max(1, Number(attempt) || 1));

    // Deterministic demo repair option when user clicks "Apply Reference Repaired AST"
    const matchingScenario = DEMO_SCENARIOS.find((s) => s.vulnerable.id === originalPolicy.id);
    if (useReferenceDemoRepair && matchingScenario) {
      const repaired = upsertPolicy(structuredClone(matchingScenario.repaired));
      const newRun = verifyPolicy(repaired);
      saveRun(newRun);
      const changedRules = repaired.rules
        .filter((rep) => {
          const orig = originalPolicy.rules.find((r) => r.id === rep.id || r.targetVar === rep.targetVar);
          return JSON.stringify(orig?.condition) !== JSON.stringify(rep.condition) || JSON.stringify(orig?.value) !== JSON.stringify(rep.value);
        })
        .map((r) => ({
          ruleId: r.id,
          ruleName: r.name,
          changeSummary: r.description,
        }));
      res.json({
        mode: 'reference_demo',
        rationale: repaired.summary,
        changedRules,
        validationValid: true,
        validationIssues: [],
        repairedPolicy: repaired,
        originalRun: run,
        repairedRun: newRun,
      });
      return;
    }

    const proposal = await proposeAstRepair(originalPolicy, run, attemptNum);
    let repairedRun = null;
    if (proposal.validationValid) {
      upsertPolicy(proposal.repairedPolicy);
      repairedRun = verifyPolicy(proposal.repairedPolicy);
      saveRun(repairedRun);
    }

    res.json({
      mode: 'ai_cegis',
      provider: proposal.provider,
      model: proposal.model,
      attempt: proposal.attempt,
      rationale: proposal.rationale,
      changedRules: proposal.changedRules,
      validationValid: proposal.validationValid,
      validationIssues: proposal.validationIssues,
      repairedPolicy: proposal.repairedPolicy,
      originalRun: run,
      repairedRun,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Repair proposal failed',
    });
  }
});

// ============================================================================
// Deterministic Code Export Endpoint
// ============================================================================

app.post('/api/code/export', (req: Request, res: Response) => {
  const { policyId, policy: rawPolicy, invariantId } = req.body ?? {};
  const policy = rawPolicy
    ? validateCanonicalPolicy(rawPolicy).policy
    : typeof policyId === 'string'
      ? getPolicyById(policyId)
      : undefined;

  if (!policy) {
    res.status(400).json({ error: 'Valid policy or policyId required for export.' });
    return;
  }

  res.json({
    policyId: policy.id,
    policyName: policy.name,
    astVersion: policy.version,
    compilerVersion: COMPILER_VERSION,
    canonicalSpecSha256: sha256Canonical({
      astVersion: AST_VERSION,
      compilerVersion: COMPILER_VERSION,
      variables: policy.variables,
      rules: policy.rules,
      stateTransitions: policy.stateTransitions,
      invariants: policy.invariants,
    }),
    pythonCode: compileToPython(policy),
    z3PythonCode: compileToZ3Python(policy),
    smtLib2: compileToSmtLib2(policy, invariantId),
  });
});

// ============================================================================
// Vite Dev Middleware / Static Production Serving
// ============================================================================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AxiomGate server listening on http://localhost:${PORT}`);
  });
}

startServer();
