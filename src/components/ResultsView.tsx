import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Code2,
  FileJson,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { formatCents, type CanonicalPolicy } from '../shared/ast';
import { DEMO_SCENARIOS, type DemoScenarioMeta } from '../shared/demoPolicies';
import type { CounterexampleTrace, RepairResponse, VerificationRunResult } from '../lib/types';

interface Props {
  run: VerificationRunResult;
  policy: CanonicalPolicy | null;
  onRepairComplete: (res: RepairResponse) => void;
  onOpenExport: () => void;
  onOpenReport: () => void;
  onTryInSandbox?: (
    scenarioKey: DemoScenarioMeta['key'],
    inputs: Record<string, number | boolean | string>
  ) => void;
  geminiConfigured: boolean;
}

function formatValue(key: string, val: number | boolean | string): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number' && key.endsWith('_cents')) {
    return `${val.toLocaleString('en-US')}¢ (${formatCents(val)})`;
  }
  return String(val);
}

function TraceCard({
  title,
  subtitle,
  trace,
  accent,
  onReplay,
}: {
  title: string;
  subtitle: string;
  trace: CounterexampleTrace;
  accent: 'minimal' | 'realistic';
  onReplay?: () => void;
}) {
  return (
    <div
      className={`rounded-md border p-4 ${
        accent === 'realistic'
          ? 'border-sky-400/35 bg-[#0e1925]'
          : 'border-[#243041] bg-[#111923]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div
            className={`text-xs font-semibold ${
              accent === 'realistic' ? 'text-sky-300' : 'text-slate-200'
            }`}
          >
            {title}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">{subtitle}</div>
        </div>
        <div className="flex items-center gap-2">
          {trace.financialImpactCents !== undefined && trace.financialImpactCents > 0 && (
            <span className="font-mono text-xs font-semibold tabular-nums text-red-300">
              {formatCents(trace.financialImpactCents)}
            </span>
          )}
          {onReplay && (
            <button
              type="button"
              onClick={onReplay}
              className="inline-flex items-center gap-1 rounded border border-[#334358] bg-[#16202c] px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-[#1e2d3f] whitespace-nowrap"
            >
              <FlaskConical className="h-3 w-3" />
              Try in Sandbox
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#1f2937] pt-3 sm:grid-cols-2">
        <div>
          <div className="text-[11px] font-medium text-slate-400">Inputs &amp; Prior State</div>
          <dl className="mt-1.5 space-y-1 font-mono text-[11px]">
            {Object.entries(trace.inputsAndPriorState).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="truncate text-slate-500">{k}</dt>
                <dd className="text-right tabular-nums text-slate-100">{formatValue(k, v)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          <div className="text-[11px] font-medium text-red-300">Outputs &amp; Next State</div>
          <dl className="mt-1.5 space-y-1 font-mono text-[11px]">
            {Object.entries(trace.computedOutputs).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="truncate text-slate-500">{k}</dt>
                <dd className="text-right tabular-nums text-red-300">{formatValue(k, v)}</dd>
              </div>
            ))}
            {Object.entries(trace.nextState).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="truncate text-slate-500">{k}</dt>
                <dd className="text-right tabular-nums text-slate-200">{formatValue(k, v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="mt-2.5 font-mono text-[10px] text-slate-500">
        concrete_ast_check={trace.concreteConfirmed ? 'CONFIRMED' : 'MISMATCH'}
      </div>
    </div>
  );
}

export function ResultsView({
  run,
  policy,
  onRepairComplete,
  onOpenExport,
  onOpenReport,
  onTryInSandbox,
  geminiConfigured,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(() => {
    const firstViol = run.invariantResults.find((r) => r.verdict === 'VIOLATED');
    return firstViol?.invariantId ?? run.invariantResults[0]?.invariantId ?? null;
  });
  const [repairAttempt, setRepairAttempt] = useState(1);
  const [repairBusy, setRepairBusy] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);

  const matchingScenario = DEMO_SCENARIOS.find(
    (s) => s.vulnerable.id === policy?.id || s.repaired.id === policy?.id
  );
  const isDemoVulnerable = Boolean(matchingScenario && matchingScenario.vulnerable.id === policy?.id);

  const exposureData = run.invariantResults
    .filter((r) => r.verdict === 'VIOLATED')
    .map((r) => ({
      name: r.name.replace(/ \(.*\)/, '').slice(0, 22),
      exposureDollars: (r.financialImpactCents ?? 0) / 100,
    }));

  const handleRepair = async (useReferenceDemoRepair: boolean) => {
    setRepairError(null);
    setRepairBusy(true);
    try {
      const { api } = await import('../lib/api');
      const res = await api.proposeRepair({
        runId: run.id,
        attempt: repairAttempt,
        useReferenceDemoRepair,
      });
      setRepairAttempt((a) => Math.min(3, a + 1));
      onRepairComplete(res);
    } catch (err) {
      setRepairError(err instanceof Error ? err.message : 'Repair proposal failed');
    } finally {
      setRepairBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Overall Verdict Header */}
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium">
              {run.overallStatus === 'VERIFIED' ? (
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                  VERIFIED · UNSAT within modeled domain
                </span>
              ) : run.overallStatus === 'VULNERABLE' ? (
                <span className="flex items-center gap-1.5 text-red-400">
                  <ShieldAlert className="h-4 w-4" />
                  VULNERABLE · {run.violationsCount} exploit counterexample
                  {run.violationsCount === 1 ? '' : 's'} found
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-amber-400">
                  <AlertTriangle className="h-4 w-4" />
                  {run.overallStatus === 'VACUOUS'
                    ? 'VACUOUS · Preconditions contradict each other'
                    : 'NOT VERIFIED · Solver returned UNKNOWN'}
                </span>
              )}
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-100">
              {run.policyName}
            </h2>
            <p className="mt-1.5 font-mono text-xs text-slate-400">
              Run {run.id} · AST v{run.policyVersion} · {run.totalDurationMs.toFixed(1)} ms total ·
              SHA-256 {run.canonicalSpecSha256.slice(0, 12)}…
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1d2a3a] whitespace-nowrap"
            >
              <Code2 className="h-3.5 w-3.5" />
              Export Code
            </button>
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1d2a3a] whitespace-nowrap"
            >
              <FileJson className="h-3.5 w-3.5" />
              View Report
            </button>
          </div>
        </div>

        <p className="mt-4 border-t border-[#1f2937] pt-3 text-xs text-slate-400">
          {run.overallStatus === 'VERIFIED'
            ? 'UNSAT means no violation was found within the modeled AST semantics, declared assumptions, and integer bounds. It does not prove the entire production application is secure.'
            : run.overallStatus === 'NOT_VERIFIED'
              ? 'UNKNOWN is never equivalent to safe. Inspect timeout budget or simplify constraints.'
              : 'Every violated invariant shows both the solver’s minimal boundary counterexample and a realistic scenario counterexample side by side — each independently verified on the canonical AST.'}
        </p>
      </section>

      {/* CEGIS Repair Action Bar */}
      {run.overallStatus === 'VULNERABLE' && (
        <section className="rounded-lg border border-sky-400/35 bg-[#101c28] p-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                <Wrench className="h-3.5 w-3.5" />
                CEGIS-Style AST Repair Loop (max 3 attempts)
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Propose a canonical AST-level rule patch, validate it against the strict schema,
                and automatically re-run all verification checks. Never edits raw Python directly.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {isDemoVulnerable && (
                <button
                  type="button"
                  disabled={repairBusy}
                  onClick={() => handleRepair(true)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap"
                >
                  Apply Reference Repaired AST &amp; Re-Verify
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                disabled={repairBusy || repairAttempt > 3}
                onClick={() => handleRepair(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-4 py-2 text-xs font-medium text-slate-100 hover:bg-[#1d2a3a] disabled:opacity-50 whitespace-nowrap"
              >
                {repairBusy
                  ? 'Proposing & Verifying...'
                  : `AI Repair Proposal (${Math.min(repairAttempt, 3)}/3)`}
              </button>
            </div>
          </div>
          {repairError && (
            <div className="mt-3 text-xs text-red-300">
              {repairError}
              {!geminiConfigured && ' (Configure GEMINI_API_KEY in Settings > Secrets.)'}
            </div>
          )}
        </section>
      )}

      {/* Vacuity + Exposure Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-[#243041] bg-[#111923] p-5 lg:col-span-5">
          <div className="text-xs font-medium text-slate-400">Vacuity Check</div>
          <div
            className={`mt-1.5 font-mono text-sm font-semibold ${
              run.vacuity.satisfiable
                ? 'text-emerald-400'
                : run.vacuity.status === 'UNKNOWN'
                  ? 'text-amber-400'
                  : 'text-red-400'
            }`}
          >
            {run.vacuity.status} · {run.vacuity.satisfiable ? 'Satisfiable' : 'Unsatisfiable'}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{run.vacuity.message}</p>

          <div className="mt-4 border-t border-[#1f2937] pt-3">
            <div className="text-xs font-medium text-slate-400">Differential Sanity Check</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-slate-200">
              {run.differentialCheck.passedCases} / {run.differentialCheck.totalCases} concrete
              cases consistent with AST bounds
            </div>
          </div>

          <div className="mt-4 border-t border-[#1f2937] pt-3">
            <div className="text-xs font-medium text-slate-400">Branch Reachability</div>
            <div className="mt-1.5 space-y-1.5 text-xs">
              {run.reachability.map((b) => (
                <div key={b.ruleId} className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-300">{b.ruleName}</span>
                  <span
                    className={`font-mono text-[11px] shrink-0 ${
                      b.warning ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  >
                    T:{b.thenReachable} / F:{b.elseReachable}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[#243041] bg-[#111923] p-5 lg:col-span-7">
          <div className="text-xs font-medium text-slate-400">
            Single-Transaction Exposure per Violated Invariant (Realistic CE)
          </div>
          {exposureData.length === 0 ? (
            <div className="flex h-[200px] items-center justify-center text-sm text-emerald-400">
              Zero violated invariants. No financial exposure counterexamples found.
            </div>
          ) : (
            <div className="mt-4 h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={exposureData} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                  <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#243041' }}
                    angle={-12}
                    textAnchor="end"
                  />
                  <YAxis
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f1722',
                      borderColor: '#334358',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#e6edf3',
                    }}
                    formatter={(val: unknown) => [`$${Number(val).toFixed(2)}`, 'Single-tx exposure']}
                  />
                  <Bar dataKey="exposureDollars" fill="#f87171" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Expandable Invariant Verification Results with Side-by-Side Counterexamples */}
      <section className="overflow-hidden rounded-lg border border-[#243041] bg-[#111923]">
        <div className="border-b border-[#243041] px-6 py-4">
          <h3 className="text-base font-semibold text-slate-100">Invariant Verification Results</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Click any invariant row to compare Minimal Boundary vs. Realistic Scenario counterexamples
          </p>
        </div>

        <div className="divide-y divide-[#1f2937]">
          {run.invariantResults.map((inv) => {
            const open = expandedId === inv.invariantId;
            return (
              <div key={inv.invariantId}>
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : inv.invariantId)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-[#16202c]/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-sm font-semibold text-slate-100">{inv.name}</span>
                      <span className="text-xs text-slate-500">
                        {inv.severity} · {inv.durationMs.toFixed(1)} ms
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">{inv.description}</p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    {inv.financialImpactCents !== undefined && inv.financialImpactCents > 0 && (
                      <span className="font-mono text-xs tabular-nums text-red-300">
                        {formatCents(inv.financialImpactCents)}
                      </span>
                    )}
                    <span
                      className={`font-mono text-xs font-semibold ${
                        inv.verdict === 'VIOLATED'
                          ? 'text-red-400'
                          : inv.verdict === 'PASSED'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {inv.verdict} ({inv.solverStatus})
                    </span>
                    {open ? (
                      <ChevronUp className="h-4 w-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-500" />
                    )}
                  </div>
                </button>

                {open && (
                  <div className="border-t border-[#1f2937] bg-[#0b1117] px-6 py-5 text-xs">
                    <div className="text-slate-300">{inv.explanation}</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      Solver metrics: nodes={inv.nodesExplored} · simplex_calls={inv.simplexCalls}
                    </div>

                    {inv.counterexample && (
                      <div
                        className={`mt-4 grid grid-cols-1 gap-4 ${
                          inv.realisticCounterexample ? 'lg:grid-cols-2' : ''
                        }`}
                      >
                        <TraceCard
                          title="Minimal Boundary Counterexample"
                          subtitle="Smallest mathematical witness proving the invariant fails"
                          trace={inv.counterexample}
                          accent="minimal"
                          onReplay={
                            matchingScenario && onTryInSandbox
                              ? () =>
                                  onTryInSandbox(
                                    matchingScenario.key,
                                    inv.counterexample!.inputsAndPriorState
                                  )
                              : undefined
                          }
                        />
                        {inv.realisticCounterexample && (
                          <TraceCard
                            title="Realistic Scenario Counterexample"
                            subtitle="Human-readable exploit magnitude from a second SMT query"
                            trace={inv.realisticCounterexample}
                            accent="realistic"
                            onReplay={
                              matchingScenario && onTryInSandbox
                                ? () =>
                                    onTryInSandbox(
                                      matchingScenario.key,
                                      inv.realisticCounterexample!.inputsAndPriorState
                                    )
                                : undefined
                            }
                          />
                        )}
                      </div>
                    )}

                    {inv.financialImpactNote && (
                      <p className="mt-3 text-[11px] text-slate-400">
                        Impact note: {inv.financialImpactNote}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
