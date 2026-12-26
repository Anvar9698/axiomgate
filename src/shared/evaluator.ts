import type { CanonicalPolicy, Expr, PolicyVariable } from './ast.ts';

export type RuntimeValue = number | boolean | string;
export type Environment = Record<string, RuntimeValue>;

export function evaluateExpr(expr: Expr, env: Environment): RuntimeValue {
  switch (expr.kind) {
    case 'int':
      return expr.value;
    case 'bool':
      return expr.value;
    case 'enum':
      return expr.value;
    case 'var': {
      if (!(expr.name in env)) {
        throw new Error(`Missing runtime value for variable "${expr.name}"`);
      }
      return env[expr.name];
    }
    case 'add': {
      const l = evaluateExpr(expr.left, env);
      const r = evaluateExpr(expr.right, env);
      if (typeof l !== 'number' || typeof r !== 'number') {
        throw new Error('add requires numeric operands');
      }
      return l + r;
    }
    case 'sub': {
      const l = evaluateExpr(expr.left, env);
      const r = evaluateExpr(expr.right, env);
      if (typeof l !== 'number' || typeof r !== 'number') {
        throw new Error('sub requires numeric operands');
      }
      return l - r;
    }
    case 'mul_const': {
      const v = evaluateExpr(expr.expr, env);
      if (typeof v !== 'number') {
        throw new Error('mul_const requires numeric operand');
      }
      return v * expr.constant;
    }
    case 'cmp': {
      const l = evaluateExpr(expr.left, env);
      const r = evaluateExpr(expr.right, env);
      switch (expr.op) {
        case '==':
          return l === r;
        case '!=':
          return l !== r;
        case '<':
          return Number(l) < Number(r);
        case '<=':
          return Number(l) <= Number(r);
        case '>':
          return Number(l) > Number(r);
        case '>=':
          return Number(l) >= Number(r);
      }
    }
    case 'and':
      return expr.args.every((a) => Boolean(evaluateExpr(a, env)));
    case 'or':
      return expr.args.some((a) => Boolean(evaluateExpr(a, env)));
    case 'not':
      return !Boolean(evaluateExpr(expr.arg, env));
    case 'ite':
      return Boolean(evaluateExpr(expr.cond, env))
        ? evaluateExpr(expr.thenExpr, env)
        : evaluateExpr(expr.elseExpr, env);
  }
}

export function defaultForVar(v: PolicyVariable): RuntimeValue {
  if (v.type === 'Int') {
    if (v.min !== undefined && v.max !== undefined && 0 >= v.min && 0 <= v.max) return 0;
    return v.min ?? 0;
  }
  if (v.type === 'Bool') return false;
  return v.enumValues?.[0] ?? '';
}

export function evaluatePolicy(policy: CanonicalPolicy, inputs: Environment): Environment {
  const env: Environment = { ...inputs };
  const varMap = new Map(policy.variables.map((v) => [v.name, v]));

  // Evaluate rules in declared order
  for (const rule of policy.rules) {
    const target = varMap.get(rule.targetVar);
    if (rule.condition) {
      const condVal = Boolean(evaluateExpr(rule.condition, env));
      if (condVal) {
        env[rule.targetVar] = evaluateExpr(rule.value, env);
      } else if (rule.elseValue) {
        env[rule.targetVar] = evaluateExpr(rule.elseValue, env);
      } else if (target) {
        env[rule.targetVar] = defaultForVar(target);
      }
    } else {
      env[rule.targetVar] = evaluateExpr(rule.value, env);
    }
  }

  // Evaluate next-state transitions
  for (const st of policy.stateTransitions) {
    env[st.targetVar] = evaluateExpr(st.expr, env);
  }

  return env;
}

export function checkAssumptions(policy: CanonicalPolicy, env: Environment): boolean {
  return policy.assumptions.every((a) => Boolean(evaluateExpr(a.expr, env)));
}

export function checkBounds(policy: CanonicalPolicy, env: Environment): boolean {
  for (const v of policy.variables) {
    if (!(v.name in env)) continue;
    const val = env[v.name];
    if (v.type === 'Int') {
      if (typeof val !== 'number' || !Number.isInteger(val)) return false;
      if (v.min !== undefined && val < v.min) return false;
      if (v.max !== undefined && val > v.max) return false;
    } else if (v.type === 'Bool') {
      if (typeof val !== 'boolean') return false;
    } else if (v.type === 'Enum') {
      if (typeof val !== 'string' || (v.enumValues && !v.enumValues.includes(val))) return false;
    }
  }
  return true;
}
