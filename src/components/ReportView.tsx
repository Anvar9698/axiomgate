import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../lib/api';
import type { VerificationRunResult } from '../lib/types';

interface Props {
  runs: VerificationRunResult[];
  activeRunId: string;
}

export function ReportView({ runs, activeRunId }: Props) {
  const [selectedRunId, setSelectedRunId] = useState(activeRunId);
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRunId(activeRunId);
  }, [activeRunId]);

  useEffect(() => {
    if (!selectedRunId) return;
    let cancelled = false;
    setError(null);
    api
      .getReport(selectedRunId)
      .then((res) => {
        if (!cancelled) setReport(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load report');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRunId]);

  const handleDownload = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `axiomgate_report_${selectedRunId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-100">Verification Report</h2>
            <p className="mt-1 text-xs text-slate-400">
              Auditable JSON snapshot containing canonical AST, solver results, counterexamples,
              compiler version, and SHA-256 specification integrity hash.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Select verification run"
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="rounded-md border border-[#334358] bg-[#0b1117] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.policyName} ({r.overallStatus})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!report}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON Report
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-950/15 px-4 py-3 text-xs text-amber-200">
          Important: The SHA-256 digest in this report is an integrity identifier for the canonical
          specification and build metadata. It is <strong>not</strong> a mathematical proof
          certificate.
        </div>

        {error && <div className="mt-4 text-xs text-red-400">{error}</div>}

        {report && (
          <pre className="mt-4 max-h-[460px] overflow-auto rounded-md border border-[#243041] bg-[#0b1117] p-4 font-mono text-xs leading-relaxed text-slate-200">
            {JSON.stringify(report, null, 2)}
          </pre>
        )}
      </section>

      {/* Explicit Trust Boundaries */}
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <h3 className="text-base font-semibold text-slate-100">
          Trust Boundaries &amp; Honest Limitations
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 text-xs leading-relaxed text-slate-300 md:grid-cols-2">
          <div>
            <span className="font-semibold text-slate-100">Natural-language translation: </span>
            AI requirement extraction can misinterpret edge cases; human confirmation of the
            canonical AST is always required before verification.
          </div>
          <div>
            <span className="font-semibold text-slate-100">Scoped formal guarantee: </span>
            Verification covers only the constrained QF_LIA AST model, stated preconditions, and
            bounded integer domains — not arbitrary production code.
          </div>
          <div>
            <span className="font-semibold text-slate-100">Trusted computing base: </span>
            The AST validator, deterministic compilers, solver engine, and runtime integration
            remain part of the trusted computing base.
          </div>
          <div>
            <span className="font-semibold text-slate-100">UNKNOWN ≠ Safe: </span>
            Any solver timeout returns UNKNOWN ("Not verified"). UNSAT means no violation was found
            within the modeled assumptions, never an absolute security guarantee.
          </div>
          <div>
            <span className="font-semibold text-slate-100">Unsupported operations rejected: </span>
            Floating-point literals, division/modulo, and non-linear variable multiplication are
            rejected instead of silently approximated.
          </div>
          <div>
            <span className="font-semibold text-slate-100">Independent re-check: </span>
            Export the Z3 Python script or SMT-LIB2 file to re-verify every invariant inside an
            external Z3 installation and run integration tests before deployment.
          </div>
        </div>
      </section>
    </div>
  );
}
