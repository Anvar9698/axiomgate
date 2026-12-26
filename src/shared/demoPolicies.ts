import { AST_VERSION, type CanonicalPolicy } from './ast.ts';

// ============================================================================
// Scenario 1: The Infinite Loyalty Bonus Exploit (E-Commerce Refunds)
// ============================================================================

const SHARED_REFUND_VARIABLES: CanonicalPolicy['variables'] = [
  {
    name: 'original_paid_cents',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 500000,
    unit: 'cents',
    description: 'Total amount originally paid for the order in integer cents.',
  },
  {
    name: 'previous_refunds_cents',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 500000,
    unit: 'cents',
    description: 'Cumulative refunds already issued against this order.',
  },
  {
    name: 'previous_bonus_cents',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 20000,
    unit: 'cents',
    description: 'Cumulative loyalty bonuses previously paid on this order.',
  },
  {
    name: 'bonus_already_issued',
    type: 'Bool',
    role: 'state',
    unit: 'boolean',
    description: 'Whether the one-time VIP loyalty bonus has already been issued.',
  },
  {
    name: 'refund_requested_cents',
    type: 'Int',
    role: 'input',
    min: -50000,
    max: 200000,
    unit: 'cents',
    description: 'Refund amount requested in the current support action.',
  },
  {
    name: 'days_since_purchase',
    type: 'Int',
    role: 'input',
    min: -30,
    max: 120,
    unit: 'days',
    description: 'Elapsed days between purchase date and refund request.',
  },
  {
    name: 'is_vip',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether the customer holds VIP loyalty status.',
  },
  {
    name: 'manager_approved',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether a manager explicitly approved this transaction.',
  },
  {
    name: 'current_refund_cents',
    type: 'Int',
    role: 'output',
    min: -50000,
    max: 500000,
    unit: 'cents',
    description: 'Refund approved by the policy for this transaction.',
  },
  {
    name: 'current_bonus_cents',
    type: 'Int',
    role: 'output',
    min: 0,
    max: 20000,
    unit: 'cents',
    description: 'Loyalty bonus issued by the policy for this transaction.',
  },
  {
    name: 'current_payout_cents',
    type: 'Int',
    role: 'output',
    min: -50000,
    max: 520000,
    unit: 'cents',
    description: 'Combined immediate cash payout (refund + loyalty bonus).',
  },
  {
    name: 'next_cumulative_refunds_cents',
    type: 'Int',
    role: 'derived',
    min: -50000,
    max: 1000000,
    unit: 'cents',
    description: 'Updated cumulative refunded amount after this transaction.',
  },
  {
    name: 'next_cumulative_bonus_cents',
    type: 'Int',
    role: 'derived',
    min: 0,
    max: 40000,
    unit: 'cents',
    description: 'Updated cumulative loyalty bonuses paid after this transaction.',
  },
  {
    name: 'next_bonus_already_issued',
    type: 'Bool',
    role: 'derived',
    unit: 'boolean',
    description: 'Updated bonus-issued flag persisted on the order ledger.',
  },
];

const SHARED_REFUND_ASSUMPTIONS: CanonicalPolicy['assumptions'] = [
  {
    id: 'a_paid_positive',
    description: 'Order was actually paid (> $0.00).',
    expr: {
      kind: 'cmp',
      op: '>',
      left: { kind: 'var', name: 'original_paid_cents' },
      right: { kind: 'int', value: 0 },
    },
  },
  {
    id: 'a_prior_refunds_valid',
    description: 'Prior ledger state has not already exceeded original payment.',
    expr: {
      kind: 'and',
      args: [
        { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'previous_refunds_cents' }, right: { kind: 'int', value: 0 } },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'previous_refunds_cents' }, right: { kind: 'var', name: 'original_paid_cents' } },
      ],
    },
  },
  {
    id: 'a_prior_bonus_consistent',
    description: 'Prior bonus ledger is consistent: if bonus_already_issued is true, prior bonus is 2000 cents; otherwise 0.',
    expr: {
      kind: 'and',
      args: [
        {
          kind: 'or',
          args: [
            { kind: 'not', arg: { kind: 'var', name: 'bonus_already_issued' } },
            { kind: 'cmp', op: '==', left: { kind: 'var', name: 'previous_bonus_cents' }, right: { kind: 'int', value: 2000 } },
          ],
        },
        {
          kind: 'or',
          args: [
            { kind: 'var', name: 'bonus_already_issued' },
            { kind: 'cmp', op: '==', left: { kind: 'var', name: 'previous_bonus_cents' }, right: { kind: 'int', value: 0 } },
          ],
        },
      ],
    },
  },
  {
    id: 'a_request_positive',
    description: 'Requested refund is greater than zero cents (strictly positive request).',
    expr: {
      kind: 'cmp',
      op: '>',
      left: { kind: 'var', name: 'refund_requested_cents' },
      right: { kind: 'int', value: 0 },
    },
  },
];

const SHARED_REFUND_TRANSITIONS: CanonicalPolicy['stateTransitions'] = [
  {
    id: 'st_refunds',
    name: 'Accumulate refunds',
    targetVar: 'next_cumulative_refunds_cents',
    description: 'Add current refund to ledger total.',
    expr: {
      kind: 'add',
      left: { kind: 'var', name: 'previous_refunds_cents' },
      right: { kind: 'var', name: 'current_refund_cents' },
    },
  },
  {
    id: 'st_bonus_total',
    name: 'Accumulate bonuses',
    targetVar: 'next_cumulative_bonus_cents',
    description: 'Add current loyalty bonus to ledger total.',
    expr: {
      kind: 'add',
      left: { kind: 'var', name: 'previous_bonus_cents' },
      right: { kind: 'var', name: 'current_bonus_cents' },
    },
  },
  {
    id: 'st_bonus_flag',
    name: 'Persist bonus flag',
    targetVar: 'next_bonus_already_issued',
    description: 'Mark bonus issued once any positive bonus is paid.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'var', name: 'bonus_already_issued' },
        { kind: 'cmp', op: '>', left: { kind: 'var', name: 'current_bonus_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
  },
];

export const SHARED_REFUND_INVARIANTS: CanonicalPolicy['invariants'] = [
  {
    id: 'inv_refund_integrity',
    name: 'Cumulative Refund Integrity',
    category: 'refund_integrity',
    severity: 'critical',
    enabled: true,
    description: 'Cumulative refunds (previous + current) must never exceed the original amount paid.',
    expr: {
      kind: 'cmp',
      op: '<=',
      left: { kind: 'var', name: 'next_cumulative_refunds_cents' },
      right: { kind: 'var', name: 'original_paid_cents' },
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'var', name: 'next_cumulative_refunds_cents' },
      right: { kind: 'var', name: 'original_paid_cents' },
    },
    financialImpactNote: 'Over-refund leakage above original customer payment.',
  },
  {
    id: 'inv_bonus_uniqueness',
    name: 'Bonus Uniqueness per Order',
    category: 'bonus_uniqueness',
    severity: 'critical',
    enabled: true,
    description: 'If the loyalty bonus was already issued on this order, current_bonus_cents must be 0.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'not', arg: { kind: 'var', name: 'bonus_already_issued' } },
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'current_bonus_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'current_bonus_cents' },
    financialImpactNote: 'Repeated $20 loyalty bonus drained per partial refund request.',
  },
  {
    id: 'inv_bonus_cap',
    name: 'Total Order Bonus Cap ($20)',
    category: 'bonus_cap',
    severity: 'critical',
    enabled: true,
    description: 'Total cumulative loyalty bonus paid on an order must never exceed 2,000 cents ($20.00).',
    expr: {
      kind: 'cmp',
      op: '<=',
      left: { kind: 'var', name: 'next_cumulative_bonus_cents' },
      right: { kind: 'int', value: 2000 },
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'var', name: 'next_cumulative_bonus_cents' },
      right: { kind: 'int', value: 2000 },
    },
    financialImpactNote: 'Excess loyalty bonus paid beyond the $20.00 per-order cap.',
  },
  {
    id: 'inv_auth_limit',
    name: 'Support Agent Payout Cap ($500)',
    category: 'authorization_limit',
    severity: 'high',
    enabled: true,
    description: 'Without manager approval, an individual payout must not exceed 50,000 cents ($500.00).',
    expr: {
      kind: 'or',
      args: [
        { kind: 'var', name: 'manager_approved' },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'current_payout_cents' }, right: { kind: 'int', value: 50000 } },
      ],
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'var', name: 'current_payout_cents' },
      right: { kind: 'int', value: 50000 },
    },
    financialImpactNote: 'Unauthorized payout amount released above the $500 agent limit.',
  },
  {
    id: 'inv_non_negative',
    name: 'Non-Negative Payout',
    category: 'non_negative_payout',
    severity: 'high',
    enabled: true,
    description: 'Current payout and current refund must never be negative.',
    expr: {
      kind: 'and',
      args: [
        { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'current_payout_cents' }, right: { kind: 'int', value: 0 } },
        { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'current_refund_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'int', value: 0 },
      right: { kind: 'var', name: 'current_payout_cents' },
    },
    financialImpactNote: 'Accounting reversal risk caused by negative payout amount.',
  },
  {
    id: 'inv_time_validity',
    name: 'Refund Window Validity (0–30 Days)',
    category: 'refund_time_validity',
    severity: 'high',
    enabled: true,
    description: 'No refund may be issued when days_since_purchase is negative or greater than 30.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'current_refund_cents' }, right: { kind: 'int', value: 0 } },
        {
          kind: 'and',
          args: [
            { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 0 } },
            { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 30 } },
          ],
        },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'current_refund_cents' },
    financialImpactNote: 'Out-of-window refund approved due to missing lower/upper day bound.',
  },
];

export const VULNERABLE_REFUND_POLICY: CanonicalPolicy = {
  id: 'demo-infinite-bonus-vulnerable',
  name: 'The Infinite Loyalty Bonus Exploit (Vulnerable)',
  version: AST_VERSION,
  summary:
    'Initial AI-drafted refund rule that checks days_since_purchase <= 30 without rejecting negative days, forgets cumulative refund checks, ignores bonus_already_issued, and omits the $500 unapproved agent cap.',
  naturalLanguageSpec: `1. Customers may request refunds within 30 days of purchase.
2. VIP customers with an order value above $100 qualify for a $20 loyalty bonus.
3. Partial refunds are allowed.
4. Support agents may approve an individual payout up to $500 without manager approval.
5. The loyalty bonus may be issued only once per order.`,
  domain: 'refunds',
  isDemo: true,
  variables: SHARED_REFUND_VARIABLES,
  assumptions: SHARED_REFUND_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_current_refund',
      name: 'Approve Refund Request',
      description: 'Approves refund_requested_cents whenever days_since_purchase <= 30 and request fits original payment (ignores prior refunds, negative days, and agent limit).',
      targetVar: 'current_refund_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 30 } },
          { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'refund_requested_cents' }, right: { kind: 'var', name: 'original_paid_cents' } },
        ],
      },
      value: { kind: 'var', name: 'refund_requested_cents' },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_bonus',
      name: 'Award VIP Loyalty Bonus',
      description: 'Awards $20 (2,000 cents) whenever a VIP customer with order > $100 receives a refund (missing bonus_already_issued check).',
      targetVar: 'current_bonus_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'is_vip' },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'original_paid_cents' }, right: { kind: 'int', value: 10000 } },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'current_refund_cents' }, right: { kind: 'int', value: 0 } },
        ],
      },
      value: { kind: 'int', value: 2000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_payout',
      name: 'Compute Total Payout',
      description: 'Sums current refund and current loyalty bonus.',
      targetVar: 'current_payout_cents',
      condition: null,
      value: {
        kind: 'add',
        left: { kind: 'var', name: 'current_refund_cents' },
        right: { kind: 'var', name: 'current_bonus_cents' },
      },
      elseValue: null,
    },
  ],
  stateTransitions: SHARED_REFUND_TRANSITIONS,
  invariants: SHARED_REFUND_INVARIANTS,
  createdAt: '2026-12-25T20:00:00.000Z',
  updatedAt: '2026-12-25T20:00:00.000Z',
};

export const REPAIRED_REFUND_POLICY: CanonicalPolicy = {
  id: 'demo-infinite-bonus-repaired',
  name: 'The Infinite Loyalty Bonus Exploit (Repaired)',
  version: AST_VERSION,
  summary:
    'Hardened AST policy enforcing 0 <= days_since_purchase <= 30, cumulative refund headroom, bonus_already_issued == false before issuing $20, and the $500 unapproved agent cap including bonus.',
  naturalLanguageSpec: VULNERABLE_REFUND_POLICY.naturalLanguageSpec,
  domain: 'refunds',
  isDemo: true,
  parentPolicyId: 'demo-infinite-bonus-vulnerable',
  variables: SHARED_REFUND_VARIABLES,
  assumptions: SHARED_REFUND_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_current_refund',
      name: 'Approve Refund Request',
      description:
        'Enforces non-negative window [0, 30], cumulative refund cap, and $500 unapproved agent payout limit (reserving $20 headroom when VIP bonus applies).',
      targetVar: 'current_refund_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 0 } },
          { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'days_since_purchase' }, right: { kind: 'int', value: 30 } },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'refund_requested_cents' }, right: { kind: 'int', value: 0 } },
          {
            kind: 'cmp',
            op: '<=',
            left: {
              kind: 'add',
              left: { kind: 'var', name: 'previous_refunds_cents' },
              right: { kind: 'var', name: 'refund_requested_cents' },
            },
            right: { kind: 'var', name: 'original_paid_cents' },
          },
          {
            kind: 'or',
            args: [
              { kind: 'var', name: 'manager_approved' },
              {
                kind: 'cmp',
                op: '<=',
                left: {
                  kind: 'add',
                  left: { kind: 'var', name: 'refund_requested_cents' },
                  right: {
                    kind: 'ite',
                    cond: {
                      kind: 'and',
                      args: [
                        { kind: 'var', name: 'is_vip' },
                        { kind: 'cmp', op: '>', left: { kind: 'var', name: 'original_paid_cents' }, right: { kind: 'int', value: 10000 } },
                        { kind: 'not', arg: { kind: 'var', name: 'bonus_already_issued' } },
                      ],
                    },
                    thenExpr: { kind: 'int', value: 2000 },
                    elseExpr: { kind: 'int', value: 0 },
                  },
                },
                right: { kind: 'int', value: 50000 },
              },
            ],
          },
        ],
      },
      value: { kind: 'var', name: 'refund_requested_cents' },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_bonus',
      name: 'Award VIP Loyalty Bonus',
      description: 'Awards $20 (2,000 cents) at most once per order when bonus_already_issued is false.',
      targetVar: 'current_bonus_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'is_vip' },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'original_paid_cents' }, right: { kind: 'int', value: 10000 } },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'current_refund_cents' }, right: { kind: 'int', value: 0 } },
          { kind: 'not', arg: { kind: 'var', name: 'bonus_already_issued' } },
        ],
      },
      value: { kind: 'int', value: 2000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_payout',
      name: 'Compute Total Payout',
      description: 'Sums current refund and current loyalty bonus.',
      targetVar: 'current_payout_cents',
      condition: null,
      value: {
        kind: 'add',
        left: { kind: 'var', name: 'current_refund_cents' },
        right: { kind: 'var', name: 'current_bonus_cents' },
      },
      elseValue: null,
    },
  ],
  stateTransitions: SHARED_REFUND_TRANSITIONS,
  invariants: SHARED_REFUND_INVARIANTS,
  createdAt: '2026-12-25T20:05:00.000Z',
  updatedAt: '2026-12-25T20:05:00.000Z',
};

// ============================================================================
// Scenario 2: Promo Coupon Stacking Exploit (Discounts & Checkout Pricing)
// ============================================================================

const SHARED_PROMO_VARIABLES: CanonicalPolicy['variables'] = [
  {
    name: 'cart_total_cents',
    type: 'Int',
    role: 'input',
    min: 0,
    max: 500000,
    unit: 'cents',
    description: 'Subtotal of items in the customer shopping cart.',
  },
  {
    name: 'previous_discount_cents',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 20000,
    unit: 'cents',
    description: 'Discount already applied on this order from prior checkout steps.',
  },
  {
    name: 'promo_welcome_applied',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether the $30 WELCOME30 promo code is submitted.',
  },
  {
    name: 'promo_vip_applied',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether the $30 VIP30 promo code is submitted.',
  },
  {
    name: 'is_first_order',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether this is the customer account first order.',
  },
  {
    name: 'is_vip',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether the customer has VIP tier status.',
  },
  {
    name: 'welcome_discount_cents',
    type: 'Int',
    role: 'output',
    min: 0,
    max: 5000,
    unit: 'cents',
    description: 'Discount granted by WELCOME30 coupon.',
  },
  {
    name: 'vip_discount_cents',
    type: 'Int',
    role: 'output',
    min: 0,
    max: 5000,
    unit: 'cents',
    description: 'Discount granted by VIP30 coupon.',
  },
  {
    name: 'current_discount_cents',
    type: 'Int',
    role: 'output',
    min: 0,
    max: 10000,
    unit: 'cents',
    description: 'Combined discount applied in this checkout evaluation.',
  },
  {
    name: 'net_payable_cents',
    type: 'Int',
    role: 'derived',
    min: -20000,
    max: 500000,
    unit: 'cents',
    description: 'Final amount charged to the customer after all discounts.',
  },
  {
    name: 'next_total_discount_cents',
    type: 'Int',
    role: 'derived',
    min: 0,
    max: 30000,
    unit: 'cents',
    description: 'Cumulative discount applied across the order.',
  },
];

const SHARED_PROMO_ASSUMPTIONS: CanonicalPolicy['assumptions'] = [
  {
    id: 'p_cart_positive',
    description: 'Customer cart must contain at least $1.00 of goods.',
    expr: {
      kind: 'cmp',
      op: '>=',
      left: { kind: 'var', name: 'cart_total_cents' },
      right: { kind: 'int', value: 100 },
    },
  },
  {
    id: 'p_prior_discount_ok',
    description: 'Prior applied discount is within the $50 cap and did not already exceed the cart subtotal.',
    expr: {
      kind: 'and',
      args: [
        {
          kind: 'cmp',
          op: '<=',
          left: { kind: 'var', name: 'previous_discount_cents' },
          right: { kind: 'int', value: 5000 },
        },
        {
          kind: 'cmp',
          op: '<=',
          left: { kind: 'var', name: 'previous_discount_cents' },
          right: { kind: 'var', name: 'cart_total_cents' },
        },
      ],
    },
  },
];

const SHARED_PROMO_TRANSITIONS: CanonicalPolicy['stateTransitions'] = [
  {
    id: 'st_promo_total',
    name: 'Total discount applied',
    targetVar: 'next_total_discount_cents',
    description: 'Accumulate prior and current checkout discounts.',
    expr: {
      kind: 'add',
      left: { kind: 'var', name: 'previous_discount_cents' },
      right: { kind: 'var', name: 'current_discount_cents' },
    },
  },
  {
    id: 'st_net_payable',
    name: 'Compute net payable total',
    targetVar: 'net_payable_cents',
    description: 'Subtract total discount from cart subtotal.',
    expr: {
      kind: 'sub',
      left: { kind: 'var', name: 'cart_total_cents' },
      right: { kind: 'var', name: 'next_total_discount_cents' },
    },
  },
];

const SHARED_PROMO_INVARIANTS: CanonicalPolicy['invariants'] = [
  {
    id: 'inv_promo_no_negative_total',
    name: 'Non-Negative Checkout Total',
    category: 'non_negative_payout',
    severity: 'critical',
    enabled: true,
    description: 'Net payable amount after discounts must never fall below $0.00.',
    expr: {
      kind: 'cmp',
      op: '>=',
      left: { kind: 'var', name: 'net_payable_cents' },
      right: { kind: 'int', value: 0 },
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'int', value: 0 },
      right: { kind: 'var', name: 'net_payable_cents' },
    },
    financialImpactNote: 'Store owes cash back to buyer due to negative checkout total.',
  },
  {
    id: 'inv_promo_cap',
    name: 'Maximum Order Discount Cap ($50)',
    category: 'bonus_cap',
    severity: 'critical',
    enabled: true,
    description: 'Cumulative discounts on an order must never exceed 5,000 cents ($50.00).',
    expr: {
      kind: 'cmp',
      op: '<=',
      left: { kind: 'var', name: 'next_total_discount_cents' },
      right: { kind: 'int', value: 5000 },
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'var', name: 'next_total_discount_cents' },
      right: { kind: 'int', value: 5000 },
    },
    financialImpactNote: 'Excess discount margin lost above the $50.00 cap.',
  },
  {
    id: 'inv_promo_no_stacking',
    name: 'Exclusive Promo Codes (No Stacking)',
    category: 'bonus_uniqueness',
    severity: 'high',
    enabled: true,
    description: 'WELCOME30 and VIP30 cannot both grant a positive discount on the same checkout.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'welcome_discount_cents' }, right: { kind: 'int', value: 0 } },
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'vip_discount_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'vip_discount_cents' },
    financialImpactNote: 'Duplicate stacked promo granted on a single order.',
  },
];

export const VULNERABLE_PROMO_POLICY: CanonicalPolicy = {
  id: 'demo-promo-stacking-vulnerable',
  name: 'Promo Coupon Stacking Exploit (Vulnerable)',
  version: AST_VERSION,
  summary:
    'Checkout discount rule that evaluates WELCOME30 ($30) and VIP30 ($30) independently without checking mutual exclusivity, prior discounts, or the cart subtotal floor.',
  naturalLanguageSpec: `1. First-time customers with code WELCOME30 receive $30 off.
2. VIP customers with code VIP30 receive $30 off.
3. Promo codes may not be stacked on the same order.
4. Total discounts per order may never exceed $50.
5. Checkout total must never be negative.`,
  domain: 'discounts',
  isDemo: true,
  variables: SHARED_PROMO_VARIABLES,
  assumptions: SHARED_PROMO_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_welcome_discount',
      name: 'Apply WELCOME30 Discount',
      description: 'Grants $30 off whenever WELCOME30 is submitted by a first-time buyer.',
      targetVar: 'welcome_discount_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'promo_welcome_applied' },
          { kind: 'var', name: 'is_first_order' },
        ],
      },
      value: { kind: 'int', value: 3000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_vip_discount',
      name: 'Apply VIP30 Discount',
      description: 'Grants $30 off independently when VIP30 is submitted by a VIP customer (allows stacking).',
      targetVar: 'vip_discount_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'promo_vip_applied' },
          { kind: 'var', name: 'is_vip' },
        ],
      },
      value: { kind: 'int', value: 3000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_discount',
      name: 'Sum Checkout Discounts',
      description: 'Adds both promo discounts without clamping to cart subtotal or $50 cap.',
      targetVar: 'current_discount_cents',
      condition: null,
      value: {
        kind: 'add',
        left: { kind: 'var', name: 'welcome_discount_cents' },
        right: { kind: 'var', name: 'vip_discount_cents' },
      },
      elseValue: null,
    },
  ],
  stateTransitions: SHARED_PROMO_TRANSITIONS,
  invariants: SHARED_PROMO_INVARIANTS,
  createdAt: '2026-12-25T20:10:00.000Z',
  updatedAt: '2026-12-25T20:10:00.000Z',
};

export const REPAIRED_PROMO_POLICY: CanonicalPolicy = {
  id: 'demo-promo-stacking-repaired',
  name: 'Promo Coupon Stacking Exploit (Repaired)',
  version: AST_VERSION,
  summary:
    'Hardened checkout discount AST preventing promo stacking, checking prior discount headroom under the $50 cap, and requiring cart subtotal >= total discount.',
  naturalLanguageSpec: VULNERABLE_PROMO_POLICY.naturalLanguageSpec,
  domain: 'discounts',
  isDemo: true,
  parentPolicyId: 'demo-promo-stacking-vulnerable',
  variables: SHARED_PROMO_VARIABLES,
  assumptions: SHARED_PROMO_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_welcome_discount',
      name: 'Apply WELCOME30 Discount',
      description: 'Grants $30 only if $50 cap headroom and cart subtotal can absorb it.',
      targetVar: 'welcome_discount_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'promo_welcome_applied' },
          { kind: 'var', name: 'is_first_order' },
          {
            kind: 'cmp',
            op: '<=',
            left: {
              kind: 'add',
              left: { kind: 'var', name: 'previous_discount_cents' },
              right: { kind: 'int', value: 3000 },
            },
            right: { kind: 'int', value: 5000 },
          },
          {
            kind: 'cmp',
            op: '<=',
            left: {
              kind: 'add',
              left: { kind: 'var', name: 'previous_discount_cents' },
              right: { kind: 'int', value: 3000 },
            },
            right: { kind: 'var', name: 'cart_total_cents' },
          },
        ],
      },
      value: { kind: 'int', value: 3000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_vip_discount',
      name: 'Apply VIP30 Discount',
      description: 'Blocks VIP30 when WELCOME30 already applied, and enforces $50 cap and subtotal floor.',
      targetVar: 'vip_discount_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'var', name: 'promo_vip_applied' },
          { kind: 'var', name: 'is_vip' },
          { kind: 'cmp', op: '==', left: { kind: 'var', name: 'welcome_discount_cents' }, right: { kind: 'int', value: 0 } },
          {
            kind: 'cmp',
            op: '<=',
            left: {
              kind: 'add',
              left: { kind: 'var', name: 'previous_discount_cents' },
              right: { kind: 'int', value: 3000 },
            },
            right: { kind: 'int', value: 5000 },
          },
          {
            kind: 'cmp',
            op: '<=',
            left: {
              kind: 'add',
              left: { kind: 'var', name: 'previous_discount_cents' },
              right: { kind: 'int', value: 3000 },
            },
            right: { kind: 'var', name: 'cart_total_cents' },
          },
        ],
      },
      value: { kind: 'int', value: 3000 },
      elseValue: { kind: 'int', value: 0 },
    },
    {
      id: 'rule_current_discount',
      name: 'Sum Checkout Discounts',
      description: 'Adds mutually exclusive promo discount.',
      targetVar: 'current_discount_cents',
      condition: null,
      value: {
        kind: 'add',
        left: { kind: 'var', name: 'welcome_discount_cents' },
        right: { kind: 'var', name: 'vip_discount_cents' },
      },
      elseValue: null,
    },
  ],
  stateTransitions: SHARED_PROMO_TRANSITIONS,
  invariants: SHARED_PROMO_INVARIANTS,
  createdAt: '2026-12-25T20:11:00.000Z',
  updatedAt: '2026-12-25T20:11:00.000Z',
};

// ============================================================================
// Scenario 3: Split-Payout Approval Cap Bypass (Treasury & Disbursements)
// ============================================================================

const SHARED_SPLIT_VARIABLES: CanonicalPolicy['variables'] = [
  {
    name: 'daily_agent_payouts_cents',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 500000,
    unit: 'cents',
    description: 'Cumulative payouts already disbursed to this account today.',
  },
  {
    name: 'split_count_today',
    type: 'Int',
    role: 'state',
    min: 0,
    max: 20,
    unit: 'count',
    description: 'Number of payout transactions already approved today.',
  },
  {
    name: 'payout_requested_cents',
    type: 'Int',
    role: 'input',
    min: -50000,
    max: 250000,
    unit: 'cents',
    description: 'Amount requested in this single disbursement call.',
  },
  {
    name: 'kyc_verified',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether recipient identity verification is complete.',
  },
  {
    name: 'account_frozen',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether a fraud hold is active on the recipient account.',
  },
  {
    name: 'manager_approved',
    type: 'Bool',
    role: 'input',
    unit: 'boolean',
    description: 'Whether a manager signed off on this payout.',
  },
  {
    name: 'current_payout_cents',
    type: 'Int',
    role: 'output',
    min: -50000,
    max: 250000,
    unit: 'cents',
    description: 'Disbursement released in this transaction.',
  },
  {
    name: 'next_daily_payouts_cents',
    type: 'Int',
    role: 'derived',
    min: -50000,
    max: 750000,
    unit: 'cents',
    description: 'Updated daily cumulative payout total.',
  },
  {
    name: 'next_split_count_today',
    type: 'Int',
    role: 'derived',
    min: 0,
    max: 21,
    unit: 'count',
    description: 'Updated count of payouts issued today.',
  },
];

const SHARED_SPLIT_ASSUMPTIONS: CanonicalPolicy['assumptions'] = [
  {
    id: 'sp_prior_ok',
    description: 'Prior daily payout ledger is within the $1,000 unapproved daily limit and 3-payout count.',
    expr: {
      kind: 'and',
      args: [
        { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'daily_agent_payouts_cents' }, right: { kind: 'int', value: 0 } },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'daily_agent_payouts_cents' }, right: { kind: 'int', value: 100000 } },
        { kind: 'cmp', op: '>=', left: { kind: 'var', name: 'split_count_today' }, right: { kind: 'int', value: 0 } },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'split_count_today' }, right: { kind: 'int', value: 3 } },
      ],
    },
  },
  {
    id: 'sp_req_pos',
    description: 'Payout request amount is strictly positive.',
    expr: {
      kind: 'cmp',
      op: '>',
      left: { kind: 'var', name: 'payout_requested_cents' },
      right: { kind: 'int', value: 0 },
    },
  },
];

const SHARED_SPLIT_TRANSITIONS: CanonicalPolicy['stateTransitions'] = [
  {
    id: 'st_split_total',
    name: 'Accumulate daily payouts',
    targetVar: 'next_daily_payouts_cents',
    description: 'Add current payout to daily cumulative total.',
    expr: {
      kind: 'add',
      left: { kind: 'var', name: 'daily_agent_payouts_cents' },
      right: { kind: 'var', name: 'current_payout_cents' },
    },
  },
  {
    id: 'st_split_count',
    name: 'Increment daily payout count',
    targetVar: 'next_split_count_today',
    description: 'Increment counter when a positive disbursement occurs.',
    expr: {
      kind: 'ite',
      cond: { kind: 'cmp', op: '>', left: { kind: 'var', name: 'current_payout_cents' }, right: { kind: 'int', value: 0 } },
      thenExpr: { kind: 'add', left: { kind: 'var', name: 'split_count_today' }, right: { kind: 'int', value: 1 } },
      elseExpr: { kind: 'var', name: 'split_count_today' },
    },
  },
];

const SHARED_SPLIT_INVARIANTS: CanonicalPolicy['invariants'] = [
  {
    id: 'inv_split_daily_cap',
    name: 'Daily Unapproved Payout Cap ($1,000)',
    category: 'authorization_limit',
    severity: 'critical',
    enabled: true,
    description: 'Without manager approval, cumulative daily payouts cannot exceed 100,000 cents ($1,000.00).',
    expr: {
      kind: 'or',
      args: [
        { kind: 'var', name: 'manager_approved' },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'next_daily_payouts_cents' }, right: { kind: 'int', value: 100000 } },
      ],
    },
    financialImpactExpr: {
      kind: 'sub',
      left: { kind: 'var', name: 'next_daily_payouts_cents' },
      right: { kind: 'int', value: 100000 },
    },
    financialImpactNote: 'Daily structuring bypass above the $1,000 unapproved ceiling.',
  },
  {
    id: 'inv_split_frozen_block',
    name: 'Zero Payouts to Frozen Accounts',
    category: 'custom',
    severity: 'critical',
    enabled: true,
    description: 'No payout may be disbursed when account_frozen is true.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'not', arg: { kind: 'var', name: 'account_frozen' } },
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'current_payout_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'current_payout_cents' },
    financialImpactNote: 'Funds released to an account under an active fraud hold.',
  },
  {
    id: 'inv_split_kyc_required',
    name: 'KYC Required for Disbursement',
    category: 'custom',
    severity: 'high',
    enabled: true,
    description: 'No payout may be issued to an account without completed KYC verification.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'var', name: 'kyc_verified' },
        { kind: 'cmp', op: '==', left: { kind: 'var', name: 'current_payout_cents' }, right: { kind: 'int', value: 0 } },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'current_payout_cents' },
    financialImpactNote: 'Unverified payout released without KYC clearance.',
  },
  {
    id: 'inv_split_max_count',
    name: 'Daily Split Velocity Cap (3/day)',
    category: 'authorization_limit',
    severity: 'high',
    enabled: true,
    description: 'Without manager approval, no more than 3 payouts may be sent to an account per day.',
    expr: {
      kind: 'or',
      args: [
        { kind: 'var', name: 'manager_approved' },
        { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'next_split_count_today' }, right: { kind: 'int', value: 3 } },
      ],
    },
    financialImpactExpr: { kind: 'var', name: 'current_payout_cents' },
    financialImpactNote: 'Excess rapid-fire payout bypassing split velocity control.',
  },
];

export const VULNERABLE_SPLIT_POLICY: CanonicalPolicy = {
  id: 'demo-split-payout-vulnerable',
  name: 'Split-Payout Approval Cap Bypass (Vulnerable)',
  version: AST_VERSION,
  summary:
    'Payout policy checking only the individual request (<= $500) while ignoring cumulative daily payouts, daily split velocity, KYC status, and account freeze flags.',
  naturalLanguageSpec: `1. Agents may approve individual payouts up to $500 without manager sign-off.
2. Total daily payouts without manager approval must stay within $1,000 and 3 transactions.
3. Frozen or non-KYC-verified accounts must never receive payouts.`,
  domain: 'payouts',
  isDemo: true,
  variables: SHARED_SPLIT_VARIABLES,
  assumptions: SHARED_SPLIT_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_current_payout',
      name: 'Approve Disbursement',
      description: 'Approves any single payout <= $500 (or manager approved) without checking daily total, split count, KYC, or freeze status.',
      targetVar: 'current_payout_cents',
      condition: {
        kind: 'or',
        args: [
          { kind: 'var', name: 'manager_approved' },
          { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'payout_requested_cents' }, right: { kind: 'int', value: 50000 } },
        ],
      },
      value: { kind: 'var', name: 'payout_requested_cents' },
      elseValue: { kind: 'int', value: 0 },
    },
  ],
  stateTransitions: SHARED_SPLIT_TRANSITIONS,
  invariants: SHARED_SPLIT_INVARIANTS,
  createdAt: '2026-12-25T20:12:00.000Z',
  updatedAt: '2026-12-25T20:12:00.000Z',
};

export const REPAIRED_SPLIT_POLICY: CanonicalPolicy = {
  id: 'demo-split-payout-repaired',
  name: 'Split-Payout Approval Cap Bypass (Repaired)',
  version: AST_VERSION,
  summary:
    'Hardened payout policy blocking frozen/unverified accounts and enforcing both the $1,000 daily cap and 3-payout velocity ceiling unless manager_approved is true.',
  naturalLanguageSpec: VULNERABLE_SPLIT_POLICY.naturalLanguageSpec,
  domain: 'payouts',
  isDemo: true,
  parentPolicyId: 'demo-split-payout-vulnerable',
  variables: SHARED_SPLIT_VARIABLES,
  assumptions: SHARED_SPLIT_ASSUMPTIONS,
  rules: [
    {
      id: 'rule_current_payout',
      name: 'Approve Disbursement',
      description: 'Requires KYC, non-frozen account, and enforces individual ($500), cumulative daily ($1,000), and velocity (3/day) limits.',
      targetVar: 'current_payout_cents',
      condition: {
        kind: 'and',
        args: [
          { kind: 'not', arg: { kind: 'var', name: 'account_frozen' } },
          { kind: 'var', name: 'kyc_verified' },
          { kind: 'cmp', op: '>', left: { kind: 'var', name: 'payout_requested_cents' }, right: { kind: 'int', value: 0 } },
          {
            kind: 'or',
            args: [
              { kind: 'var', name: 'manager_approved' },
              {
                kind: 'and',
                args: [
                  { kind: 'cmp', op: '<=', left: { kind: 'var', name: 'payout_requested_cents' }, right: { kind: 'int', value: 50000 } },
                  {
                    kind: 'cmp',
                    op: '<=',
                    left: {
                      kind: 'add',
                      left: { kind: 'var', name: 'daily_agent_payouts_cents' },
                      right: { kind: 'var', name: 'payout_requested_cents' },
                    },
                    right: { kind: 'int', value: 100000 },
                  },
                  { kind: 'cmp', op: '<', left: { kind: 'var', name: 'split_count_today' }, right: { kind: 'int', value: 3 } },
                ],
              },
            ],
          },
        ],
      },
      value: { kind: 'var', name: 'payout_requested_cents' },
      elseValue: { kind: 'int', value: 0 },
    },
  ],
  stateTransitions: SHARED_SPLIT_TRANSITIONS,
  invariants: SHARED_SPLIT_INVARIANTS,
  createdAt: '2026-12-25T20:13:00.000Z',
  updatedAt: '2026-12-25T20:13:00.000Z',
};

export const DEMO_AMBIGUITY_PROMPT = `VIP customers receive a $20 bonus when they request a refund on orders above $100. Refunds are allowed within 30 days. Partial refunds are supported. Agents can approve payouts up to $500.`;

export interface DemoScenarioMeta {
  key: 'refunds' | 'promo' | 'split';
  title: string;
  shortTitle: string;
  category: string;
  summary: string;
  vulnerable: CanonicalPolicy;
  repaired: CanonicalPolicy;
  sandboxDefaultInputs: Record<string, number | boolean>;
  stepActionLabel: string;
  primaryMetricKey: string;
  primaryMetricLabel: string;
}

export const DEMO_SCENARIOS: DemoScenarioMeta[] = [
  {
    key: 'refunds',
    title: 'The Infinite Loyalty Bonus Exploit',
    shortTitle: 'Infinite Bonus',
    category: 'E-Commerce Refunds',
    summary: 'Repeated $1 partial refunds drain $20 loyalty bonuses on every request, plus negative days and an unguarded $500 payout cap.',
    vulnerable: VULNERABLE_REFUND_POLICY,
    repaired: REPAIRED_REFUND_POLICY,
    sandboxDefaultInputs: {
      original_paid_cents: 15000,
      previous_refunds_cents: 0,
      previous_bonus_cents: 0,
      bonus_already_issued: false,
      refund_requested_cents: 2500,
      days_since_purchase: 5,
      is_vip: true,
      manager_approved: false,
    },
    stepActionLabel: 'Repeat $1.00 Partial Refund',
    primaryMetricKey: 'next_cumulative_bonus_cents',
    primaryMetricLabel: 'Cumulative Bonus Paid',
  },
  {
    key: 'promo',
    title: 'Promo Coupon Stacking Exploit',
    shortTitle: 'Promo Stacking',
    category: 'Checkout Discounts',
    summary: 'WELCOME30 and VIP30 stack independently on a $40 cart, driving checkout total negative and exceeding the $50 max discount cap.',
    vulnerable: VULNERABLE_PROMO_POLICY,
    repaired: REPAIRED_PROMO_POLICY,
    sandboxDefaultInputs: {
      cart_total_cents: 4500,
      previous_discount_cents: 0,
      promo_welcome_applied: true,
      promo_vip_applied: true,
      is_first_order: true,
      is_vip: true,
    },
    stepActionLabel: 'Re-apply Checkout Discount',
    primaryMetricKey: 'next_total_discount_cents',
    primaryMetricLabel: 'Cumulative Discount Applied',
  },
  {
    key: 'split',
    title: 'Split-Payout Approval Cap Bypass',
    shortTitle: 'Split Payout',
    category: 'Treasury & Disbursements',
    summary: 'Multiple $499 requests bypass the $500 per-tx cap to drain past $1,000/day, ignoring KYC and account freeze flags.',
    vulnerable: VULNERABLE_SPLIT_POLICY,
    repaired: REPAIRED_SPLIT_POLICY,
    sandboxDefaultInputs: {
      daily_agent_payouts_cents: 60000,
      split_count_today: 2,
      payout_requested_cents: 49900,
      kyc_verified: true,
      account_frozen: false,
      manager_approved: false,
    },
    stepActionLabel: 'Submit Another $499.00 Split',
    primaryMetricKey: 'next_daily_payouts_cents',
    primaryMetricLabel: 'Cumulative Daily Payout',
  },
];

export const DEMO_POLICIES: CanonicalPolicy[] = [
  VULNERABLE_REFUND_POLICY,
  REPAIRED_REFUND_POLICY,
  VULNERABLE_PROMO_POLICY,
  REPAIRED_PROMO_POLICY,
  VULNERABLE_SPLIT_POLICY,
  REPAIRED_SPLIT_POLICY,
];
