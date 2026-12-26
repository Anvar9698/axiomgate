import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { CanonicalPolicy } from '../shared/ast';
import { api } from '../lib/api';
import type { CodeExportResponse } from '../lib/types';

interface Props {
  policies: CanonicalPolicy[];
  activePolicyId: string;
}

type ExportTab = 'python' | 'z3' | 'smtlib2';

export function ExportView({ policies, activePolicyId }: Props) {
  const [selectedPolicyId, setSelectedPolicyId] = useState(activePolicyId);
  const [tab, setTab] = useState<ExportTab>('python');
  const [exported, setExported] = useState<CodeExportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSelectedPolicyId(activePolicyId);
  }, [activePolicyId]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .exportCode({ policyId: selectedPolicyId })
      .then((res) => {
        if (!cancelled) setExported(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Export failed');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPolicyId]);

  const activeCode =
    !exported
      ? ''
      : tab === 'python'
        ? exported.pythonCode
        : tab === 'z3'
          ? exported.z3PythonCode
          : exported.smtLib2;

  const fileExt = tab === 'smtlib2' ? 'smt2' : 'py';
  const fileSuffix = tab === 'python' ? 'policy' : tab === 'z3' ? 'verify_z3' : 'constraints';

  const handleCopy = async () => {
    if (!activeCode) return;
    await navigator.clipboard.writeText(activeCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!activeCode || !exported) return;
    const blob = new Blob([activeCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exported.policyId}_${fileSuffix}.${fileExt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#243041] bg-[#111923] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-100">Deterministic Code Export</h2>
            <p className="mt-1 text-xs text-slate-400">
              Compiled deterministically from the same canonical AST. Test generated code before
              production deployment.
            </p>
          </div>

          <select
            aria-label="Select policy to export"
            value={selectedPolicyId}
            onChange={(e) => setSelectedPolicyId(e.target.value)}
            className="rounded-md border border-[#334358] bg-[#0b1117] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#243041] pb-4">
          <div className="flex items-center gap-1 rounded-md bg-[#0b1117] p-1">
            <button
              type="button"
              onClick={() => setTab('python')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'python'
                  ? 'bg-[#1a2634] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Executable Python
            </button>
            <button
              type="button"
              onClick={() => setTab('z3')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'z3'
                  ? 'bg-[#1a2634] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Z3 Python Script
            </button>
            <button
              type="button"
              onClick={() => setTab('smtlib2')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'smtlib2'
                  ? 'bg-[#1a2634] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              SMT-LIB2
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#334358] bg-[#16202c] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1d2a3a] whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download .{fileExt}
            </button>
          </div>
        </div>

        {error && <div className="mt-4 text-xs text-red-400">{error}</div>}

        {exported && (
          <div className="mt-4">
            <div className="mb-2 font-mono text-[11px] text-slate-500">
              Compiler: {exported.compilerVersion} · AST v{exported.astVersion} · SHA-256:{' '}
              {exported.canonicalSpecSha256}
            </div>
            <pre className="max-h-[540px] overflow-auto rounded-md border border-[#243041] bg-[#0b1117] p-4 font-mono text-xs leading-relaxed text-slate-200">
              {activeCode}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
