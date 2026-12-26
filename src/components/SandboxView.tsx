import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, RotateCcw, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { formatCents, type CanonicalPolicy } from '../shared/ast';
import { DEMO_SCENARIOS, type DemoScenarioMeta } from '../shared/demoPolicies';
import { evaluateExpr, evaluatePolicy } from '../shared/evaluator';
import type { VerificationRunResult } from '../lib/types';

interface Props {
  runs: VerificationRunResult[];
  initialScenarioKey?: DemoScenarioMeta['key'];
  initialInputs?: Record<string, number | boolean | string> | null;
  onConsumeInitialInputs?: () => void;
}

interface StepPoint {
  step: string;
  vulnerable: number;
  repaired: number;
}

function formatMetric(key: string, val: number | boolean | string): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number' && key.endsWith('_cents')) return formatCents(val);
  return String(val);
}

function evalInvariants(policy: CanonicalPolicy, env: Record<string, number | boolean | string>) {
  return policy.invariants.map((inv) => {
    let ok = true;
    try {
      ok = Boolean(evaluateExpr(inv.expr, env));
    } catch {
      ok = false;
    }
    return {
      id: inv.id,
      name: inv.name,
      ok,
      severity: inv.severity,
    };
  });
}

export function SandboxView({
  runs,
  initialScenarioKey = 'refunds',
  initialInputs,
  onConsumeInitialInputs,
}: Props) {
  const [scenarioKey, setScenarioKey] = useState<DemoScenarioMeta['key']>(initialScenarioKey);
  const scenario = DEMO_SCENARIOS.find((s) => s.key === scenarioKey) ?? DEMO_SCENARIOS[0];

  const [inputs, setInputs] = useState<Record<string, number | boolean | string>>(() => ({
    ...scenario.sandboxDefaultInputs,
  }));

  // Multi-step independent ledgers so judges can click "Step Transaction" and watch divergence live
  const [vulnStateOverrides, setVulnStateOverrides] = useState<Record<string, number | boolean | string>>({});
  const [repStateOverrides, setRepStateOverrides] = useState<Record<string, number | boolean | string>>({});
  const [history, setHistory] = useState<StepPoint[]>([]);

  useEffect(() => {
    if (initialInputs && initialScenarioKey) {
      setScenarioKey(initialScenarioKey);
      const next: Record<string, number | boolean | string> = {
        ...((DEMO_SCENARIOS.find((s) => s.key === initialScenarioKey) ?? DEMO_SCENARIOS[0])
          .sandboxDefaultInputs),
        ...initialInputs,
      };
      setInputs(next);
      setVulnStateOverrides({});
      setRepStateOverrides({});
      setHistory([]);
      onConsumeInitialInputs?.();
    }
  }, [initialInputs, initialScenarioKey, onConsumeInitialInputs]);

  const handleSelectScenario = (key: DemoScenarioMeta['key']) => {
    const next = DEMO_SCENARIOS.find((s) => s.key === key) ?? DEMO_SCENARIOS[0];
    setScenarioKey(key);
    setInputs({ ...next.sandboxDefaultInputs });
    setVulnStateOverrides({});
    setRepStateOverrides({});
    setHistory([]);
  };

  const vulnInputs = useMemo(
    () => ({ ...inputs, ...vulnStateOverrides }),
    [inputs, vulnStateOverrides]
  );
  const repInputs = useMemo(
    () => ({ ...inputs, ...repStateOverrides }),
    [inputs, repStateOverrides]
  );

  const vulnEval = useMemo(
    () => evaluatePolicy(scenario.vulnerable, vulnInputs),
    [scenario.vulnerable, vulnInputs]
  );
  const repEval = useMemo(
    () => evaluatePolicy(scenario.repaired, repInputs),
    [scenario.repaired, repInputs]
  );

  const vulnChecks = useMemo(
    () => evalInvariants(scenario.vulnerable, vulnEval),
    [scenario.vulnerable, vulnEval]
  );
  const repChecks = useMemo(
    () => evalInvariants(scenario.repaired, repEval),
    [scenario.repaired, repEval]
  );

  const vulnViolations = vulnChecks.filter((c) => !c.ok);
  const repViolations = repChecks.filter((c) => !c.ok);

  const matchingVulnRun = runs.find((r) => r.policyId === scenario.vulnerable.id);
  const firstRealisticCe = matchingVulnRun?.invariantResults.find(
    (r) => r.verdict === 'VIOLATED' && r.realisticCounterexample
  )?.realisticCounterexample;

  const handleLoadRealisticCe = () => {
    if (!firstRealisticCe) return;
    setInputs({ ...scenario.sandboxDefaultInputs, ...firstRealisticCe.inputsAndPriorState });
    setVulnStateOverrides({});
    setRepStateOverrides({});
    setHistory([]);
  };

  const handleReset = () => {
    setInputs({ ...scenario.sandboxDefaultInputs });
    setVulnStateOverrides({});
    setRepStateOverrides({});
    setHistory([]);
  };

  const handleStepAttack = () => {
    const stepNum = history.length + 1;
    let stepVulnOverrides = { ...vulnStateOverrides };
    let stepRepOverrides = { ...repStateOverrides };
    let currentReq = { ...inputs };

    if (scenario.key === 'refunds') {
      currentReq = { ...currentReq, refund_requested_cents: 100 };
    } else if (scenario.key === 'split') {
      currentReq = { ...currentReq, payout_requested_cents: 49900 };
    }

    const vOut = evaluatePolicy(scenario.vulnerable, { ...currentReq, ...stepVulnOverrides });
    const rOut = evaluatePolicy(scenario.repaired, { ...currentReq, ...stepRepOverrides });

    if (scenario.key === 'refunds') {
      stepVulnOverrides = {
        previous_refunds_cents: Number(vOut.next_cumulative_refunds_cents),
        previous_bonus_cents: Number(vOut.next_cumulative_bonus_cents),
        bonus_already_issued: Boolean(vOut.next_bonus_already_issued),
      };
      stepRepOverrides = {
        previous_refunds_cents: Number(rOut.next_cumulative_refunds_cents),
        previous_bonus_cents: Number(rOut.next_cumulative_bonus_cents),
        bonus_already_issued: Boolean(rOut.next_bonus_already_issued),
      };
    } else if (scenario.key === 'promo') {
      stepVulnOverrides = {
        previous_discount_cents: Number(vOut.next_total_discount_cents),
      };
      stepRepOverrides = {
        previous_discount_cents: Number(rOut.next_total_discount_cents),
      };
    } else if (scenario.key === 'split') {
      stepVulnOverrides = {
        daily_agent_payouts_cents: Number(vOut.next_daily_payouts_cents),
        split_count_today: Number(vOut.next_split_count_today),
      };
      stepRepOverrides = {
        daily_agent_payouts_cents: Number(rOut.next_daily_payouts_cents),
        split_count_today: Number(rOut.next_split_count_today),
      };
    }

    setInputs(currentReq);
    setVulnStateOverrides(stepVulnOverrides);
    setRepStateOverrides(stepRepOverrides);
    setHistory((prev) => [
      ...prev,
      {
        step: `Tx #${stepNum}`,
        vulnerable: Number(vOut[scenario.primaryMetricKey] ?? 0) / 100,
        repaired: Number(rOut[scenario.primaryMetricKey] ?? 0) / 100,
      },
    ]);
  };

  const editableVars = scenario.vulnerable.variables.filter(
    (v) => v.role === 'input' || v.role === 'state'
  );
  const outputVars = scenario.vulnerable.variables.filter((v) => v.role === 'output');
  const derivedVars = scenario.vulnerable.variables.filter((v) => v.role === 'derived');

  const updateVar = (name: string, value: number | boolean) => {
    setInputs((prev) => ({ ...prev, [name]: value }));
    setVulnStateOverrides({});
    setRepStateOverrides({});
    setHistory([]);
  };

  return (
    <div className="space-y-6">
      {/* Header & Scenario Switcher */}
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="text-xs font-medium text-slate-400">
              Live Dual-Policy Evaluator · {scenario.category}
            </div>
            <h2 className="mt-1.5 text-2xl font-bold text-slate-100">
              Interactive Exploit Sandbox
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
              Adjust inputs or replay realistic SMT counterexamples to compare how the vulnerable
              and repaired canonical ASTs behave on the exact same transaction sequence.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-md bg-[#0b1117] p-1">
            {DEMO_SCENARIOS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => handleSelectScenario(s.key)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  s.key === scenarioKey
                    ? 'bg-[#1a2634] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.shortTitle}
              </button>
            ))}
          </div>
        </div>

        {/* Replay action strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#1f2937] pt-4">
          <button
            type="button"
            onClick={handleStepAttack}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {scenario.stepActionLabel}
          </button>
          {firstRealisticCe && (
            <button
              type="button"
              onClick={handleLoadRealisticCe}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/25 px-3.5 py-2 text-xs font-medium text-red-300 transition-colors hover:bg-red-950/45 whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              Load Realistic Solver Exploit
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1d2a3a] whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Ledger
          </button>
          {history.length > 0 && (
            <span className="ml-auto font-mono text-xs text-slate-400">
              Ledger steps executed: {history.length}
            </span>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Input & Ledger State Controls */}
        <section className="rounded-lg border border-[#243041] bg-[#111923] p-5 xl:col-span-4">
          <h3 className="text-sm font-semibold text-slate-100">Transaction &amp; Ledger Inputs</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Money values are stored and evaluated as exact integer cents.
          </p>

          <div className="mt-4 divide-y divide-[#1f2937]">
            {editableVars.map((v) => {
              const rawVal = inputs[v.name];
              if (v.type === 'Bool') {
                const boolVal = Boolean(rawVal);
                return (
                  <div key={v.name} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs text-slate-200">{v.name}</div>
                      <div className="text-[11px] text-slate-500">{v.role}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateVar(v.name, !boolVal)}
                      className={`rounded-md border px-3 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                        boolVal
                          ? 'border-sky-400/50 bg-sky-400/15 text-sky-300'
                          : 'border-[#334358] bg-[#0b1117] text-slate-400'
                      }`}
                    >
                      {boolVal ? 'true' : 'false'}
                    </button>
                  </div>
                );
              }

              const numVal = Number(rawVal ?? 0);
              const isCents = v.unit === 'cents';
              const min = v.min ?? 0;
              const max = v.max ?? 100000;
              const displayMin = isCents ? min : min;
              const displayMax = isCents ? Math.min(max, 150000) : max;

              return (
                <div key={v.name} className="py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={`sb-${v.name}`} className="font-mono text-xs text-slate-200">
                      {v.name}
                    </label>
                    <span className="font-mono text-xs tabular-nums text-sky-300">
                      {isCents ? formatCents(numVal) : `${numVal} ${v.unit ?? ''}`}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <input
                      id={`sb-${v.name}`}
                      type="range"
                      min={displayMin}
                      max={displayMax}
                      step={isCents ? 100 : 1}
                      value={Math.min(displayMax, Math.max(displayMin, numVal))}
                      onChange={(e) => updateVar(v.name, Number(e.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-sky-400"
                    />
                    <input
                      type="number"
                      aria-label={`${v.name} numeric value`}
                      value={numVal}
                      onChange={(e) => {
                        const parsed = Math.trunc(Number(e.target.value));
                        if (Number.isFinite(parsed)) {
                          updateVar(v.name, Math.min(max, Math.max(min, parsed)));
                        }
                      }}
                      className="w-24 rounded border border-[#2d3b4e] bg-[#0b1117] px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-100 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Side-by-Side Vulnerable vs Repaired Output & Live Timeline */}
        <div className="space-y-6 xl:col-span-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Vulnerable Policy Card */}
            <section
              className={`rounded-lg border p-5 ${
                vulnViolations.length > 0
                  ? 'border-red-500/50 bg-[#1a1115]'
                  : 'border-[#243041] bg-[#111923]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">Vulnerable Policy</span>
                <span
                  className={`flex items-center gap-1 font-mono text-xs font-semibold ${
                    vulnViolations.length > 0 ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {vulnViolations.length > 0 ? (
                    <>
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {vulnViolations.length} EXPLOITED
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      OK ON THIS INPUT
                    </>
                  )}
                </span>
              </div>

              <div className="mt-4 space-y-2 border-t border-[#243041] pt-3">
                <div className="text-[11px] font-medium text-slate-400">Computed Outputs</div>
                <dl className="space-y-1.5 font-mono text-xs">
                  {outputVars.map((v) => (
                    <div key={v.name} className="flex justify-between gap-2">
                      <dt className="truncate text-slate-400">{v.name}</dt>
                      <dd className="tabular-nums text-slate-100">
                        {formatMetric(v.name, vulnEval[v.name])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-4 space-y-2 border-t border-[#243041] pt-3">
                <div className="text-[11px] font-medium text-slate-400">Updated Ledger State</div>
                <dl className="space-y-1.5 font-mono text-xs">
                  {derivedVars.map((v) => (
                    <div key={v.name} className="flex justify-between gap-2">
                      <dt className="truncate text-slate-400">{v.name}</dt>
                      <dd className="tabular-nums text-red-300">
                        {formatMetric(v.name, vulnEval[v.name])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-4 space-y-1.5 border-t border-[#243041] pt-3 text-xs">
                <div className="text-[11px] font-medium text-slate-400">Invariant Checks</div>
                {vulnChecks.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-300">{c.name}</span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        c.ok ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {c.ok ? 'PASS' : 'VIOLATED'}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Repaired Policy Card */}
            <section className="rounded-lg border border-emerald-500/40 bg-[#0e1917] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">Repaired Policy</span>
                <span
                  className={`flex items-center gap-1 font-mono text-xs font-semibold ${
                    repViolations.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {repViolations.length > 0 ? `${repViolations.length} BLOCKED` : 'ALL INVARIANTS PASS'}
                </span>
              </div>

              <div className="mt-4 space-y-2 border-t border-[#1e2f2b] pt-3">
                <div className="text-[11px] font-medium text-slate-400">Computed Outputs</div>
                <dl className="space-y-1.5 font-mono text-xs">
                  {outputVars.map((v) => (
                    <div key={v.name} className="flex justify-between gap-2">
                      <dt className="truncate text-slate-400">{v.name}</dt>
                      <dd className="tabular-nums text-slate-100">
                        {formatMetric(v.name, repEval[v.name])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-4 space-y-2 border-t border-[#1e2f2b] pt-3">
                <div className="text-[11px] font-medium text-slate-400">Updated Ledger State</div>
                <dl className="space-y-1.5 font-mono text-xs">
                  {derivedVars.map((v) => (
                    <div key={v.name} className="flex justify-between gap-2">
                      <dt className="truncate text-slate-400">{v.name}</dt>
                      <dd className="tabular-nums text-emerald-300">
                        {formatMetric(v.name, repEval[v.name])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="mt-4 space-y-1.5 border-t border-[#1e2f2b] pt-3 text-xs">
                <div className="text-[11px] font-medium text-slate-400">Invariant Checks</div>
                {repChecks.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-300">{c.name}</span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        c.ok ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {c.ok ? 'PASS' : 'VIOLATED'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Live Ledger Divergence Chart */}
          <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Multi-Step Ledger Divergence: {scenario.primaryMetricLabel}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Click &ldquo;{scenario.stepActionLabel}&rdquo; repeatedly to watch persistent
                  state diverge across policies
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-sm bg-red-400" />
                  Vulnerable
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-sm bg-emerald-400" />
                  Repaired
                </span>
              </div>
            </div>

            {history.length === 0 ? (
              <div className="flex h-[200px] items-center justify-center text-xs text-slate-400">
                No steps executed yet. Click &ldquo;{scenario.stepActionLabel}&rdquo; above to begin
                a live ledger replay.
              </div>
            ) : (
              <div className="mt-4 h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={history} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="step"
                      stroke="#64748b"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: '#243041' }}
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
                      formatter={(value: unknown, name: unknown) => [
                        `$${Number(value).toFixed(2)}`,
                        name === 'vulnerable' ? 'Vulnerable Policy' : 'Repaired Policy',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="vulnerable"
                      stroke="#f87171"
                      strokeWidth={2}
                      fill="#f87171"
                      fillOpacity={0.18}
                    />
                    <Area
                      type="monotone"
                      dataKey="repaired"
                      stroke="#34d399"
                      strokeWidth={2}
                      fill="#34d399"
                      fillOpacity={0.16}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
