import { useCallback, useEffect, useState } from 'react';
import {
  Code2,
  FileJson,
  FlaskConical,
  GitCompare,
  LayoutDashboard,
  Menu,
  PlusSquare,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CanonicalPolicy } from './shared/ast';
import {
  DEMO_SCENARIOS,
  REPAIRED_REFUND_POLICY,
  VULNERABLE_REFUND_POLICY,
  type DemoScenarioMeta,
} from './shared/demoPolicies';
import { api } from './lib/api';
import type { DashboardPayload, RepairResponse, VerificationRunResult } from './lib/types';
import { DashboardView } from './components/DashboardView';
import { WorkspaceView } from './components/WorkspaceView';
import { ResultsView } from './components/ResultsView';
import { CompareView } from './components/CompareView';
import { ExportView } from './components/ExportView';
import { ReportView } from './components/ReportView';
import { SandboxView } from './components/SandboxView';

type ViewId = 'dashboard' | 'sandbox' | 'workspace' | 'results' | 'compare' | 'export' | 'report';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'sandbox', label: 'Exploit Sandbox', icon: FlaskConical },
  { id: 'workspace', label: 'New Verification', icon: PlusSquare },
  { id: 'results', label: 'Verification Results', icon: ShieldCheck },
  { id: 'compare', label: 'Rule Comparison', icon: GitCompare },
  { id: 'export', label: 'Code Export', icon: Code2 },
  { id: 'report', label: 'Verification Report', icon: FileJson },
];

export default function App() {
  const [view, setView] = useState<ViewId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [activeRun, setActiveRun] = useState<VerificationRunResult | null>(null);
  const [activePolicy, setActivePolicy] = useState<CanonicalPolicy>(VULNERABLE_REFUND_POLICY);

  const [compareOriginal, setCompareOriginal] = useState<CanonicalPolicy>(VULNERABLE_REFUND_POLICY);
  const [compareRepaired, setCompareRepaired] = useState<CanonicalPolicy>(REPAIRED_REFUND_POLICY);
  const [compareOriginalRun, setCompareOriginalRun] = useState<VerificationRunResult | null>(null);
  const [compareRepairedRun, setCompareRepairedRun] = useState<VerificationRunResult | null>(null);
  const [compareRationale, setCompareRationale] = useState<string | undefined>(undefined);

  const [sandboxScenarioKey, setSandboxScenarioKey] = useState<DemoScenarioMeta['key']>('refunds');
  const [sandboxPrefillInputs, setSandboxPrefillInputs] = useState<Record<string, number | boolean | string> | null>(null);

  const refreshDashboard = useCallback(async () => {
    try {
      const data = await api.getDashboard();
      setDashboard(data);
      setLoadError(null);
      if (!activeRun && data.recentRuns.length > 0) {
        const vulnRun =
          data.recentRuns.find((r) => r.policyId === VULNERABLE_REFUND_POLICY.id) ??
          data.recentRuns[0];
        setActiveRun(vulnRun);
        const pol = data.policies.find((p) => p.id === vulnRun.policyId);
        if (pol) setActivePolicy(pol);
      }
      setCompareOriginalRun(
        (prev) =>
          prev ?? data.recentRuns.find((r) => r.policyId === VULNERABLE_REFUND_POLICY.id) ?? null
      );
      setCompareRepairedRun(
        (prev) =>
          prev ?? data.recentRuns.find((r) => r.policyId === REPAIRED_REFUND_POLICY.id) ?? null
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach AxiomGate backend');
    }
  }, [activeRun]);

  useEffect(() => {
    refreshDashboard();
  }, [refreshDashboard]);

  const handleOpenRun = (run: VerificationRunResult) => {
    setActiveRun(run);
    const pol = dashboard?.policies.find((p) => p.id === run.policyId);
    if (pol) setActivePolicy(pol);
    setView('results');
    setMobileMenuOpen(false);
  };

  const handleRunDemoVerification = async (policy: CanonicalPolicy) => {
    setBusy(true);
    try {
      const { run, policy: saved } = await api.runVerification({ policyId: policy.id });
      setActiveRun(run);
      setActivePolicy(saved);
      await refreshDashboard();
      setView('results');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCompareScenario = (scenario: DemoScenarioMeta) => {
    setCompareOriginal(scenario.vulnerable);
    setCompareRepaired(scenario.repaired);
    setCompareOriginalRun(
      dashboard?.recentRuns.find((r) => r.policyId === scenario.vulnerable.id) ?? null
    );
    setCompareRepairedRun(
      dashboard?.recentRuns.find((r) => r.policyId === scenario.repaired.id) ?? null
    );
    setCompareRationale(scenario.repaired.summary);
    setView('compare');
  };

  const handleOpenCompareByKey = (key?: DemoScenarioMeta['key']) => {
    const scenario = DEMO_SCENARIOS.find((s) => s.key === key) ?? DEMO_SCENARIOS[0];
    handleSelectCompareScenario(scenario);
  };

  const handleOpenSandbox = (
    key: DemoScenarioMeta['key'],
    inputs?: Record<string, number | boolean | string>
  ) => {
    setSandboxScenarioKey(key);
    setSandboxPrefillInputs(inputs ?? null);
    setView('sandbox');
  };

  const handleVerificationComplete = async (run: VerificationRunResult, policy: CanonicalPolicy) => {
    setActiveRun(run);
    setActivePolicy(policy);
    await refreshDashboard();
    setView('results');
  };

  const handleRepairComplete = async (res: RepairResponse) => {
    setCompareOriginal(activePolicy);
    setCompareOriginalRun(res.originalRun);
    setCompareRepaired(res.repairedPolicy);
    setCompareRepairedRun(res.repairedRun);
    setCompareRationale(res.rationale);
    if (res.repairedRun) {
      setActiveRun(res.repairedRun);
      setActivePolicy(res.repairedPolicy);
    }
    await refreshDashboard();
    setView('compare');
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === view)!;

  return (
    <div className="flex min-h-screen bg-[#0b1117] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#1f2937] bg-[#0d141d] lg:flex">
        <div className="flex h-14 items-center border-b border-[#1f2937] px-5">
          <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
            AxiomGate
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#162230] text-sky-300'
                    : 'text-slate-400 hover:bg-[#131d29] hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1f2937] p-4 text-[11px] leading-relaxed text-slate-500">
          <div className="font-medium text-slate-400">Formal Scope</div>
          <div className="mt-1">
            Bounded QF_LIA SMT over canonical integer-cent AST specifications.
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col border-r border-[#1f2937] bg-[#0d141d]">
            <div className="flex h-14 items-center justify-between border-b border-[#1f2937] px-5">
              <span className="font-display text-base font-bold text-slate-100">AxiomGate</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium ${
                      active ? 'bg-[#162230] text-sky-300' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#1f2937] bg-[#0b1117]/95 px-5 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="text-slate-400 hover:text-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-xs text-slate-400">
              <span className="font-medium text-slate-500">AxiomGate</span>
              <span aria-hidden="true">/</span>
              <span className="truncate font-semibold text-slate-100">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenSandbox(sandboxScenarioKey)}
              className="rounded-md bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 whitespace-nowrap shrink-0"
            >
              Launch Sandbox
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 p-6">
          {loadError && (
            <div className="mb-6 rounded-md border border-red-500/40 bg-red-950/30 p-4 text-xs text-red-200">
              {loadError}
            </div>
          )}

          {!dashboard ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-lg bg-[#111923]" />
              <div className="h-72 animate-pulse rounded-lg bg-[#111923]" />
            </div>
          ) : view === 'dashboard' ? (
            <DashboardView
              dashboard={dashboard}
              onOpenRun={handleOpenRun}
              onStartNew={() => setView('workspace')}
              onCompareDemo={handleOpenCompareByKey}
              onOpenSandbox={(key) => handleOpenSandbox(key)}
              onRunDemoVerification={handleRunDemoVerification}
              busy={busy}
            />
          ) : view === 'sandbox' ? (
            <SandboxView
              runs={dashboard.recentRuns}
              initialScenarioKey={sandboxScenarioKey}
              initialInputs={sandboxPrefillInputs}
              onConsumeInitialInputs={() => setSandboxPrefillInputs(null)}
            />
          ) : view === 'workspace' ? (
            <WorkspaceView
              initialPolicy={activePolicy}
              geminiConfigured={dashboard.trustMeta.geminiConfigured}
              onVerificationComplete={handleVerificationComplete}
            />
          ) : view === 'results' && activeRun ? (
            <ResultsView
              run={activeRun}
              policy={activePolicy}
              onRepairComplete={handleRepairComplete}
              onOpenExport={() => setView('export')}
              onOpenReport={() => setView('report')}
              onTryInSandbox={(key, inputs) => handleOpenSandbox(key, inputs)}
              geminiConfigured={dashboard.trustMeta.geminiConfigured}
            />
          ) : view === 'compare' ? (
            <CompareView
              originalPolicy={compareOriginal}
              repairedPolicy={compareRepaired}
              originalRun={compareOriginalRun}
              repairedRun={compareRepairedRun}
              rationale={compareRationale}
              onSelectScenario={handleSelectCompareScenario}
            />
          ) : view === 'export' ? (
            <ExportView policies={dashboard.policies} activePolicyId={activePolicy.id} />
          ) : view === 'report' ? (
            <ReportView
              runs={dashboard.recentRuns}
              activeRunId={activeRun?.id ?? dashboard.recentRuns[0]?.id ?? ''}
            />
          ) : (
            <div className="rounded-lg border border-[#243041] bg-[#111923] p-8 text-center text-sm text-slate-400">
              Select a verification run from the Dashboard to inspect results.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
