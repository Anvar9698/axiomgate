import { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { formatExpr, type CanonicalPolicy } from '../shared/ast';
import { DEMO_SCENARIOS, type DemoScenarioMeta } from '../shared/demoPolicies';
import type { VerificationRunResult } from '../lib/types';
import { RuleFlowGraph } from './RuleFlowGraph';

interface Props {
  originalPolicy: CanonicalPolicy;
  repairedPolicy: CanonicalPolicy;
  originalRun: VerificationRunResult | null;
  repairedRun: VerificationRunResult | null;
  rationale?: string;
  onSelectScenario?: (scenario: DemoScenarioMeta) => void;
}

export function CompareView({
  originalPolicy,
  repairedPolicy,
  originalRun,
  repairedRun,
  rationale,
  onSelectScenario,
}: Props) {
  const [graphMode, setGraphMode] = useState<'repaired' | 'original'>('repaired');

  const changedRuleIds = new Set<string>();
  const ruleRows = repairedPolicy.rules.map((rep) => {
    const orig = originalPolicy.rules.find((r) => r.id === rep.id || r.targetVar === rep.targetVar);
    const origStr = orig ? `${orig.condition ? formatExpr(orig.condition) : 'ALWAYS'} -> ${formatExpr(orig.value)}` : '—';
    const repStr = `${rep.condition ? formatExpr(rep.condition) : 'ALWAYS'} -> ${formatExpr(rep.value)}`;
    const changed = origStr !== repStr;
    if (changed) changedRuleIds.add(rep.id);
    return { id: rep.id, name: rep.name, targetVar: rep.targetVar, origStr, repStr, changed };
  });

  const activePolicy = graphMode === 'repaired' ? repairedPolicy : originalPolicy;
  const activeRun = graphMode === 'repaired' ? repairedRun : originalRun;
  const violatedIds = new Set(
    activeRun?.invariantResults.filter((r) => r.verdict === 'VIOLATED').map((r) => r.invariantId) ?? []
  );
  const passedIds = new Set(
    activeRun?.invariantResults.filter((r) => r.verdict === 'PASSED').map((r) => r.invariantId) ?? []
  );

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-400">Canonical AST Diff &amp; Re-Verification</div>
            <h2 className="mt-1.5 text-2xl font-bold text-slate-100">
              Original vs. Repaired Policy Comparison
            </h2>
            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-400">
              {rationale ??
                'Comparing the initial vulnerable refund specification against the hardened canonical AST. Highlighted rules show exact guard additions verified by the SMT solver.'}
            </p>
          </div>
            <div className="flex flex-wrap items-center gap-3">
              {onSelectScenario && (
                <div className="flex flex-wrap items-center gap-1 rounded-md bg-[#0b1117] p-1">
                  {DEMO_SCENARIOS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => onSelectScenario(s)}
                      className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        originalPolicy.id === s.vulnerable.id
                          ? 'bg-[#1a2634] text-sky-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s.shortTitle}
                    </button>
                  ))}
                </div>
              )}
              {repairedRun?.overallStatus === 'VERIFIED' && (
                <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                  All {repairedRun.invariantResults.length} invariants UNSAT after repair
                </div>
              )}
            </div>
        </div>
      </section>

      {/* Side-by-side AST Rule Diff */}
      <section className="overflow-hidden rounded-lg border border-[#243041] bg-[#111923]">
        <div className="border-b border-[#243041] px-6 py-4">
          <h3 className="text-base font-semibold text-slate-100">Changed Canonical AST Nodes</h3>
        </div>
        <div className="divide-y divide-[#1f2937]">
          {ruleRows.map((row) => (
            <div key={row.id} className={`p-5 ${row.changed ? 'bg-[#101c28]/70' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-slate-100">
                  {row.name}{' '}
                  <span className="font-mono text-xs font-normal text-slate-500">
                    ({row.targetVar})
                  </span>
                </div>
                <span
                  className={`font-mono text-xs ${row.changed ? 'text-sky-300' : 'text-slate-500'}`}
                >
                  {row.changed ? 'MODIFIED AST GUARD' : 'UNCHANGED'}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-md border border-[#2d3b4e] bg-[#0b1117] p-3">
                  <div className="text-[11px] font-medium text-red-400">Original Vulnerable Rule</div>
                  <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-300">
                    {row.origStr}
                  </pre>
                </div>
                <div
                  className={`rounded-md border p-3 ${
                    row.changed
                      ? 'border-sky-400/40 bg-[#0d1926]'
                      : 'border-[#2d3b4e] bg-[#0b1117]'
                  }`}
                >
                  <div
                    className={`text-[11px] font-medium ${
                      row.changed ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    Repaired Hardened Rule
                  </div>
                  <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-100">
                    {row.repStr}
                  </pre>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Before / After Invariant Matrix */}
      {originalRun && repairedRun && (
        <section className="overflow-hidden rounded-lg border border-[#243041] bg-[#111923]">
          <div className="border-b border-[#243041] px-6 py-4">
            <h3 className="text-base font-semibold text-slate-100">
              Invariant Status Before vs. After Repair
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1f2937] text-xs font-medium text-slate-400">
                  <th className="px-6 py-3">Invariant</th>
                  <th className="px-4 py-3">Original Result</th>
                  <th className="px-2 py-3" />
                  <th className="px-4 py-3">Repaired Result</th>
                  <th className="px-6 py-3 text-right">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a2330]">
                {repairedRun.invariantResults.map((repInv) => {
                  const origInv = originalRun.invariantResults.find(
                    (o) => o.invariantId === repInv.invariantId
                  );
                  const fixed = origInv?.verdict === 'VIOLATED' && repInv.verdict === 'PASSED';
                  return (
                    <tr key={repInv.invariantId} className="hover:bg-[#16202c]/50">
                      <td className="px-6 py-3 font-medium text-slate-100">{repInv.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-red-400">
                        {origInv ? `${origInv.verdict} (${origInv.solverStatus})` : '—'}
                      </td>
                      <td className="px-2 py-3 text-slate-500">
                        <ArrowRight className="h-3.5 w-3.5" />
                      </td>
                      <td
                        className={`px-4 py-3 font-mono text-xs ${
                          repInv.verdict === 'PASSED'
                            ? 'text-emerald-400'
                            : repInv.verdict === 'VIOLATED'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {repInv.verdict} ({repInv.solverStatus})
                      </td>
                      <td className="px-6 py-3 text-right font-mono text-xs text-slate-300">
                        {fixed
                          ? 'Counterexample eliminated'
                          : origInv?.verdict === 'PASSED' && repInv.verdict === 'PASSED'
                            ? 'Remained verified'
                            : 'Needs review'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Visual React Flow toggle */}
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Visual Rule Graph Overlay</h3>
            <p className="text-xs text-slate-400">
              Switch between original and repaired graphs to inspect state flow and invariant outcomes
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-md bg-[#0b1117] p-1">
            <button
              type="button"
              onClick={() => setGraphMode('original')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                graphMode === 'original'
                  ? 'bg-[#1a2634] text-red-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Original (Vulnerable)
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('repaired')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                graphMode === 'repaired'
                  ? 'bg-[#1a2634] text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Repaired (Hardened)
            </button>
          </div>
        </div>
        <RuleFlowGraph
          policy={activePolicy}
          violatedIds={violatedIds}
          passedIds={passedIds}
          changedRuleIds={graphMode === 'repaired' ? changedRuleIds : undefined}
          height={420}
        />
      </section>
    </div>
  );
}
