import { useMemo } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { formatExpr, type CanonicalPolicy } from '../shared/ast';

interface RuleNodeData extends Record<string, unknown> {
  label: string;
  subtitle: string;
  detail: string;
  kind: 'state' | 'rule' | 'transition' | 'invariant';
  highlight?: 'violated' | 'passed' | 'changed';
}

function AxiomNode({ data }: { data: RuleNodeData }) {
  const borderMap: Record<string, string> = {
    violated: 'border-red-500/70 bg-red-950/20',
    passed: 'border-emerald-500/60 bg-emerald-950/15',
    changed: 'border-sky-400/70 bg-sky-950/20',
  };
  const baseClass =
    data.highlight && borderMap[data.highlight]
      ? borderMap[data.highlight]
      : data.kind === 'rule'
        ? 'border-[#334358] bg-[#141f2c]'
        : data.kind === 'invariant'
          ? 'border-[#2d3b4e] bg-[#111923]'
          : 'border-[#243041] bg-[#0f1722]';

  const kickerColor =
    data.highlight === 'violated'
      ? 'text-red-400'
      : data.highlight === 'passed'
        ? 'text-emerald-400'
        : data.highlight === 'changed'
          ? 'text-sky-300'
          : 'text-slate-400';

  return (
    <div className={`min-w-[230px] max-w-[270px] rounded-md border px-3 py-2.5 text-left ${baseClass}`}>
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !bg-slate-500 !border-none" />
      <div className={`text-[11px] font-medium tracking-wide ${kickerColor}`}>{data.subtitle}</div>
      <div className="mt-0.5 text-xs font-semibold text-slate-100">{data.label}</div>
      <div className="mt-1.5 break-words font-mono text-[10px] leading-relaxed text-slate-400">
        {data.detail}
      </div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !bg-slate-500 !border-none" />
    </div>
  );
}

const nodeTypes = { axiom: AxiomNode };

interface Props {
  policy: CanonicalPolicy;
  violatedIds?: Set<string>;
  passedIds?: Set<string>;
  changedRuleIds?: Set<string>;
  height?: number;
}

export function RuleFlowGraph({
  policy,
  violatedIds,
  passedIds,
  changedRuleIds,
  height = 380,
}: Props) {
  const { nodes, edges } = useMemo(() => {
    const ns: Node[] = [];
    const es: Edge[] = [];

    // Column 1: Grouped State & Input Variables
    const stateVars = policy.variables.filter((v) => v.role === 'state');
    const inputVars = policy.variables.filter((v) => v.role === 'input');

    ns.push({
      id: 'col-state',
      type: 'axiom',
      position: { x: 16, y: 36 },
      data: {
        kind: 'state',
        subtitle: 'Prior ledger state',
        label: 'Persistent Order State',
        detail: stateVars.map((v) => `${v.name}: ${v.type}`).join('\n'),
      },
    });
    ns.push({
      id: 'col-input',
      type: 'axiom',
      position: { x: 16, y: 200 },
      data: {
        kind: 'state',
        subtitle: 'Transaction request',
        label: 'Current Request Inputs',
        detail: inputVars.map((v) => `${v.name}: ${v.type}`).join('\n'),
      },
    });

    // Column 2: Canonical AST Rules
    policy.rules.forEach((rule, idx) => {
      const y = 16 + idx * 140;
      const condText = rule.condition ? formatExpr(rule.condition) : 'Always active';
      const shortCond = condText.length > 105 ? `${condText.slice(0, 102)}...` : condText;
      ns.push({
        id: `rule-${rule.id}`,
        type: 'axiom',
        position: { x: 330, y },
        data: {
          kind: 'rule',
          subtitle: `Rule -> ${rule.targetVar}`,
          label: rule.name,
          detail: `${shortCond}\n= ${formatExpr(rule.value)}`,
          highlight: changedRuleIds?.has(rule.id) ? 'changed' : undefined,
        },
      });
      es.push({
        id: `e-state-${rule.id}`,
        source: 'col-state',
        target: `rule-${rule.id}`,
        style: { stroke: '#334358', strokeWidth: 1.25 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#475569' },
      });
      es.push({
        id: `e-input-${rule.id}`,
        source: 'col-input',
        target: `rule-${rule.id}`,
        style: { stroke: '#334358', strokeWidth: 1.25 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#475569' },
      });
    });

    // Column 3: State Transitions
    policy.stateTransitions.forEach((st, idx) => {
      const y = 30 + idx * 125;
      ns.push({
        id: `st-${st.id}`,
        type: 'axiom',
        position: { x: 650, y },
        data: {
          kind: 'transition',
          subtitle: 'State transition',
          label: st.targetVar,
          detail: formatExpr(st.expr),
        },
      });
      const sourceRule = policy.rules[Math.min(idx, policy.rules.length - 1)];
      if (sourceRule) {
        es.push({
          id: `e-rule-st-${st.id}`,
          source: `rule-${sourceRule.id}`,
          target: `st-${st.id}`,
          style: { stroke: '#475569', strokeWidth: 1.25 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#64748b' },
        });
      }
    });

    // Column 4: Invariants
    policy.invariants.slice(0, 6).forEach((inv, idx) => {
      const y = 12 + idx * 88;
      const highlight = violatedIds?.has(inv.id)
        ? 'violated'
        : passedIds?.has(inv.id)
          ? 'passed'
          : undefined;
      ns.push({
        id: `inv-${inv.id}`,
        type: 'axiom',
        position: { x: 965, y },
        data: {
          kind: 'invariant',
          subtitle:
            highlight === 'violated'
              ? 'VIOLATED (SAT)'
              : highlight === 'passed'
                ? 'PASSED (UNSAT)'
                : `Invariant · ${inv.severity}`,
          label: inv.name,
          detail: formatExpr(inv.expr).slice(0, 86),
          highlight,
        },
      });
      const srcTransition = policy.stateTransitions[idx % Math.max(1, policy.stateTransitions.length)];
      if (srcTransition) {
        es.push({
          id: `e-st-inv-${inv.id}`,
          source: `st-${srcTransition.id}`,
          target: `inv-${inv.id}`,
          style: {
            stroke:
              highlight === 'violated' ? '#ef4444' : highlight === 'passed' ? '#10b981' : '#334358',
            strokeWidth: highlight ? 1.6 : 1.1,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color:
              highlight === 'violated' ? '#ef4444' : highlight === 'passed' ? '#10b981' : '#475569',
          },
        });
      }
    });

    return { nodes: ns, edges: es };
  }, [policy, violatedIds, passedIds, changedRuleIds]);

  return (
    <div style={{ height }} className="w-full overflow-hidden rounded-lg border border-[#243041] bg-[#0b1117]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.14 }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        panOnScroll
      >
        <Background color="#1d2836" gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
