import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, FlaskConical, ShieldAlert, ShieldCheck } from 'lucide-react';
import { formatCents, type CanonicalPolicy } from '../shared/ast';
import {
  DEMO_SCENARIOS,
  REPAIRED_REFUND_POLICY,
  VULNERABLE_REFUND_POLICY,
  type DemoScenarioMeta,
} from '../shared/demoPolicies';
import { evaluatePolicy } from '../shared/evaluator';
import type { DashboardPayload, VerificationRunResult } from '../lib/types';

interface Props {
  dashboard: DashboardPayload;
  onOpenRun: (run: VerificationRunResult) => void;
  onStartNew: () => void;
  onCompareDemo: (scenarioKey?: DemoScenarioMeta['key']) => void;
  onOpenSandbox: (scenarioKey: DemoScenarioMeta['key']) => void;
  onRunDemoVerification: (policy: CanonicalPolicy) => void;
  busy: boolean;
}

export function DashboardView({
  dashboard,
  onOpenRun,
  onStartNew,
  onCompareDemo,
  onOpenSandbox,
  onRunDemoVerification,
  busy,
}: Props) {
  const { stats, recentRuns } = dashboard;

  // Deterministic drain simulation: repeat $1.00 partial refunds on a $150.00 VIP order
  // using the EXACT shared AST evaluator on both vulnerable and repaired policies.
  const drainSeries = useMemo(() => {
    const rows: Array<{ request: string; vulnerableBonus: number; repairedBonus: number }> = [];
    let vulnBonusPaid = 0;
    let vulnRefunds = 0;
    let vulnFlag = false;

    let repBonusPaid = 0;
    let repRefunds = 0;
    let repFlag = false;

    for (let i = 1; i <= 10; i++) {
      const vOut = evaluatePolicy(VULNERABLE_REFUND_POLICY, {
        original_paid_cents: 15000,
        previous_refunds_cents: vulnRefunds,
        previous_bonus_cents: vulnBonusPaid,
        bonus_already_issued: vulnFlag,
        refund_requested_cents: 100,
        days_since_purchase: 5,
        is_vip: true,
        manager_approved: false,
      });
      vulnRefunds = Number(vOut.next_cumulative_refunds_cents);
      vulnBonusPaid = Number(vOut.next_cumulative_bonus_cents);
      vulnFlag = Boolean(vOut.next_bonus_already_issued);

      const rOut = evaluatePolicy(REPAIRED_REFUND_POLICY, {
        original_paid_cents: 15000,
        previous_refunds_cents: repRefunds,
        previous_bonus_cents: repBonusPaid,
        bonus_already_issued: repFlag,
        refund_requested_cents: 100,
        days_since_purchase: 5,
        is_vip: true,
        manager_approved: false,
      });
      repRefunds = Number(rOut.next_cumulative_refunds_cents);
      repBonusPaid = Number(rOut.next_cumulative_bonus_cents);
      repFlag = Boolean(rOut.next_bonus_already_issued);

      rows.push({
        request: `#${i}`,
        vulnerableBonus: vulnBonusPaid / 100,
        repairedBonus: repBonusPaid / 100,
      });
    }
    return rows;
  }, []);

  const vulnerableDemoRun = recentRuns.find((r) => r.policyId === VULNERABLE_REFUND_POLICY.id);
  const repairedDemoRun = recentRuns.find((r) => r.policyId === REPAIRED_REFUND_POLICY.id);

  return (
    <div className="space-y-8">
      {/* KPI strip: single-level hairline cells, tabular numerals, zero pills */}
      <section className="grid grid-cols-2 divide-y divide-[#243041] overflow-hidden rounded-lg border border-[#243041] bg-[#111923] md:grid-cols-4 md:divide-x md:divide-y-0">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Tracked Policies</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {stats.totalPolicies}
          </div>
          <div className="mt-1 text-xs text-slate-500">Canonical typed AST specifications</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Verification Runs</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {stats.totalRuns}
          </div>
          <div className="mt-1 text-xs text-slate-500">Exact QF_LIA SMT solver executions</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Violations Found</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-red-400">
            {stats.vulnerabilitiesDiscovered}
          </div>
          <div className="mt-1 text-xs text-slate-500">Concrete counterexamples confirmed</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-400">Verified Policies</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
            {stats.verifiedPolicies}
          </div>
          <div className="mt-1 text-xs text-slate-500">UNSAT within modeled assumptions</div>
        </div>
      </section>

      {/* Main Demo Scenario Spotlight + Impact Chart */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-lg border border-[#243041] bg-[#111923] p-6 lg:col-span-5">
          <div>
            <div className="text-xs font-medium text-slate-400">
              Featured Scenario · E-Commerce Refunds
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-100">
              The Infinite Loyalty Bonus Exploit
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              An AI-drafted refund rule looks clean in normal unit tests: it grants refunds within
              30 days and awards VIP customers a $20 bonus on orders above $100. Yet formal state
              verification immediately exposes repeated bonus payouts, negative-day acceptance,
              cumulative over-refunds, and an unguarded $500 agent payout cap.
            </p>

            <div className="mt-6 divide-y divide-[#1f2937] border-y border-[#1f2937] text-sm">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-300">Vulnerable Policy</span>
                <span className="flex items-center gap-1.5 font-mono text-xs font-medium text-red-400">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {vulnerableDemoRun
                    ? `${vulnerableDemoRun.violationsCount} VIOLATIONS (SAT)`
                    : 'Not run'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-300">Repaired Policy</span>
                <span className="flex items-center gap-1.5 font-mono text-xs font-medium text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {repairedDemoRun ? 'VERIFIED (UNSAT)' : 'Not run'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-slate-300">10× $1 Partial Refund Drain</span>
                <span className="font-mono text-xs tabular-nums text-slate-200">
                  $200.00 vulnerable vs $20.00 repaired
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => onRunDemoVerification(VULNERABLE_REFUND_POLICY)}
              className="inline-flex items-center gap-2 rounded-md bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              Inspect Exploit Counterexamples
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onCompareDemo('refunds')}
              className="inline-flex items-center gap-2 rounded-md border border-[#334358] bg-[#16202c] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1d2a3a] whitespace-nowrap shrink-0"
            >
              Compare Vulnerable vs Repaired
            </button>
            <button
              type="button"
              onClick={() => onOpenSandbox('refunds')}
              className="inline-flex items-center gap-2 rounded-md border border-[#334358] bg-[#16202c] px-4 py-2 text-xs font-medium text-sky-300 transition-colors hover:bg-[#1d2a3a] whitespace-nowrap shrink-0"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Try in Sandbox
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-[#243041] bg-[#111923] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Cumulative Loyalty Bonus Drain ($150 VIP Order)
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Sequential $1.00 partial refund requests evaluated directly on each canonical AST
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm bg-red-400" />
                Vulnerable rule
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm bg-emerald-400" />
                Repaired rule
              </span>
            </div>
          </div>

          <div className="mt-5 h-[265px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={drainSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="vulnFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f87171" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#f87171" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="repFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#34d399" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#34d399" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="request"
                  stroke="#64748b"
                  fontSize={12}
                  tickLine={false}
                  axisLine={{ stroke: '#243041' }}
                />
                <YAxis
                  stroke="#64748b"
                  fontSize={12}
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
                    name === 'vulnerableBonus' ? 'Vulnerable Bonus Paid' : 'Repaired Bonus Paid',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="vulnerableBonus"
                  stroke="#f87171"
                  strokeWidth={2}
                  fill="url(#vulnFill)"
                />
                <Area
                  type="monotone"
                  dataKey="repairedBonus"
                  stroke="#34d399"
                  strokeWidth={2}
                  fill="url(#repFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Preloaded Financial Exploit Templates */}
      <section className="space-y-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">Preloaded Exploit Templates</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Jump straight into solver findings, side-by-side diffs, or the interactive sandbox
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {DEMO_SCENARIOS.map((s) => {
            const vRun = recentRuns.find((r) => r.policyId === s.vulnerable.id);
            return (
              <div
                key={s.key}
                className="flex flex-col justify-between rounded-lg border border-[#243041] bg-[#111923] p-5"
              >
                <div>
                  <div className="text-[11px] font-medium text-slate-400">{s.category}</div>
                  <h4 className="mt-1 text-sm font-semibold text-slate-100">{s.title}</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.summary}</p>
                  <div className="mt-3 font-mono text-[11px] text-red-400">
                    {vRun
                      ? `${vRun.violationsCount} violations · dual counterexamples ready`
                      : 'Ready to verify'}
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-[#1f2937] pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRunDemoVerification(s.vulnerable)}
                    className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                  >
                    Inspect Findings
                  </button>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenSandbox(s.key)}
                    className="text-xs font-medium text-slate-300 hover:text-slate-100 whitespace-nowrap"
                  >
                    Sandbox
                  </button>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onCompareDemo(s.key)}
                    className="text-xs font-medium text-slate-300 hover:text-slate-100 whitespace-nowrap"
                  >
                    Diff
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Verification Runs Table */}
      <section className="rounded-lg border border-[#243041] bg-[#111923]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#243041] px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Recent Verification Runs</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Select any run to inspect invariants, counterexamples, and solver diagnostics
            </p>
          </div>
          <button
            type="button"
            onClick={onStartNew}
            className="rounded-md border border-[#334358] bg-[#16202c] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1d2a3a] whitespace-nowrap shrink-0"
          >
            New Verification
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#1f2937] text-xs font-medium text-slate-400">
                <th className="px-6 py-3">Policy</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Violations</th>
                <th className="px-4 py-3 text-right">Max Single-Tx Exposure</th>
                <th className="px-4 py-3 text-right">Solver Time</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a2330]">
              {recentRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-slate-400">
                    No verification runs yet. Start by verifying the preloaded demo or authoring a
                    new requirement.
                  </td>
                </tr>
              ) : (
                recentRuns.map((run) => (
                  <tr
                    key={run.id}
                    className="transition-colors hover:bg-[#16202c]/70"
                  >
                    <td className="px-6 py-3.5">
                      <div className="font-medium text-slate-100">{run.policyName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {run.id} · AST v{run.policyVersion}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`font-mono text-xs font-medium ${
                          run.overallStatus === 'VERIFIED'
                            ? 'text-emerald-400'
                            : run.overallStatus === 'VULNERABLE'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {run.overallStatus === 'VERIFIED'
                          ? 'VERIFIED (UNSAT)'
                          : run.overallStatus === 'VULNERABLE'
                            ? 'VULNERABLE (SAT)'
                            : run.overallStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                      {run.violationsCount} / {run.invariantResults.length}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                      {formatCents(run.maxExposureCents)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400">
                      {run.totalDurationMs.toFixed(1)} ms
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenRun(run)}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                      >
                        Open Results
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
