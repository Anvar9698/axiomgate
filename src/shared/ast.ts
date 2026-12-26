import { z } from 'zod';

export const AST_VERSION = '1.2.0';
export const COMPILER_VERSION = 'AxiomGate-QF_LIA/1.2.0';

export const VarTypeSchema = z.enum(['Int', 'Bool', 'Enum']);
export type VarType = z.infer<typeof VarTypeSchema>;

export const VarRoleSchema = z.enum(['input', 'state', 'output', 'derived']);
export type VarRole = z.infer<typeof VarRoleSchema>;

export const CmpOpSchema = z.enum(['==', '!=', '<', '<=', '>', '>=']);
export type CmpOp = z.infer<typeof CmpOpSchema>;

export const PolicyVariableSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Variable names must be valid identifiers'),
    type: VarTypeSchema,
    role: VarRoleSchema.default('input'),
    min: z.number().int().optional(),
    max: z.number().int().optional(),
    enumValues: z.array(z.string().min(1)).optional(),
    description: z.string().optional(),
    unit: z.enum(['cents', 'days', 'count', 'boolean', 'enum']).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'Int') {
      if (v.min === undefined || v.max === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Int variable "${v.name}" must specify integer min and max bounds`,
        });
      } else if (v.min > v.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Int variable "${v.name}" has min (${v.min}) > max (${v.max})`,
        });
      }
    }
    if (v.type === 'Enum') {
      if (!v.enumValues || v.enumValues.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Enum variable "${v.name}" must define at least two enumValues`,
        });
      }
    }
  });

export type PolicyVariable = z.infer<typeof PolicyVariableSchema>;

export type Expr =
  | { kind: 'int'; value: number }
  | { kind: 'bool'; value: boolean }
  | { kind: 'enum'; value: string }
  | { kind: 'var'; name: string }
  | { kind: 'add'; left: Expr; right: Expr }
  | { kind: 'sub'; left: Expr; right: Expr }
  | { kind: 'mul_const'; expr: Expr; constant: number }
  | { kind: 'cmp'; op: CmpOp; left: Expr; right: Expr }
  | { kind: 'and'; args: Expr[] }
  | { kind: 'or'; args: Expr[] }
  | { kind: 'not'; arg: Expr }
  | { kind: 'ite'; cond: Expr; thenExpr: Expr; elseExpr: Expr };

const ALLOWED_EXPR_KINDS = new Set([
  'int',
  'bool',
  'enum',
  'var',
  'add',
  'sub',
  'mul_const',
  'cmp',
  'and',
  'or',
  'not',
  'ite',
]);

export const ExprSchema: z.ZodType<Expr> = z.lazy(() =>
  z.preprocess(
    (raw) => {
      if (raw && typeof raw === 'object' && 'kind' in raw) {
        const k = String((raw as { kind: unknown }).kind);
        if (!ALLOWED_EXPR_KINDS.has(k)) {
          throw new Error(
            `Unsupported AST operation "${k}". AxiomGate only accepts linear integer arithmetic (+, -, mul_const), comparisons, boolean logic (and, or, not), and ite.`
          );
        }
      }
      return raw;
    },
    z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('int'),
        value: z.number().int().finite(),
      }),
      z.object({
        kind: z.literal('bool'),
        value: z.boolean(),
      }),
      z.object({
        kind: z.literal('enum'),
        value: z.string().min(1),
      }),
      z.object({
        kind: z.literal('var'),
        name: z.string().min(1),
      }),
      z.object({
        kind: z.literal('add'),
        left: ExprSchema,
        right: ExprSchema,
      }),
      z.object({
        kind: z.literal('sub'),
        left: ExprSchema,
        right: ExprSchema,
      }),
      z.object({
        kind: z.literal('mul_const'),
        expr: ExprSchema,
        constant: z.number().int().finite(),
      }),
      z.object({
        kind: z.literal('cmp'),
        op: CmpOpSchema,
        left: ExprSchema,
        right: ExprSchema,
      }),
      z.object({
        kind: z.literal('and'),
        args: z.array(ExprSchema).min(1),
      }),
      z.object({
        kind: z.literal('or'),
        args: z.array(ExprSchema).min(1),
      }),
      z.object({
        kind: z.literal('not'),
        arg: ExprSchema,
      }),
      z.object({
        kind: z.literal('ite'),
        cond: ExprSchema,
        thenExpr: ExprSchema,
        elseExpr: ExprSchema,
      }),
    ])
  )
);

export const AssumptionSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  expr: ExprSchema,
});
export type Assumption = z.infer<typeof AssumptionSchema>;

export const PolicyRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  targetVar: z.string().min(1),
  condition: ExprSchema.nullable().default(null),
  value: ExprSchema,
  elseValue: ExprSchema.nullable().default(null),
});
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const StateTransitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  targetVar: z.string().min(1),
  expr: ExprSchema,
  description: z.string().optional(),
});
export type StateTransition = z.infer<typeof StateTransitionSchema>;

export const InvariantCategorySchema = z.enum([
  'refund_integrity',
  'bonus_uniqueness',
  'bonus_cap',
  'authorization_limit',
  'non_negative_payout',
  'refund_time_validity',
  'custom',
]);
export type InvariantCategory = z.infer<typeof InvariantCategorySchema>;

export const InvariantSeveritySchema = z.enum(['critical', 'high', 'medium']);
export type InvariantSeverity = z.infer<typeof InvariantSeveritySchema>;

export const PolicyInvariantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: InvariantCategorySchema.default('custom'),
  description: z.string().min(1),
  severity: InvariantSeveritySchema.default('high'),
  enabled: z.boolean().default(true),
  expr: ExprSchema,
  financialImpactExpr: ExprSchema.nullable().optional(),
  financialImpactNote: z.string().optional(),
});
export type PolicyInvariant = z.infer<typeof PolicyInvariantSchema>;

export const CanonicalPolicySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().default(AST_VERSION),
  summary: z.string().default(''),
  naturalLanguageSpec: z.string().default(''),
  domain: z.enum(['refunds', 'discounts', 'loyalty', 'payouts', 'approvals']).default('refunds'),
  isDemo: z.boolean().default(false),
  parentPolicyId: z.string().nullable().optional(),
  variables: z.array(PolicyVariableSchema).min(1),
  assumptions: z.array(AssumptionSchema).default([]),
  rules: z.array(PolicyRuleSchema).min(1),
  stateTransitions: z.array(StateTransitionSchema).default([]),
  invariants: z.array(PolicyInvariantSchema).default([]),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type CanonicalPolicy = z.infer<typeof CanonicalPolicySchema>;

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface PolicyValidationResult {
  valid: boolean;
  policy?: CanonicalPolicy;
  issues: ValidationIssue[];
  detectedUnsupportedOps: string[];
}

function scanUnsupportedOps(node: unknown, path: string, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item, idx) => scanUnsupportedOps(item, `${path}[${idx}]`, out));
    return;
  }
  const obj = node as Record<string, unknown>;
  if ('kind' in obj && typeof obj.kind === 'string' && !ALLOWED_EXPR_KINDS.has(obj.kind)) {
    out.push(`${path}: unsupported expression kind "${obj.kind}"`);
  }
  if (obj.kind === 'int' && typeof obj.value === 'number' && !Number.isInteger(obj.value)) {
    out.push(`${path}: floating-point literal ${obj.value} rejected (use integer cents)`);
  }
  if (obj.kind === 'mul_const' && typeof obj.constant === 'number' && !Number.isInteger(obj.constant)) {
    out.push(`${path}: non-integer multiplier ${obj.constant} rejected`);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'expr' || k === 'left' || k === 'right' || k === 'cond' || k === 'thenExpr' || k === 'elseExpr' || k === 'arg' || k === 'args' || k === 'value' || k === 'elseValue' || k === 'condition' || k === 'rules' || k === 'assumptions' || k === 'invariants' || k === 'stateTransitions') {
      scanUnsupportedOps(v, `${path}.${k}`, out);
    }
  }
}

function inferExprType(
  expr: Expr,
  varMap: Map<string, PolicyVariable>,
  issues: ValidationIssue[],
  path: string
): VarType | 'Unknown' {
  switch (expr.kind) {
    case 'int':
      return 'Int';
    case 'bool':
      return 'Bool';
    case 'enum':
      return 'Enum';
    case 'var': {
      const v = varMap.get(expr.name);
      if (!v) {
        issues.push({
          path,
          message: `Undeclared variable "${expr.name}"`,
          severity: 'error',
        });
        return 'Unknown';
      }
      return v.type;
    }
    case 'add':
    case 'sub': {
      const lt = inferExprType(expr.left, varMap, issues, `${path}.left`);
      const rt = inferExprType(expr.right, varMap, issues, `${path}.right`);
      if (lt !== 'Int' && lt !== 'Unknown') {
        issues.push({ path: `${path}.left`, message: `Expected Int operand for ${expr.kind}, got ${lt}`, severity: 'error' });
      }
      if (rt !== 'Int' && rt !== 'Unknown') {
        issues.push({ path: `${path}.right`, message: `Expected Int operand for ${expr.kind}, got ${rt}`, severity: 'error' });
      }
      return 'Int';
    }
    case 'mul_const': {
      const et = inferExprType(expr.expr, varMap, issues, `${path}.expr`);
      if (et !== 'Int' && et !== 'Unknown') {
        issues.push({ path: `${path}.expr`, message: `Expected Int operand for mul_const, got ${et}`, severity: 'error' });
      }
      return 'Int';
    }
    case 'cmp': {
      const lt = inferExprType(expr.left, varMap, issues, `${path}.left`);
      const rt = inferExprType(expr.right, varMap, issues, `${path}.right`);
      if (lt !== 'Unknown' && rt !== 'Unknown' && lt !== rt) {
        issues.push({
          path,
          message: `Type mismatch in comparison "${expr.op}": ${lt} vs ${rt}`,
          severity: 'error',
        });
      }
      if ((expr.op === '<' || expr.op === '<=' || expr.op === '>' || expr.op === '>=') && lt !== 'Int' && lt !== 'Unknown') {
        issues.push({
          path,
          message: `Ordering comparison "${expr.op}" is only supported on Int values`,
          severity: 'error',
        });
      }
      if (expr.left.kind === 'var' && expr.right.kind === 'enum') {
        const v = varMap.get(expr.left.name);
        if (v?.enumValues && !v.enumValues.includes(expr.right.value)) {
          issues.push({
            path: `${path}.right`,
            message: `Enum literal "${expr.right.value}" is not valid for "${v.name}" (${v.enumValues.join(', ')})`,
            severity: 'error',
          });
        }
      }
      if (expr.right.kind === 'var' && expr.left.kind === 'enum') {
        const v = varMap.get(expr.right.name);
        if (v?.enumValues && !v.enumValues.includes(expr.left.value)) {
          issues.push({
            path: `${path}.left`,
            message: `Enum literal "${expr.left.value}" is not valid for "${v.name}" (${v.enumValues.join(', ')})`,
            severity: 'error',
          });
        }
      }
      return 'Bool';
    }
    case 'and':
    case 'or': {
      expr.args.forEach((arg, idx) => {
        const t = inferExprType(arg, varMap, issues, `${path}.args[${idx}]`);
        if (t !== 'Bool' && t !== 'Unknown') {
          issues.push({ path: `${path}.args[${idx}]`, message: `Expected Bool in ${expr.kind}, got ${t}`, severity: 'error' });
        }
      });
      return 'Bool';
    }
    case 'not': {
      const t = inferExprType(expr.arg, varMap, issues, `${path}.arg`);
      if (t !== 'Bool' && t !== 'Unknown') {
        issues.push({ path: `${path}.arg`, message: `Expected Bool in not, got ${t}`, severity: 'error' });
      }
      return 'Bool';
    }
    case 'ite': {
      const ct = inferExprType(expr.cond, varMap, issues, `${path}.cond`);
      const tt = inferExprType(expr.thenExpr, varMap, issues, `${path}.thenExpr`);
      const et = inferExprType(expr.elseExpr, varMap, issues, `${path}.elseExpr`);
      if (ct !== 'Bool' && ct !== 'Unknown') {
        issues.push({ path: `${path}.cond`, message: `ITE condition must be Bool, got ${ct}`, severity: 'error' });
      }
      if (tt !== 'Unknown' && et !== 'Unknown' && tt !== et) {
        issues.push({ path, message: `ITE branches have mismatched types: ${tt} vs ${et}`, severity: 'error' });
      }
      return tt !== 'Unknown' ? tt : et;
    }
  }
}

export function validateCanonicalPolicy(raw: unknown): PolicyValidationResult {
  const unsupported: string[] = [];
  scanUnsupportedOps(raw, 'policy', unsupported);
  if (unsupported.length > 0) {
    return {
      valid: false,
      issues: unsupported.map((m) => ({ path: 'ast', message: m, severity: 'error' as const })),
      detectedUnsupportedOps: unsupported,
    };
  }

  let parsed: ReturnType<typeof CanonicalPolicySchema.safeParse>;
  try {
    parsed = CanonicalPolicySchema.safeParse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unsupported operation in AST';
    return {
      valid: false,
      issues: [{ path: 'ast', message: msg, severity: 'error' }],
      detectedUnsupportedOps: [msg],
    };
  }

  if (!parsed.success) {
    return {
      valid: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.') || 'policy',
        message: i.message,
        severity: 'error',
      })),
      detectedUnsupportedOps: [],
    };
  }

  const policy = parsed.data;
  const issues: ValidationIssue[] = [];
  const varMap = new Map<string, PolicyVariable>();

  for (const v of policy.variables) {
    if (varMap.has(v.name)) {
      issues.push({
        path: `variables.${v.name}`,
        message: `Duplicate variable declaration "${v.name}"`,
        severity: 'error',
      });
    } else {
      varMap.set(v.name, v);
    }
  }

  policy.assumptions.forEach((a, idx) => {
    const t = inferExprType(a.expr, varMap, issues, `assumptions[${idx}].expr`);
    if (t !== 'Bool' && t !== 'Unknown') {
      issues.push({
        path: `assumptions[${idx}].expr`,
        message: `Assumption must evaluate to Bool, got ${t}`,
        severity: 'error',
      });
    }
  });

  const definedTargets = new Set<string>();
  policy.rules.forEach((r, idx) => {
    const target = varMap.get(r.targetVar);
    if (!target) {
      issues.push({
        path: `rules[${idx}].targetVar`,
        message: `Rule target variable "${r.targetVar}" is not declared`,
        severity: 'error',
      });
    }
    if (definedTargets.has(r.targetVar)) {
      issues.push({
        path: `rules[${idx}].targetVar`,
        message: `Multiple rules assign to "${r.targetVar}". Keep one canonical rule per target variable.`,
        severity: 'error',
      });
    }
    definedTargets.add(r.targetVar);

    if (r.condition) {
      const ct = inferExprType(r.condition, varMap, issues, `rules[${idx}].condition`);
      if (ct !== 'Bool' && ct !== 'Unknown') {
        issues.push({
          path: `rules[${idx}].condition`,
          message: `Rule condition must evaluate to Bool, got ${ct}`,
          severity: 'error',
        });
      }
    }
    const vt = inferExprType(r.value, varMap, issues, `rules[${idx}].value`);
    if (target && vt !== 'Unknown' && vt !== target.type) {
      issues.push({
        path: `rules[${idx}].value`,
        message: `Rule assigns ${vt} to "${target.name}" (${target.type})`,
        severity: 'error',
      });
    }
    if (r.elseValue) {
      const et = inferExprType(r.elseValue, varMap, issues, `rules[${idx}].elseValue`);
      if (target && et !== 'Unknown' && et !== target.type) {
        issues.push({
          path: `rules[${idx}].elseValue`,
          message: `Rule elseValue assigns ${et} to "${target.name}" (${target.type})`,
          severity: 'error',
        });
      }
    }
  });

  policy.stateTransitions.forEach((st, idx) => {
    const target = varMap.get(st.targetVar);
    if (!target) {
      issues.push({
        path: `stateTransitions[${idx}].targetVar`,
        message: `State transition target "${st.targetVar}" is not declared`,
        severity: 'error',
      });
    }
    const vt = inferExprType(st.expr, varMap, issues, `stateTransitions[${idx}].expr`);
    if (target && vt !== 'Unknown' && vt !== target.type) {
      issues.push({
        path: `stateTransitions[${idx}].expr`,
        message: `State transition assigns ${vt} to "${target.name}" (${target.type})`,
        severity: 'error',
      });
    }
  });

  policy.invariants.forEach((inv, idx) => {
    const t = inferExprType(inv.expr, varMap, issues, `invariants[${idx}].expr`);
    if (t !== 'Bool' && t !== 'Unknown') {
      issues.push({
        path: `invariants[${idx}].expr`,
        message: `Invariant must evaluate to Bool, got ${t}`,
        severity: 'error',
      });
    }
    if (inv.financialImpactExpr) {
      const ft = inferExprType(inv.financialImpactExpr, varMap, issues, `invariants[${idx}].financialImpactExpr`);
      if (ft !== 'Int' && ft !== 'Unknown') {
        issues.push({
          path: `invariants[${idx}].financialImpactExpr`,
          message: `financialImpactExpr must evaluate to Int (cents), got ${ft}`,
          severity: 'error',
        });
      }
    }
  });

  const hasErrors = issues.some((i) => i.severity === 'error');
  return {
    valid: !hasErrors,
    policy: hasErrors ? undefined : policy,
    issues,
    detectedUnsupportedOps: [],
  };
}

export function formatExpr(expr: Expr): string {
  switch (expr.kind) {
    case 'int':
      return String(expr.value);
    case 'bool':
      return expr.value ? 'true' : 'false';
    case 'enum':
      return `"${expr.value}"`;
    case 'var':
      return expr.name;
    case 'add':
      return `(${formatExpr(expr.left)} + ${formatExpr(expr.right)})`;
    case 'sub':
      return `(${formatExpr(expr.left)} - ${formatExpr(expr.right)})`;
    case 'mul_const':
      return `(${formatExpr(expr.expr)} * ${expr.constant})`;
    case 'cmp':
      return `(${formatExpr(expr.left)} ${expr.op} ${formatExpr(expr.right)})`;
    case 'and':
      return `(${expr.args.map(formatExpr).join(' AND ')})`;
    case 'or':
      return `(${expr.args.map(formatExpr).join(' OR ')})`;
    case 'not':
      return `NOT(${formatExpr(expr.arg)})`;
    case 'ite':
      return `IF ${formatExpr(expr.cond)} THEN ${formatExpr(expr.thenExpr)} ELSE ${formatExpr(expr.elseExpr)}`;
  }
}

export function formatCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = `$${dollars.toLocaleString('en-US')}.${String(rem).padStart(2, '0')}`;
  return negative ? `-${formatted}` : formatted;
}
