import assert from 'node:assert/strict';
import { validateCanonicalPolicy, type CanonicalPolicy } from '../src/shared/ast.ts';
import {
  DEMO_SCENARIOS,
  REPAIRED_REFUND_POLICY,
  VULNERABLE_REFUND_POLICY,
} from '../src/shared/demoPolicies.ts';
import { evaluatePolicy } from '../src/shared/evaluator.ts';
import { compileToPython, compileToSmtLib2, compileToZ3Python } from '../server/solver/compilers.ts';
import { verifyPolicy } from '../server/solver/verifier.ts';

function runTests() {
  console.log('1. Validating all 3 demo exploit scenario pairs (6 ASTs)...');
  for (const s of DEMO_SCENARIOS) {
    const vCheck = validateCanonicalPolicy(s.vulnerable);
    assert.equal(vCheck.valid, true, `${s.title} vulnerable invalid: ${JSON.stringify(vCheck.issues)}`);
    const rCheck = validateCanonicalPolicy(s.repaired);
    assert.equal(rCheck.valid, true, `${s.title} repaired invalid: ${JSON.stringify(rCheck.issues)}`);
  }

  console.log('2. Rejecting unsupported AST operations (floats, div)...');
  const badFloat = structuredClone(REPAIRED_REFUND_POLICY) as unknown as {
    rules: Array<{ value: unknown }>;
  };
  badFloat.rules[1].value = { kind: 'int', value: 19.99 };
  assert.equal(validateCanonicalPolicy(badFloat).valid, false);

  const badDiv = structuredClone(REPAIRED_REFUND_POLICY) as unknown as {
    rules: Array<{ value: unknown }>;
  };
  badDiv.rules[2].value = { kind: 'div', left: { kind: 'int', value: 10 }, right: { kind: 'int', value: 2 } };
  assert.equal(validateCanonicalPolicy(badDiv).valid, false);

  console.log('3. Verifying all 3 vulnerable/repaired pairs with minimal + realistic counterexamples...');
  for (const s of DEMO_SCENARIOS) {
    const vRes = verifyPolicy(s.vulnerable);
    console.log(`   [${s.shortTitle}] Vulnerable => ${vRes.overallStatus} (${vRes.violationsCount} violations, ${vRes.totalDurationMs}ms)`);
    assert.equal(vRes.overallStatus, 'VULNERABLE', `${s.title} vulnerable must be VULNERABLE`);
    assert.ok(vRes.violationsCount >= 3, `${s.title} expected >= 3 violations`);
    let foundRealistic = 0;
    for (const inv of vRes.invariantResults) {
      if (inv.verdict === 'VIOLATED') {
        assert.equal(inv.counterexample?.concreteConfirmed, true);
        if (inv.realisticCounterexample) {
          assert.equal(inv.realisticCounterexample.concreteConfirmed, true);
          foundRealistic++;
        }
      }
    }
    assert.ok(foundRealistic >= 2, `${s.title} expected realistic counterexamples, got ${foundRealistic}`);
    console.log(`     -> Realistic SMT counterexamples confirmed: ${foundRealistic}`);

    const rRes = verifyPolicy(s.repaired);
    console.log(`   [${s.shortTitle}] Repaired   => ${rRes.overallStatus} (${rRes.violationsCount} violations, ${rRes.totalDurationMs}ms)`);
    assert.equal(rRes.overallStatus, 'VERIFIED', `${s.title} repaired must be VERIFIED`);
    assert.equal(rRes.violationsCount, 0);
  }

  console.log('4. Testing vacuity, unreachable branches, and timeout -> UNKNOWN...');
  const vacuousPolicy: CanonicalPolicy = structuredClone(REPAIRED_REFUND_POLICY);
  vacuousPolicy.id = 'test-vacuous';
  vacuousPolicy.assumptions.push({
    id: 'a_contradiction',
    description: 'Impossible condition',
    expr: {
      kind: 'and',
      args: [
        { kind: 'cmp', op: '>', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 100 } },
        { kind: 'cmp', op: '<', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 10 } },
      ],
    },
  });
  assert.equal(verifyPolicy(vacuousPolicy).overallStatus, 'VACUOUS');

  const unreachPolicy: CanonicalPolicy = structuredClone(REPAIRED_REFUND_POLICY);
  unreachPolicy.id = 'test-unreachable';
  unreachPolicy.assumptions.push({
    id: 'a_never_vip',
    description: 'No VIP customers',
    expr: { kind: 'not', arg: { kind: 'var', name: 'is_vip' } },
  });
  const unreachRes = verifyPolicy(unreachPolicy);
  assert.equal(unreachRes.reachability.find((b) => b.ruleId === 'rule_current_bonus')?.thenReachable, 'UNSAT');

  assert.equal(verifyPolicy(REPAIRED_REFUND_POLICY, { timeoutMs: 0 }).overallStatus, 'NOT_VERIFIED');

  console.log('5. Testing deterministic compilers & $490 VIP edge case...');
  assert.ok(compileToSmtLib2(REPAIRED_REFUND_POLICY, 'inv_bonus_uniqueness').includes('(set-logic QF_LIA)'));
  assert.ok(compileToPython(REPAIRED_REFUND_POLICY).includes('bonus_already_issued'));
  assert.ok(compileToZ3Python(REPAIRED_REFUND_POLICY).includes('import z3'));

  const edgeOut = evaluatePolicy(REPAIRED_REFUND_POLICY, {
    original_paid_cents: 60000,
    previous_refunds_cents: 0,
    previous_bonus_cents: 0,
    bonus_already_issued: false,
    refund_requested_cents: 49000,
    days_since_purchase: 5,
    is_vip: true,
    manager_approved: false,
  });
  assert.equal(edgeOut.current_refund_cents, 0);
  assert.equal(edgeOut.current_payout_cents, 0);
  assert.ok(VULNERABLE_REFUND_POLICY.id.length > 0);

  console.log('\nALL SCENARIO & DUAL-COUNTEREXAMPLE TESTS PASSED!');
}

runTests();
