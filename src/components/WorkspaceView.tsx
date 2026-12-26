import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, Sparkles } from 'lucide-react';
import { formatExpr, type CanonicalPolicy, type PolicyValidationResult } from '../shared/ast';
import { DEMO_AMBIGUITY_PROMPT, DEMO_SCENARIOS } from '../shared/demoPolicies';
import { api } from '../lib/api';
import type { AmbiguityCheckResponse, InterpretationResponse, VerificationRunResult } from '../lib/types';
import { RuleFlowGraph } from './RuleFlowGraph';

interface Props {
  initialPolicy: CanonicalPolicy;
  geminiConfigured: boolean;
  onVerificationComplete: (run: VerificationRunResult, policy: CanonicalPolicy) => void;
}

export function WorkspaceView({ initialPolicy, geminiConfigured, onVerificationComplete }: Props) {
  const [policyName, setPolicyName] = useState(initialPolicy.name);
  const [requirements, setRequirements] = useState(
    initialPolicy.naturalLanguageSpec || DEMO_AMBIGUITY_PROMPT
  );
  const [astJson, setAstJson] = useState(() => JSON.stringify(initialPolicy, null, 2));
  const [currentPolicy, setCurrentPolicy] = useState<CanonicalPolicy>(initialPolicy);
  const [selectedInvariantIds, setSelectedInvariantIds] = useState<Set<string>>(
    () => new Set(initialPolicy.invariants.filter((i) => i.enabled).map((i) => i.id))
  );
  const [validation, setValidation] = useState<PolicyValidationResult | null>(null);
  const [interpretation, setInterpretation] = useState<InterpretationResponse | null>(null);
  const [ambiguity, setAmbiguity] = useState<AmbiguityCheckResponse | null>(null);
  const [confirmedAmbiguities, setConfirmedAmbiguities] = useState<Set<string>>(new Set());
  const [specConfirmed, setSpecConfirmed] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'ast' | 'graph'>('ast');

  const loadTemplate = (policy: CanonicalPolicy, promptText?: string) => {
    setPolicyName(policy.name);
    setRequirements(promptText ?? policy.naturalLanguageSpec);
    setCurrentPolicy(policy);
    setAstJson(JSON.stringify(policy, null, 2));
    setSelectedInvariantIds(new Set(policy.invariants.filter((i) => i.enabled).map((i) => i.id)));
    setValidation(null);
    setErrorMsg(null);
    setInterpretation(null);
    setAmbiguity(null);
    setConfirmedAmbiguities(new Set());
    setSpecConfirmed(true);
  };

  const handleValidateAst = async () => {
    setErrorMsg(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(astJson);
    } catch (err) {
      setErrorMsg(`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
    setLoadingAction('validate');
    try {
      const res = await api.validatePolicy(parsed);
      setValidation(res);
      if (res.valid && res.policy) {
        setCurrentPolicy(res.policy);
        setSelectedInvariantIds(new Set(res.policy.invariants.filter((i) => i.enabled).map((i) => i.id)));
        return res.policy;
      }
      setErrorMsg(
        `AST rejected: ${res.issues.map((i) => `${i.path}: ${i.message}`).join(' | ')}`
      );
      return null;
    } finally {
      setLoadingAction(null);
    }
  };

  const handleInterpret = async () => {
    setErrorMsg(null);
    setLoadingAction('interpret');
    try {
      const res = await api.interpretRequirements(requirements, policyName, true);
      setInterpretation(res);
      setCurrentPolicy(res.policy);
      setAstJson(JSON.stringify(res.policy, null, 2));
      setSelectedInvariantIds(new Set(res.policy.invariants.filter((i) => i.enabled).map((i) => i.id)));
      setSpecConfirmed(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Requirement interpretation failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleAmbiguityCheck = async () => {
    setErrorMsg(null);
    setLoadingAction('ambiguity');
    try {
      const res = await api.runAmbiguityCheck(requirements, interpretation?.summary);
      setAmbiguity(res);
      setConfirmedAmbiguities(new Set());
      if (res.requiresUserConfirmation) setSpecConfirmed(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Requirement ambiguity check failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRunVerification = async () => {
    setErrorMsg(null);
    const validated = await handleValidateAst();
    if (!validated) return;
    setLoadingAction('verify');
    try {
      const { run, policy } = await api.runVerification({
        policy: validated,
        enabledInvariantIds: Array.from(selectedInvariantIds),
      });
      onVerificationComplete(run, policy);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoadingAction(null);
    }
  };

  const toggleInvariant = (id: string) => {
    setSelectedInvariantIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAmbiguityAck = (id: string) => {
    setConfirmedAmbiguities((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allAmbiguitiesReviewed =
    !ambiguity || ambiguity.findings.every((f) => confirmedAmbiguities.has(f.id));

  return (
    <div className="space-y-6">
      {/* Quick scenario loader */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#243041] pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-100">New Verification Workspace</h2>
          <p className="mt-1 text-xs text-slate-400">
            Translate requirements into the canonical AST, review ambiguities, confirm semantics,
            and run exact SMT verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {DEMO_SCENARIOS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => loadTemplate(s.vulnerable)}
              className="rounded-md border border-[#334358] bg-[#16202c] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1d2a3a] whitespace-nowrap"
            >
              {s.shortTitle} (Vuln)
            </button>
          ))}
          <button
            type="button"
            onClick={() => loadTemplate(DEMO_SCENARIOS[0].vulnerable, DEMO_AMBIGUITY_PROMPT)}
            className="rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-950/35 whitespace-nowrap"
          >
            Ambiguous Prompt
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-md border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left column: Natural language requirements + AI interpretation + Ambiguity Check */}
        <div className="space-y-6 xl:col-span-5">
          <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
            <label className="block text-xs font-medium text-slate-300" htmlFor="policy-name-input">
              Policy Name
            </label>
            <input
              id="policy-name-input"
              type="text"
              value={policyName}
              onChange={(e) => setPolicyName(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#2d3b4e] bg-[#0b1117] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            />

            <label className="mt-4 block text-xs font-medium text-slate-300" htmlFor="req-textarea">
              Natural-Language Business Requirements
            </label>
            <textarea
              id="req-textarea"
              rows={7}
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#2d3b4e] bg-[#0b1117] p-3 font-sans text-sm leading-relaxed text-slate-100 focus:border-sky-400 focus:outline-none"
              placeholder="Describe refund windows, bonus eligibility, partial refund rules, and approval caps..."
            />

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={handleInterpret}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1e2d3f] px-3.5 py-2 text-xs font-medium text-sky-300 ring-1 ring-inset ring-sky-400/30 transition-colors hover:bg-[#25374d] disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {loadingAction === 'interpret' ? 'Extracting AST...' : 'Pass 1: Extract AST'}
              </button>
              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={handleAmbiguityCheck}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/20 px-3.5 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-950/40 disabled:opacity-60 whitespace-nowrap"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {loadingAction === 'ambiguity'
                  ? 'Checking Ambiguity...'
                  : 'Pass 2: Ambiguity Check'}
              </button>
            </div>
            {!geminiConfigured && (
              <p className="mt-2.5 text-[11px] text-amber-300/90">
                Note: AI extraction requires GEMINI_API_KEY in Settings &gt; Secrets. The preloaded
                AST demos and exact SMT verification work immediately without an API key.
              </p>
            )}
          </section>

          {interpretation && (
            <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
              <div className="text-xs font-medium text-slate-400">
                Pass 1 Output · Extracted by {interpretation.model}
              </div>
              <p className="mt-1.5 text-sm text-slate-200">{interpretation.summary}</p>
              {interpretation.assumptionsMade.length > 0 && (
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-400">Assumptions Made</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                    {interpretation.assumptionsMade.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
              {interpretation.validationIssues.length > 0 && (
                <div className="mt-3 rounded-md border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
                  <div className="font-medium">AST Validation Issues</div>
                  {interpretation.validationIssues.map((iss, idx) => (
                    <div key={idx} className="mt-1 font-mono text-[11px]">
                      {iss}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {ambiguity && (
            <section className="rounded-lg border border-amber-500/35 bg-[#111923] p-5">
              <div className="text-xs font-medium text-amber-300">
                Requirement Ambiguity Check
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Two-pass interpretation comparison — not independent mathematical verification.
                Confirm each ambiguity before locking the canonical specification.
              </p>
              <div className="mt-4 space-y-3">
                {ambiguity.findings.map((f) => {
                  const checked = confirmedAmbiguities.has(f.id);
                  return (
                    <div
                      key={f.id}
                      className="rounded-md border border-[#2d3b4e] bg-[#0b1117] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-100">{f.title}</div>
                        <span className="font-mono text-[11px] text-amber-300">
                          {f.severity.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">{f.detail}</p>
                      <div className="mt-2 grid grid-cols-1 gap-2 text-[11px] text-slate-300 sm:grid-cols-2">
                        <div>
                          <span className="text-slate-500">Pass 1: </span>
                          {f.pass1Reading}
                        </div>
                        <div>
                          <span className="text-slate-500">Pass 2: </span>
                          {f.pass2Reading}
                        </div>
                      </div>
                      <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAmbiguityAck(f.id)}
                          className="h-3.5 w-3.5 accent-sky-400"
                        />
                        <span>Confirm: {f.confirmationQuestion}</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right column: Canonical AST viewer/editor, React Flow Graph, Invariant Selector */}
        <div className="space-y-6 xl:col-span-7">
          <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-md bg-[#0b1117] p-1">
                <button
                  type="button"
                  onClick={() => setRightTab('ast')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    rightTab === 'ast'
                      ? 'bg-[#1a2634] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Canonical AST JSON
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('graph')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    rightTab === 'graph'
                      ? 'bg-[#1a2634] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Visual Rule Graph
                </button>
              </div>

              <button
                type="button"
                disabled={loadingAction !== null}
                onClick={handleValidateAst}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1d2a3a] whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Validate AST Schema
              </button>
            </div>

            {validation && (
              <div
                className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                  validation.valid
                    ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-300'
                    : 'border-red-500/40 bg-red-950/25 text-red-300'
                }`}
              >
                {validation.valid
                  ? 'Canonical AST is valid. Only supported linear integer and boolean operations are present.'
                  : `Rejected (${validation.issues.length} issue${validation.issues.length === 1 ? '' : 's'}). Unsupported operations are never silently approximated.`}
              </div>
            )}

            <div className="mt-4">
              {rightTab === 'ast' ? (
                <textarea
                  aria-label="Canonical AST JSON editor"
                  rows={16}
                  value={astJson}
                  onChange={(e) => {
                    setAstJson(e.target.value);
                    setValidation(null);
                  }}
                  spellCheck={false}
                  className="w-full rounded-md border border-[#2d3b4e] bg-[#0b1117] p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-sky-400 focus:outline-none"
                />
              ) : (
                <RuleFlowGraph policy={currentPolicy} height={360} />
              )}
            </div>
          </section>

          {/* Invariant selector + Human confirmation gate */}
          <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Financial Invariants to Verify</h3>
              <span className="font-mono text-xs text-slate-400">
                {selectedInvariantIds.size} of {currentPolicy.invariants.length} selected
              </span>
            </div>

            <div className="mt-3 divide-y divide-[#1f2937] border-y border-[#1f2937]">
              {currentPolicy.invariants.map((inv) => {
                const active = selectedInvariantIds.has(inv.id);
                return (
                  <label
                    key={inv.id}
                    className="flex cursor-pointer items-start gap-3 py-3 text-xs transition-colors hover:bg-[#16202c]/40"
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleInvariant(inv.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-sky-400"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-100">{inv.name}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {inv.severity}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-400">{inv.description}</p>
                      <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
                        {formatExpr(inv.expr)}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={specConfirmed}
                  onChange={(e) => setSpecConfirmed(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-400"
                />
                <span>
                  I confirm the canonical AST captures the intended business semantics.
                </span>
              </label>

              <button
                type="button"
                disabled={
                  loadingAction !== null ||
                  selectedInvariantIds.size === 0 ||
                  !specConfirmed ||
                  !allAmbiguitiesReviewed
                }
                onClick={handleRunVerification}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-sky-400 px-5 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                {loadingAction === 'verify' ? 'Running SMT Solver...' : 'Run Verification'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
