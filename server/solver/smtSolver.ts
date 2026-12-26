import type { CanonicalPolicy, Expr } from '../../src/shared/ast.ts';

export type SolverStatus = 'SAT' | 'UNSAT' | 'UNKNOWN';

export interface SolverOptions {
  timeoutMs?: number;
  maxNodes?: number;
}

export interface SolverResult {
  status: SolverStatus;
  model?: Record<string, number | boolean | string>;
  reason?: string;
  durationMs: number;
  nodesExplored: number;
  simplexCalls: number;
}

// ============================================================================
// Exact BigInt Arithmetic & Rational Helpers (Zero Floating-Point Errors)
// ============================================================================

function absBig(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function floorDiv(a: bigint, b: bigint): bigint {
  if (b < 0n) {
    a = -a;
    b = -b;
  }
  const q = a / b;
  const r = a % b;
  return r < 0n ? q - 1n : q;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  if (b < 0n) {
    a = -a;
    b = -b;
  }
  const q = a / b;
  const r = a % b;
  return r > 0n ? q + 1n : q;
}

interface Rat {
  n: bigint;
  d: bigint; // always > 0
}

const ZERO: Rat = { n: 0n, d: 1n };
const ONE: Rat = { n: 1n, d: 1n };

function rat(n: bigint, d: bigint = 1n): Rat {
  if (n === 0n) return ZERO;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcdBig(n, d);
  return { n: n / g, d: d / g };
}

function ratAdd(a: Rat, b: Rat): Rat {
  if (a.n === 0n) return b;
  if (b.n === 0n) return a;
  return rat(a.n * b.d + b.n * a.d, a.d * b.d);
}

function ratSub(a: Rat, b: Rat): Rat {
  if (b.n === 0n) return a;
  return rat(a.n * b.d - b.n * a.d, a.d * b.d);
}

function ratMul(a: Rat, b: Rat): Rat {
  if (a.n === 0n || b.n === 0n) return ZERO;
  return rat(a.n * b.n, a.d * b.d);
}

function ratDiv(a: Rat, b: Rat): Rat {
  if (a.n === 0n) return ZERO;
  return rat(a.n * b.d, a.d * b.n);
}

function ratNeg(a: Rat): Rat {
  return a.n === 0n ? ZERO : { n: -a.n, d: a.d };
}

function ratCmp(a: Rat, b: Rat): number {
  const lhs = a.n * b.d;
  const rhs = b.n * a.d;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

// ============================================================================
// Linear Expressions & Constraints (sum(a_i * x_i) <= rhs)
// ============================================================================

export interface LinearTerm {
  coeffs: Map<number, bigint>;
  constant: bigint;
}

export interface LinearIneq {
  coeffs: Array<[number, bigint]>;
  rhs: bigint; // sum(a * x) <= rhs
}

type BoolAtom =
  | { kind: 'true' }
  | { kind: 'false' }
  | { kind: 'le'; ineq: LinearIneq }
  | { kind: 'not'; arg: BoolAtom }
  | { kind: 'and'; args: BoolAtom[] }
  | { kind: 'or'; args: BoolAtom[] };

function makeIneq(coeffsMap: Map<number, bigint>, rhs: bigint): LinearIneq | BoolAtom {
  const entries: Array<[number, bigint]> = [];
  for (const [v, c] of coeffsMap.entries()) {
    if (c !== 0n) entries.push([v, c]);
  }
  if (entries.length === 0) {
    return rhs >= 0n ? { kind: 'true' } : { kind: 'false' };
  }
  // Normalize by gcd of coefficients (tightening rhs via floor division)
  let g = 0n;
  for (const [, c] of entries) {
    g = g === 0n ? absBig(c) : gcdBig(g, c);
  }
  if (g > 1n) {
    return {
      coeffs: entries.map(([v, c]) => [v, c / g]),
      rhs: floorDiv(rhs, g),
    };
  }
  return { coeffs: entries, rhs };
}

function linearAdd(a: LinearTerm, b: LinearTerm): LinearTerm {
  const coeffs = new Map(a.coeffs);
  for (const [v, c] of b.coeffs.entries()) {
    const next = (coeffs.get(v) ?? 0n) + c;
    if (next === 0n) coeffs.delete(v);
    else coeffs.set(v, next);
  }
  return { coeffs, constant: a.constant + b.constant };
}

function linearSub(a: LinearTerm, b: LinearTerm): LinearTerm {
  const coeffs = new Map(a.coeffs);
  for (const [v, c] of b.coeffs.entries()) {
    const next = (coeffs.get(v) ?? 0n) - c;
    if (next === 0n) coeffs.delete(v);
    else coeffs.set(v, next);
  }
  return { coeffs, constant: a.constant - b.constant };
}

function linearScale(a: LinearTerm, k: bigint): LinearTerm {
  if (k === 0n) return { coeffs: new Map(), constant: 0n };
  const coeffs = new Map<number, bigint>();
  for (const [v, c] of a.coeffs.entries()) {
    coeffs.set(v, c * k);
  }
  return { coeffs, constant: a.constant * k };
}

function negateIneq(ineq: LinearIneq): LinearIneq {
  // NOT(sum(a_i x_i) <= rhs)  <=>  sum(a_i x_i) >= rhs + 1  <=>  sum(-a_i x_i) <= -(rhs + 1)
  return {
    coeffs: ineq.coeffs.map(([v, c]) => [v, -c]),
    rhs: -ineq.rhs - 1n,
  };
}

// ============================================================================
// Constraint Context (maps policy variables + auxiliary ITE vars to indices)
// ============================================================================

export class SmtContext {
  varNames: string[] = [];
  varIndex = new Map<string, number>();
  varTypes = new Map<string, 'Int' | 'Bool' | 'Enum'>();
  enumMaps = new Map<string, string[]>();
  lo: bigint[] = [];
  hi: bigint[] = [];
  auxConstraints: BoolAtom[] = [];
  private auxCounter = 0;

  addVar(name: string, type: 'Int' | 'Bool' | 'Enum', min: bigint, max: bigint, enumValues?: string[]): number {
    const existing = this.varIndex.get(name);
    if (existing !== undefined) return existing;
    const idx = this.varNames.length;
    this.varNames.push(name);
    this.varIndex.set(name, idx);
    this.varTypes.set(name, type);
    if (enumValues) this.enumMaps.set(name, enumValues);
    this.lo.push(min);
    this.hi.push(max);
    return idx;
  }

  addAuxInt(min: bigint, max: bigint): number {
    const name = `__aux_${this.auxCounter++}`;
    return this.addVar(name, 'Int', min, max);
  }

  addAuxBool(): number {
    const name = `__baux_${this.auxCounter++}`;
    return this.addVar(name, 'Bool', 0n, 1n);
  }

  loadPolicyVariables(policy: CanonicalPolicy): void {
    for (const v of policy.variables) {
      if (v.type === 'Int') {
        this.addVar(v.name, 'Int', BigInt(v.min ?? -1000000), BigInt(v.max ?? 1000000));
      } else if (v.type === 'Bool') {
        this.addVar(v.name, 'Bool', 0n, 1n);
      } else {
        const vals = v.enumValues ?? ['default'];
        this.addVar(v.name, 'Enum', 0n, BigInt(vals.length - 1), vals);
      }
    }
  }

  private getTermBounds(term: LinearTerm): { min: bigint; max: bigint } {
    let min = term.constant;
    let max = term.constant;
    for (const [v, c] of term.coeffs.entries()) {
      if (c > 0n) {
        min += c * this.lo[v];
        max += c * this.hi[v];
      } else {
        min += c * this.hi[v];
        max += c * this.lo[v];
      }
    }
    return { min, max };
  }

  encodeLinear(expr: Expr, enumContext?: string[]): LinearTerm {
    switch (expr.kind) {
      case 'int':
        return { coeffs: new Map(), constant: BigInt(expr.value) };
      case 'bool':
        return { coeffs: new Map(), constant: expr.value ? 1n : 0n };
      case 'enum': {
        if (enumContext) {
          const idx = enumContext.indexOf(expr.value);
          if (idx >= 0) return { coeffs: new Map(), constant: BigInt(idx) };
        }
        return { coeffs: new Map(), constant: 0n };
      }
      case 'var': {
        const idx = this.varIndex.get(expr.name);
        if (idx === undefined) throw new Error(`Unknown SMT variable: ${expr.name}`);
        return { coeffs: new Map([[idx, 1n]]), constant: 0n };
      }
      case 'add':
        return linearAdd(this.encodeLinear(expr.left, enumContext), this.encodeLinear(expr.right, enumContext));
      case 'sub':
        return linearSub(this.encodeLinear(expr.left, enumContext), this.encodeLinear(expr.right, enumContext));
      case 'mul_const':
        return linearScale(this.encodeLinear(expr.expr, enumContext), BigInt(expr.constant));
      case 'ite': {
        const condAtom = this.encodeBool(expr.cond);
        const thenTerm = this.encodeLinear(expr.thenExpr, enumContext);
        const elseTerm = this.encodeLinear(expr.elseExpr, enumContext);
        const tb = this.getTermBounds(thenTerm);
        const eb = this.getTermBounds(elseTerm);
        const min = tb.min < eb.min ? tb.min : eb.min;
        const max = tb.max > eb.max ? tb.max : eb.max;
        const aux = this.addAuxInt(min, max);
        const auxTerm: LinearTerm = { coeffs: new Map([[aux, 1n]]), constant: 0n };
        // cond => aux == thenTerm, !cond => aux == elseTerm
        this.auxConstraints.push({
          kind: 'or',
          args: [{ kind: 'not', arg: condAtom }, this.eqTerms(auxTerm, thenTerm)],
        });
        this.auxConstraints.push({
          kind: 'or',
          args: [condAtom, this.eqTerms(auxTerm, elseTerm)],
        });
        return auxTerm;
      }
      default: {
        // Boolean expression used as 0/1 integer value
        const b = this.encodeBool(expr);
        const aux = this.addAuxBool();
        const auxTerm: LinearTerm = { coeffs: new Map([[aux, 1n]]), constant: 0n };
        this.auxConstraints.push({
          kind: 'or',
          args: [{ kind: 'not', arg: b }, this.leTerms(this.constTerm(1n), auxTerm)],
        });
        this.auxConstraints.push({
          kind: 'or',
          args: [b, this.leTerms(auxTerm, this.constTerm(0n))],
        });
        return auxTerm;
      }
    }
  }

  private constTerm(c: bigint): LinearTerm {
    return { coeffs: new Map(), constant: c };
  }

  private leTerms(lhs: LinearTerm, rhs: LinearTerm): BoolAtom {
    const diff = linearSub(lhs, rhs);
    const res = makeIneq(diff.coeffs, -diff.constant);
    return 'kind' in res ? res : { kind: 'le', ineq: res };
  }

  private eqTerms(lhs: LinearTerm, rhs: LinearTerm): BoolAtom {
    return {
      kind: 'and',
      args: [this.leTerms(lhs, rhs), this.leTerms(rhs, lhs)],
    };
  }

  encodeBool(expr: Expr): BoolAtom {
    switch (expr.kind) {
      case 'bool':
        return expr.value ? { kind: 'true' } : { kind: 'false' };
      case 'var': {
        const idx = this.varIndex.get(expr.name);
        if (idx === undefined) throw new Error(`Unknown SMT bool variable: ${expr.name}`);
        // Bool var == true <=> x >= 1 <=> -x <= -1
        return { kind: 'le', ineq: { coeffs: [[idx, -1n]], rhs: -1n } };
      }
      case 'not':
        return { kind: 'not', arg: this.encodeBool(expr.arg) };
      case 'and':
        return { kind: 'and', args: expr.args.map((a) => this.encodeBool(a)) };
      case 'or':
        return { kind: 'or', args: expr.args.map((a) => this.encodeBool(a)) };
      case 'ite': {
        const c = this.encodeBool(expr.cond);
        const t = this.encodeBool(expr.thenExpr);
        const e = this.encodeBool(expr.elseExpr);
        return {
          kind: 'and',
          args: [
            { kind: 'or', args: [{ kind: 'not', arg: c }, t] },
            { kind: 'or', args: [c, e] },
          ],
        };
      }
      case 'cmp': {
        let enumCtx: string[] | undefined;
        if (expr.left.kind === 'var' && this.enumMaps.has(expr.left.name)) {
          enumCtx = this.enumMaps.get(expr.left.name);
        } else if (expr.right.kind === 'var' && this.enumMaps.has(expr.right.name)) {
          enumCtx = this.enumMaps.get(expr.right.name);
        }
        const leftIsBool =
          expr.left.kind === 'bool' ||
          expr.left.kind === 'and' ||
          expr.left.kind === 'or' ||
          expr.left.kind === 'not' ||
          expr.left.kind === 'cmp' ||
          (expr.left.kind === 'var' && this.varTypes.get(expr.left.name) === 'Bool');
        const rightIsBool =
          expr.right.kind === 'bool' ||
          expr.right.kind === 'and' ||
          expr.right.kind === 'or' ||
          expr.right.kind === 'not' ||
          expr.right.kind === 'cmp' ||
          (expr.right.kind === 'var' && this.varTypes.get(expr.right.name) === 'Bool');

        if ((leftIsBool || rightIsBool) && (expr.op === '==' || expr.op === '!=')) {
          const lb = this.encodeBool(expr.left);
          const rb = this.encodeBool(expr.right);
          const eq: BoolAtom = {
            kind: 'and',
            args: [
              { kind: 'or', args: [{ kind: 'not', arg: lb }, rb] },
              { kind: 'or', args: [lb, { kind: 'not', arg: rb }] },
            ],
          };
          return expr.op === '==' ? eq : { kind: 'not', arg: eq };
        }

        const lt = this.encodeLinear(expr.left, enumCtx);
        const rt = this.encodeLinear(expr.right, enumCtx);
        switch (expr.op) {
          case '<=':
            return this.leTerms(lt, rt);
          case '>=':
            return this.leTerms(rt, lt);
          case '<':
            return this.leTerms(lt, { coeffs: rt.coeffs, constant: rt.constant - 1n });
          case '>':
            return this.leTerms(rt, { coeffs: lt.coeffs, constant: lt.constant - 1n });
          case '==':
            return this.eqTerms(lt, rt);
          case '!=':
            return {
              kind: 'or',
              args: [
                this.leTerms(lt, { coeffs: rt.coeffs, constant: rt.constant - 1n }),
                this.leTerms(rt, { coeffs: lt.coeffs, constant: lt.constant - 1n }),
              ],
            };
        }
      }
      default:
        throw new Error(`Expected boolean expression, got "${expr.kind}"`);
    }
  }

  encodeAssignment(targetName: string, valueExpr: Expr): BoolAtom {
    const tType = this.varTypes.get(targetName);
    if (tType === 'Bool') {
      const lhs = this.encodeBool({ kind: 'var', name: targetName });
      const rhs = this.encodeBool(valueExpr);
      return {
        kind: 'and',
        args: [
          { kind: 'or', args: [{ kind: 'not', arg: lhs }, rhs] },
          { kind: 'or', args: [lhs, { kind: 'not', arg: rhs }] },
        ],
      };
    }
    const enumCtx = this.enumMaps.get(targetName);
    const lt = this.encodeLinear({ kind: 'var', name: targetName }, enumCtx);
    const rt = this.encodeLinear(valueExpr, enumCtx);
    return this.eqTerms(lt, rt);
  }
}

// ============================================================================
// NNF + CNF Conversion (with Tseitin auxiliaries for deep OR-of-ANDs)
// ============================================================================

function toNNF(atom: BoolAtom, negated = false): BoolAtom {
  switch (atom.kind) {
    case 'true':
      return negated ? { kind: 'false' } : { kind: 'true' };
    case 'false':
      return negated ? { kind: 'true' } : { kind: 'false' };
    case 'le':
      return negated ? { kind: 'le', ineq: negateIneq(atom.ineq) } : atom;
    case 'not':
      return toNNF(atom.arg, !negated);
    case 'and': {
      const args = atom.args.map((a) => toNNF(a, negated));
      return negated ? { kind: 'or', args } : { kind: 'and', args };
    }
    case 'or': {
      const args = atom.args.map((a) => toNNF(a, negated));
      return negated ? { kind: 'and', args } : { kind: 'or', args };
    }
  }
}

function atomToClauses(atom: BoolAtom, ctx: SmtContext): LinearIneq[][] {
  const nnf = toNNF(atom, false);
  const clauses: LinearIneq[][] = [];

  function emit(node: BoolAtom): void {
    switch (node.kind) {
      case 'true':
        return;
      case 'false':
        clauses.push([]); // Empty clause = UNSAT
        return;
      case 'le':
        clauses.push([node.ineq]);
        return;
      case 'and':
        for (const a of node.args) emit(a);
        return;
      case 'or': {
        // Check if every child is a simple leaf literal
        const simple: LinearIneq[] = [];
        let allSimple = true;
        let hasTrue = false;
        for (const a of node.args) {
          if (a.kind === 'true') {
            hasTrue = true;
            break;
          }
          if (a.kind === 'false') continue;
          if (a.kind === 'le') {
            simple.push(a.ineq);
          } else {
            allSimple = false;
            break;
          }
        }
        if (hasTrue) return;
        if (allSimple) {
          clauses.push(simple);
          return;
        }
        // Use Tseitin auxiliary boolean variables to avoid exponential blowup
        const disjLits: LinearIneq[] = [];
        for (const a of node.args) {
          if (a.kind === 'true') return;
          if (a.kind === 'false') continue;
          if (a.kind === 'le') {
            disjLits.push(a.ineq);
          } else {
            const b = ctx.addAuxBool();
            const bTrue: LinearIneq = { coeffs: [[b, -1n]], rhs: -1n };
            const bFalse: LinearIneq = { coeffs: [[b, 1n]], rhs: 0n };
            disjLits.push(bTrue);
            // b => a
            const childClauses = atomToClauses(a, ctx);
            for (const cc of childClauses) {
              clauses.push([bFalse, ...cc]);
            }
          }
        }
        clauses.push(disjLits);
        return;
      }
      case 'not':
        emit(toNNF(node, false));
        return;
    }
  }

  emit(nnf);
  return clauses;
}

// ============================================================================
// Exact Interval Bound Propagation + Two-Phase Rational Simplex (BigInt)
// ============================================================================

function evalIneqBounds(ineq: LinearIneq, lo: bigint[], hi: bigint[]): { minSum: bigint; maxSum: bigint } {
  let minSum = 0n;
  let maxSum = 0n;
  for (const [v, c] of ineq.coeffs) {
    if (c > 0n) {
      minSum += c * lo[v];
      maxSum += c * hi[v];
    } else {
      minSum += c * hi[v];
      maxSum += c * lo[v];
    }
  }
  return { minSum, maxSum };
}

function tightenBounds(ineqs: LinearIneq[], lo: bigint[], hi: bigint[]): boolean {
  let changed = true;
  let passes = 0;
  const MAX_PASSES = 64;
  while (changed && passes < MAX_PASSES) {
    changed = false;
    passes++;
    for (const ineq of ineqs) {
      let minSum = 0n;
      for (const [v, c] of ineq.coeffs) {
        minSum += c > 0n ? c * lo[v] : c * hi[v];
      }
      if (minSum > ineq.rhs) return false;

      for (const [v, c] of ineq.coeffs) {
        const selfMin = c > 0n ? c * lo[v] : c * hi[v];
        const restMin = minSum - selfMin;
        const limit = ineq.rhs - restMin; // c * x_v <= limit
        if (c > 0n) {
          const newHi = floorDiv(limit, c);
          if (newHi < hi[v]) {
            hi[v] = newHi;
            if (hi[v] < lo[v]) return false;
            changed = true;
          }
        } else {
          // (-|c|) * x_v <= limit => x_v >= ceil(limit / c)
          const newLo = ceilDiv(limit, c);
          if (newLo > lo[v]) {
            lo[v] = newLo;
            if (lo[v] > hi[v]) return false;
            changed = true;
          }
        }
      }
    }
  }
  return true;
}

/**
 * Exact BigInt Two-Phase Simplex feasibility check for:
 *   sum_j a_{ij} * x_j <= rhs_i   for all i
 *   lo_j <= x_j <= hi_j            for all j
 *
 * Shifts variables to y_j = x_j - lo_j >= 0 with upper bounds y_j <= hi_j - lo_j.
 * Uses Bland's rule for guaranteed finite termination.
 */
function checkRationalFeasibility(
  ineqs: LinearIneq[],
  lo: bigint[],
  hi: bigint[],
  deadline: number
): { status: 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN'; values?: Rat[] } {
  const n = lo.length;

  // Quick check: if every variable is fixed, directly verify all constraints
  let allFixed = true;
  for (let i = 0; i < n; i++) {
    if (lo[i] !== hi[i]) {
      allFixed = false;
      break;
    }
  }
  if (allFixed) {
    for (const ineq of ineqs) {
      let s = 0n;
      for (const [v, c] of ineq.coeffs) s += c * lo[v];
      if (s > ineq.rhs) return { status: 'INFEASIBLE' };
    }
    return { status: 'FEASIBLE', values: lo.map((v) => rat(v)) };
  }

  // Only include active variables that appear in some inequality
  const activeSet = new Set<number>();
  const activeIneqs: LinearIneq[] = [];
  for (const ineq of ineqs) {
    const { minSum, maxSum } = evalIneqBounds(ineq, lo, hi);
    if (minSum > ineq.rhs) return { status: 'INFEASIBLE' };
    if (maxSum <= ineq.rhs) continue; // Redundant constraint
    activeIneqs.push(ineq);
    for (const [v] of ineq.coeffs) activeSet.add(v);
  }

  if (activeIneqs.length === 0) {
    return { status: 'FEASIBLE', values: lo.map((v) => rat(v)) };
  }

  // Map active vars to compact columns 0..k-1
  const activeVars = Array.from(activeSet).sort((a, b) => a - b);
  const varToCol = new Map<number, number>();
  activeVars.forEach((v, idx) => varToCol.set(v, idx));
  const k = activeVars.length;

  // Build shifted inequalities A y <= b, y >= 0, plus upper bounds y_c <= hi - lo
  interface ShiftedRow {
    coeffs: Map<number, bigint>;
    b: bigint;
  }
  const rows: ShiftedRow[] = [];
  for (const ineq of activeIneqs) {
    let b = ineq.rhs;
    const coeffs = new Map<number, bigint>();
    for (const [v, c] of ineq.coeffs) {
      b -= c * lo[v];
      const col = varToCol.get(v)!;
      if (lo[v] !== hi[v]) coeffs.set(col, c);
    }
    if (coeffs.size === 0) {
      if (b < 0n) return { status: 'INFEASIBLE' };
      continue;
    }
    rows.push({ coeffs, b });
  }
  for (let c = 0; c < k; c++) {
    const v = activeVars[c];
    if (hi[v] > lo[v]) {
      rows.push({ coeffs: new Map([[c, 1n]]), b: hi[v] - lo[v] });
    }
  }

  const m = rows.length;
  // Variables: k original y vars, m slack vars, plus artificial vars for b < 0 rows
  const artCols: number[] = [];
  const artRowIndices: number[] = [];
  for (let i = 0; i < m; i++) {
    if (rows[i].b < 0n) {
      artCols.push(k + m + artCols.length);
      artRowIndices.push(i);
    }
  }

  const numArt = artCols.length;
  // Fast path: if all b >= 0, y = 0 is immediately feasible!
  if (numArt === 0) {
    return { status: 'FEASIBLE', values: lo.map((v) => rat(v)) };
  }

  const totalCols = k + m + numArt;
  // Tableau has m constraint rows + 1 objective row (row m) to minimize sum(artificial)
  const T: Rat[][] = Array.from({ length: m + 1 }, () => Array<Rat>(totalCols + 1).fill(ZERO));
  const basis: number[] = new Array<number>(m);

  let artCounter = 0;
  for (let i = 0; i < m; i++) {
    const row = rows[i];
    if (row.b >= 0n) {
      for (const [col, coef] of row.coeffs.entries()) T[i][col] = rat(coef);
      T[i][k + i] = ONE;
      T[i][totalCols] = rat(row.b);
      basis[i] = k + i;
    } else {
      // Multiply by -1 so RHS >= 0: -sum(a*y) - s_i + a_i = -b
      for (const [col, coef] of row.coeffs.entries()) T[i][col] = rat(-coef);
      T[i][k + i] = rat(-1n);
      const aCol = k + m + artCounter++;
      T[i][aCol] = ONE;
      T[i][totalCols] = rat(-row.b);
      basis[i] = aCol;
    }
  }

  // Objective: minimize sum(art) <=> maximize -sum(art)
  // Row m: z + sum(a_j) = 0 -> subtract each row with artificial in basis
  for (let idx = 0; idx < artRowIndices.length; idx++) {
    const r = artRowIndices[idx];
    const aCol = artCols[idx];
    for (let j = 0; j <= totalCols; j++) {
      if (j === aCol) continue;
      T[m][j] = ratSub(T[m][j], T[r][j]);
    }
  }

  const MAX_PIVOTS = 800;
  for (let iter = 0; iter < MAX_PIVOTS; iter++) {
    if (iter % 32 === 0 && performance.now() > deadline) {
      return { status: 'UNKNOWN' };
    }
    // Bland's rule: first column with negative reduced cost
    let enter = -1;
    for (let j = 0; j < totalCols; j++) {
      if (T[m][j].n < 0n) {
        enter = j;
        break;
      }
    }
    if (enter === -1) break; // Optimal!

    let leave = -1;
    let bestRatio: Rat | null = null;
    for (let i = 0; i < m; i++) {
      const a = T[i][enter];
      if (a.n > 0n) {
        const ratio = ratDiv(T[i][totalCols], a);
        if (
          bestRatio === null ||
          ratCmp(ratio, bestRatio) < 0 ||
          (ratCmp(ratio, bestRatio) === 0 && basis[i] < basis[leave])
        ) {
          bestRatio = ratio;
          leave = i;
        }
      }
    }
    if (leave === -1) {
      // Unbounded (shouldn't happen with bounded vars, treat as feasible unknown)
      return { status: 'UNKNOWN' };
    }

    // Pivot at (leave, enter)
    const pivot = T[leave][enter];
    for (let j = 0; j <= totalCols; j++) {
      T[leave][j] = ratDiv(T[leave][j], pivot);
    }
    for (let i = 0; i <= m; i++) {
      if (i === leave) continue;
      const factor = T[i][enter];
      if (factor.n === 0n) continue;
      for (let j = 0; j <= totalCols; j++) {
        T[i][j] = ratSub(T[i][j], ratMul(factor, T[leave][j]));
      }
    }
    basis[leave] = enter;
  }

  // Objective value is -T[m][totalCols] (since we minimized sum(art), feasible iff sum(art) == 0)
  const objVal = ratNeg(T[m][totalCols]);
  if (objVal.n > 0n) {
    return { status: 'INFEASIBLE' };
  }

  // Extract solution x_v = lo_v + y_c
  const values: Rat[] = lo.map((v) => rat(v));
  for (let i = 0; i < m; i++) {
    const bCol = basis[i];
    if (bCol < k) {
      const v = activeVars[bCol];
      values[v] = ratAdd(rat(lo[v]), T[i][totalCols]);
    }
  }
  return { status: 'FEASIBLE', values };
}

// ============================================================================
// Main DPLL(QF_LIA) Search
// ============================================================================

export function solveConstraints(
  ctx: SmtContext,
  formulas: BoolAtom[],
  options: SolverOptions = {}
): SolverResult {
  const start = performance.now();
  const timeoutMs = options.timeoutMs ?? 2500;
  const maxNodes = options.maxNodes ?? 2500;
  const deadline = start + timeoutMs;

  const allClauses: LinearIneq[][] = [];
  for (const f of [...ctx.auxConstraints, ...formulas]) {
    allClauses.push(...atomToClauses(f, ctx));
  }

  let nodesExplored = 0;
  let simplexCalls = 0;
  let hitBudget = false;

  function extractModel(lo: bigint[]): Record<string, number | boolean | string> {
    const model: Record<string, number | boolean | string> = {};
    for (let i = 0; i < ctx.varNames.length; i++) {
      const name = ctx.varNames[i];
      if (name.startsWith('__aux_') || name.startsWith('__baux_')) continue;
      const t = ctx.varTypes.get(name);
      if (t === 'Bool') {
        model[name] = lo[i] !== 0n;
      } else if (t === 'Enum') {
        const vals = ctx.enumMaps.get(name) ?? [];
        model[name] = vals[Number(lo[i])] ?? vals[0] ?? '';
      } else {
        model[name] = Number(lo[i]);
      }
    }
    return model;
  }

  function search(
    activeIneqs: LinearIneq[],
    clauses: LinearIneq[][],
    lo: bigint[],
    hi: bigint[]
  ): Record<string, number | boolean | string> | null {
    nodesExplored++;
    if (nodesExplored > maxNodes || performance.now() > deadline) {
      hitBudget = true;
      return null;
    }

    const nextActive = activeIneqs.slice();
    let pending = clauses;

    // Unit propagation + bound tightening loop
    while (true) {
      if (!tightenBounds(nextActive, lo, hi)) return null;

      const remaining: LinearIneq[][] = [];
      let addedUnit = false;
      for (const clause of pending) {
        let satisfied = false;
        const alive: LinearIneq[] = [];
        for (const lit of clause) {
          const { minSum, maxSum } = evalIneqBounds(lit, lo, hi);
          if (maxSum <= lit.rhs) {
            satisfied = true;
            break;
          }
          if (minSum <= lit.rhs) {
            alive.push(lit);
          }
        }
        if (satisfied) continue;
        if (alive.length === 0) return null; // Conflict!
        if (alive.length === 1) {
          nextActive.push(alive[0]);
          addedUnit = true;
        } else {
          remaining.push(alive);
        }
      }
      pending = remaining;
      if (!addedUnit) break;
    }

    // Check remaining disjunctions (branch on smallest clause)
    if (pending.length > 0) {
      pending.sort((a, b) => a.length - b.length);
      const chosen = pending[0];
      const rest = pending.slice(1);
      for (let idx = 0; idx < chosen.length; idx++) {
        const branchLo = lo.slice();
        const branchHi = hi.slice();
        const branchActive = nextActive.slice();
        // Enforce negation of earlier literals to avoid redundant work (disjoint split)
        for (let prev = 0; prev < idx; prev++) {
          branchActive.push(negateIneq(chosen[prev]));
        }
        branchActive.push(chosen[idx]);
        const sol = search(branchActive, rest, branchLo, branchHi);
        if (sol) return sol;
        if (hitBudget) return null;
      }
      return null;
    }

    // Pure conjunction! Run exact BigInt Simplex feasibility
    simplexCalls++;
    const lp = checkRationalFeasibility(nextActive, lo, hi, deadline);
    if (lp.status === 'INFEASIBLE') return null;
    if (lp.status === 'UNKNOWN') {
      hitBudget = true;
      return null;
    }

    const vals = lp.values!;
    // Check if any variable is fractional; if so, Branch-and-Bound
    let fracIdx = -1;
    for (let i = 0; i < vals.length; i++) {
      if (vals[i].d !== 1n) {
        fracIdx = i;
        break;
      }
    }
    if (fracIdx === -1) {
      // Exact integer solution!
      const intLo = vals.map((r) => r.n);
      return extractModel(intLo);
    }

    const floorVal = floorDiv(vals[fracIdx].n, vals[fracIdx].d);
    const ceilVal = floorVal + 1n;

    // Left branch: x <= floorVal
    if (floorVal >= lo[fracIdx]) {
      const bLo = lo.slice();
      const bHi = hi.slice();
      bHi[fracIdx] = floorVal;
      const sol = search(nextActive, [], bLo, bHi);
      if (sol) return sol;
      if (hitBudget) return null;
    }

    // Right branch: x >= ceilVal
    if (ceilVal <= hi[fracIdx]) {
      const bLo = lo.slice();
      const bHi = hi.slice();
      bLo[fracIdx] = ceilVal;
      const sol = search(nextActive, [], bLo, bHi);
      if (sol) return sol;
    }

    return null;
  }

  const sol = search([], allClauses, ctx.lo.slice(), ctx.hi.slice());
  const durationMs = Math.round((performance.now() - start) * 100) / 100;

  if (sol) {
    return { status: 'SAT', model: sol, durationMs, nodesExplored, simplexCalls };
  }
  if (hitBudget) {
    return {
      status: 'UNKNOWN',
      reason: `Solver search budget exceeded (${timeoutMs}ms / ${maxNodes} nodes). Result is NOT verified.`,
      durationMs,
      nodesExplored,
      simplexCalls,
    };
  }
  return { status: 'UNSAT', durationMs, nodesExplored, simplexCalls };
}

export function encodePolicyToConstraints(policy: CanonicalPolicy): {
  ctx: SmtContext;
  baseFormulas: BoolAtom[];
} {
  const ctx = new SmtContext();
  ctx.loadPolicyVariables(policy);
  const baseFormulas: BoolAtom[] = [];

  for (const a of policy.assumptions) {
    baseFormulas.push(ctx.encodeBool(a.expr));
  }

  const varMap = new Map(policy.variables.map((v) => [v.name, v]));
  for (const r of policy.rules) {
    if (r.condition) {
      const condAtom = ctx.encodeBool(r.condition);
      const thenEq = ctx.encodeAssignment(r.targetVar, r.value);
      baseFormulas.push({ kind: 'or', args: [{ kind: 'not', arg: condAtom }, thenEq] });

      const v = varMap.get(r.targetVar);
      const defaultExpr: Expr =
        r.elseValue ??
        (v?.type === 'Bool'
          ? { kind: 'bool', value: false }
          : v?.type === 'Enum'
            ? { kind: 'enum', value: v.enumValues?.[0] ?? '' }
            : { kind: 'int', value: 0 });
      const elseEq = ctx.encodeAssignment(r.targetVar, defaultExpr);
      baseFormulas.push({ kind: 'or', args: [condAtom, elseEq] });
    } else {
      baseFormulas.push(ctx.encodeAssignment(r.targetVar, r.value));
    }
  }

  for (const st of policy.stateTransitions) {
    baseFormulas.push(ctx.encodeAssignment(st.targetVar, st.expr));
  }

  return { ctx, baseFormulas };
}
