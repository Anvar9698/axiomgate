import { COMPILER_VERSION, type CanonicalPolicy, type Expr } from '../../src/shared/ast.ts';

function exprToSmtLib(expr: Expr, enumMaps: Map<string, string[]>, currentEnumCtx?: string): string {
  switch (expr.kind) {
    case 'int':
      return expr.value < 0 ? `(- ${Math.abs(expr.value)})` : String(expr.value);
    case 'bool':
      return expr.value ? 'true' : 'false';
    case 'enum': {
      const vals = currentEnumCtx ? enumMaps.get(currentEnumCtx) : undefined;
      const idx = vals ? vals.indexOf(expr.value) : 0;
      return String(Math.max(0, idx));
    }
    case 'var':
      return expr.name;
    case 'add':
      return `(+ ${exprToSmtLib(expr.left, enumMaps)} ${exprToSmtLib(expr.right, enumMaps)})`;
    case 'sub':
      return `(- ${exprToSmtLib(expr.left, enumMaps)} ${exprToSmtLib(expr.right, enumMaps)})`;
    case 'mul_const': {
      const c = expr.constant < 0 ? `(- ${Math.abs(expr.constant)})` : String(expr.constant);
      return `(* ${c} ${exprToSmtLib(expr.expr, enumMaps)})`;
    }
    case 'cmp': {
      const op = expr.op === '==' ? '=' : expr.op;
      const ctxVar =
        expr.left.kind === 'var' && enumMaps.has(expr.left.name)
          ? expr.left.name
          : expr.right.kind === 'var' && enumMaps.has(expr.right.name)
            ? expr.right.name
            : undefined;
      if (expr.op === '!=') {
        return `(not (= ${exprToSmtLib(expr.left, enumMaps, ctxVar)} ${exprToSmtLib(expr.right, enumMaps, ctxVar)}))`;
      }
      return `(${op} ${exprToSmtLib(expr.left, enumMaps, ctxVar)} ${exprToSmtLib(expr.right, enumMaps, ctxVar)})`;
    }
    case 'and':
      return `(and ${expr.args.map((a) => exprToSmtLib(a, enumMaps)).join(' ')})`;
    case 'or':
      return `(or ${expr.args.map((a) => exprToSmtLib(a, enumMaps)).join(' ')})`;
    case 'not':
      return `(not ${exprToSmtLib(expr.arg, enumMaps)})`;
    case 'ite':
      return `(ite ${exprToSmtLib(expr.cond, enumMaps)} ${exprToSmtLib(expr.thenExpr, enumMaps, currentEnumCtx)} ${exprToSmtLib(expr.elseExpr, enumMaps, currentEnumCtx)})`;
  }
}

export function compileToSmtLib2(policy: CanonicalPolicy, invariantId?: string): string {
  const enumMaps = new Map<string, string[]>();
  const lines: string[] = [
    `; Generated deterministically by ${COMPILER_VERSION}`,
    `; Policy: ${policy.name} (AST v${policy.version})`,
    `; Logic: QF_LIA (Quantifier-Free Linear Integer Arithmetic)`,
    `(set-logic QF_LIA)`,
    '',
  ];

  for (const v of policy.variables) {
    if (v.type === 'Int') {
      lines.push(`(declare-const ${v.name} Int)`);
      if (v.min !== undefined) {
        const lo = v.min < 0 ? `(- ${Math.abs(v.min)})` : String(v.min);
        lines.push(`(assert (>= ${v.name} ${lo}))`);
      }
      if (v.max !== undefined) {
        const hi = v.max < 0 ? `(- ${Math.abs(v.max)})` : String(v.max);
        lines.push(`(assert (<= ${v.name} ${hi}))`);
      }
    } else if (v.type === 'Bool') {
      lines.push(`(declare-const ${v.name} Bool)`);
    } else {
      enumMaps.set(v.name, v.enumValues ?? []);
      lines.push(`(declare-const ${v.name} Int) ; Enum: ${(v.enumValues ?? []).join(', ')}`);
      lines.push(`(assert (and (>= ${v.name} 0) (<= ${v.name} ${(v.enumValues?.length ?? 1) - 1})))`);
    }
  }

  lines.push('', '; Domain Assumptions');
  for (const a of policy.assumptions) {
    lines.push(`; ${a.id}: ${a.description}`);
    lines.push(`(assert ${exprToSmtLib(a.expr, enumMaps)})`);
  }

  lines.push('', '; Canonical Rule Definitions');
  for (const r of policy.rules) {
    const elseExpr: Expr = r.elseValue ?? { kind: 'int', value: 0 };
    if (r.condition) {
      lines.push(`; ${r.id}: ${r.name}`);
      lines.push(
        `(assert (= ${r.targetVar} (ite ${exprToSmtLib(r.condition, enumMaps)} ${exprToSmtLib(r.value, enumMaps)} ${exprToSmtLib(elseExpr, enumMaps)})))`
      );
    } else {
      lines.push(`(assert (= ${r.targetVar} ${exprToSmtLib(r.value, enumMaps)}))`);
    }
  }

  lines.push('', '; Ledger State Transitions');
  for (const st of policy.stateTransitions) {
    lines.push(`(assert (= ${st.targetVar} ${exprToSmtLib(st.expr, enumMaps)}))`);
  }

  const targetInv = invariantId
    ? policy.invariants.find((i) => i.id === invariantId)
    : policy.invariants.find((i) => i.enabled);
  if (targetInv) {
    lines.push('', `; Violation Query for Invariant: ${targetInv.name}`);
    lines.push(`(assert (not ${exprToSmtLib(targetInv.expr, enumMaps)}))`);
  }

  lines.push('', '(check-sat)', '(get-model)');
  return lines.join('\n');
}

function exprToPy(expr: Expr, mode: 'runtime' | 'z3'): string {
  switch (expr.kind) {
    case 'int':
      return String(expr.value);
    case 'bool':
      return expr.value ? 'True' : 'False';
    case 'enum':
      return JSON.stringify(expr.value);
    case 'var':
      return expr.name;
    case 'add':
      return `(${exprToPy(expr.left, mode)} + ${exprToPy(expr.right, mode)})`;
    case 'sub':
      return `(${exprToPy(expr.left, mode)} - ${exprToPy(expr.right, mode)})`;
    case 'mul_const':
      return `(${exprToPy(expr.expr, mode)} * ${expr.constant})`;
    case 'cmp':
      return `(${exprToPy(expr.left, mode)} ${expr.op} ${exprToPy(expr.right, mode)})`;
    case 'and':
      if (mode === 'z3') return `z3.And(${expr.args.map((a) => exprToPy(a, mode)).join(', ')})`;
      return `(${expr.args.map((a) => exprToPy(a, mode)).join(' and ')})`;
    case 'or':
      if (mode === 'z3') return `z3.Or(${expr.args.map((a) => exprToPy(a, mode)).join(', ')})`;
      return `(${expr.args.map((a) => exprToPy(a, mode)).join(' or ')})`;
    case 'not':
      if (mode === 'z3') return `z3.Not(${exprToPy(expr.arg, mode)})`;
      return `(not ${exprToPy(expr.arg, mode)})`;
    case 'ite':
      if (mode === 'z3') {
        return `z3.If(${exprToPy(expr.cond, mode)}, ${exprToPy(expr.thenExpr, mode)}, ${exprToPy(expr.elseExpr, mode)})`;
      }
      return `(${exprToPy(expr.thenExpr, mode)} if ${exprToPy(expr.cond, mode)} else ${exprToPy(expr.elseExpr, mode)})`;
  }
}

export function compileToPython(policy: CanonicalPolicy): string {
  const inputVars = policy.variables.filter((v) => v.role === 'input' || v.role === 'state');
  const outputVars = policy.variables.filter((v) => v.role === 'output');
  const derivedVars = policy.variables.filter((v) => v.role === 'derived');
  const fnName = policy.id.replace(/[^a-zA-Z0-9_]/g, '_');

  const lines: string[] = [
    `"""`,
    `AxiomGate Deterministic Python Compiler Output`,
    `Compiler: ${COMPILER_VERSION}`,
    `Policy: ${policy.name}`,
    `AST Version: ${policy.version}`,
    ``,
    `NOTE: Formal verification applies strictly to the modeled canonical AST`,
    `semantics and declared assumptions. Run differential and integration tests`,
    `before deploying this generated module to production.`,
    `"""`,
    `from dataclasses import dataclass`,
    `from typing import Literal`,
    '',
    `@dataclass(frozen=True)`,
    `class PolicyInput:`,
  ];

  for (const v of inputVars) {
    const pyType =
      v.type === 'Int'
        ? 'int'
        : v.type === 'Bool'
          ? 'bool'
          : `Literal[${(v.enumValues ?? ['default']).map((e) => JSON.stringify(e)).join(', ')}]`;
    lines.push(`    ${v.name}: ${pyType}  # ${v.role}${v.unit ? ` (${v.unit})` : ''}`);
  }

  lines.push('', `@dataclass(frozen=True)`, `class PolicyResult:`);
  for (const v of [...outputVars, ...derivedVars]) {
    const pyType = v.type === 'Int' ? 'int' : v.type === 'Bool' ? 'bool' : 'str';
    lines.push(`    ${v.name}: ${pyType}  # ${v.role}`);
  }

  lines.push(
    '',
    `def validate_inputs(req: PolicyInput) -> None:`,
    `    """Strict domain and integer-only validation (no floats allowed)."""`
  );
  for (const v of inputVars) {
    if (v.type === 'Int') {
      lines.push(
        `    if type(req.${v.name}) is not int:`,
        `        raise TypeError("${v.name} must be an integer (cents/days), never float")`
      );
      if (v.min !== undefined && v.max !== undefined) {
        lines.push(
          `    if not (${v.min} <= req.${v.name} <= ${v.max}):`,
          `        raise ValueError(f"${v.name}={req.${v.name}} outside [${v.min}, ${v.max}]")`
        );
      }
    } else if (v.type === 'Bool') {
      lines.push(
        `    if type(req.${v.name}) is not bool:`,
        `        raise TypeError("${v.name} must be a bool")`
      );
    }
  }

  lines.push(
    '',
    `def evaluate_${fnName}(req: PolicyInput) -> PolicyResult:`,
    `    """Evaluate ${policy.name} (AST v${policy.version})."""`,
    `    validate_inputs(req)`,
    `    # Bind input and prior ledger state variables`
  );
  for (const v of inputVars) {
    lines.push(`    ${v.name} = req.${v.name}`);
  }

  lines.push('', `    # Check domain preconditions`);
  for (const a of policy.assumptions) {
    lines.push(`    if not ${exprToPy(a.expr, 'runtime')}:`);
    lines.push(`        raise ValueError(${JSON.stringify(`Precondition failed (${a.id}): ${a.description}`)})`);
  }

  lines.push('', `    # Canonical rules (source: AST v${policy.version})`);
  for (const r of policy.rules) {
    lines.push(`    # Rule ${r.id}: ${r.name}`);
    if (r.condition) {
      const elseStr = r.elseValue ? exprToPy(r.elseValue, 'runtime') : '0';
      lines.push(`    if ${exprToPy(r.condition, 'runtime')}:`);
      lines.push(`        ${r.targetVar} = ${exprToPy(r.value, 'runtime')}`);
      lines.push(`    else:`);
      lines.push(`        ${r.targetVar} = ${elseStr}`);
    } else {
      lines.push(`    ${r.targetVar} = ${exprToPy(r.value, 'runtime')}`);
    }
  }

  lines.push('', `    # Explicit ledger state transitions`);
  for (const st of policy.stateTransitions) {
    lines.push(`    ${st.targetVar} = ${exprToPy(st.expr, 'runtime')}`);
  }

  lines.push('', `    return PolicyResult(`);
  for (const v of [...outputVars, ...derivedVars]) {
    lines.push(`        ${v.name}=${v.name},`);
  }
  lines.push(`    )`);

  return lines.join('\n');
}

export function compileToZ3Python(policy: CanonicalPolicy): string {
  const lines: string[] = [
    `"""`,
    `AxiomGate Z3 Verification Script (z3-solver Python bindings)`,
    `Compiler: ${COMPILER_VERSION}`,
    `Policy: ${policy.name} (AST v${policy.version})`,
    `"""`,
    `import z3`,
    '',
    `def verify_policy(timeout_ms: int = 2500) -> list[dict]:`,
    `    # Declare variables`,
  ];

  for (const v of policy.variables) {
    if (v.type === 'Int') {
      lines.push(`    ${v.name} = z3.Int(${JSON.stringify(v.name)})`);
    } else if (v.type === 'Bool') {
      lines.push(`    ${v.name} = z3.Bool(${JSON.stringify(v.name)})`);
    } else {
      lines.push(`    ${v.name} = z3.String(${JSON.stringify(v.name)})`);
    }
  }

  lines.push('', `    base = []`);
  for (const v of policy.variables) {
    if (v.type === 'Int' && v.min !== undefined && v.max !== undefined) {
      lines.push(`    base.append(z3.And(${v.name} >= ${v.min}, ${v.name} <= ${v.max}))`);
    }
  }
  for (const a of policy.assumptions) {
    lines.push(`    base.append(${exprToPy(a.expr, 'z3')})  # ${a.id}`);
  }
  for (const r of policy.rules) {
    if (r.condition) {
      const elseStr = r.elseValue ? exprToPy(r.elseValue, 'z3') : '0';
      lines.push(`    base.append(${r.targetVar} == z3.If(${exprToPy(r.condition, 'z3')}, ${exprToPy(r.value, 'z3')}, ${elseStr}))`);
    } else {
      lines.push(`    base.append(${r.targetVar} == ${exprToPy(r.value, 'z3')})`);
    }
  }
  for (const st of policy.stateTransitions) {
    lines.push(`    base.append(${st.targetVar} == ${exprToPy(st.expr, 'z3')})`);
  }

  lines.push(
    '',
    `    invariants = [`,
    ...policy.invariants
      .filter((i) => i.enabled)
      .map((i) => `        (${JSON.stringify(i.id)}, ${JSON.stringify(i.name)}, ${exprToPy(i.expr, 'z3')}),`),
    `    ]`,
    '',
    `    results = []`,
    `    for inv_id, inv_name, expr in invariants:`,
    `        solver = z3.Solver()`,
    `        solver.set("timeout", timeout_ms)`,
    `        solver.add(*base)`,
    `        solver.add(z3.Not(expr))`,
    `        status = solver.check()`,
    `        entry = {"id": inv_id, "name": inv_name, "status": str(status).upper()}`,
    `        if status == z3.sat:`,
    `            m = solver.model()`,
    `            entry["counterexample"] = {str(d): str(m[d]) for d in m.decls()}`,
    `        results.append(entry)`,
    `    return results`,
    '',
    `if __name__ == "__main__":`,
    `    import json`,
    `    print(json.dumps(verify_policy(), indent=2))`,
  );

  return lines.join('\n');
}
