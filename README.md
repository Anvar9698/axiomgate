# AxiomGate

**Neuro-Symbolic Formal Guardrail Compiler for High-Stakes Business Logic.**

AxiomGate helps engineering teams catch financial logic exploits in AI-generated or manually written pricing, refund, loyalty, and authorization rules before they reach production.

---

## The Problem

LLM-generated financial business rules often look clean, read naturally, and pass happy-path unit tests—yet fail silently under adversarial edge cases:

- **Omitted lower bounds**: Checking `days_since_purchase <= 30` allows `days_since_purchase = -5` to pass as eligible.
- **Stateless checks on stateful ledgers**: Evaluating each partial refund independently allows a one-time `$20` VIP loyalty bonus to be drained repeatedly across `$1` partial refunds.
- **Cross-rule interactions**: Checking `refund_requested <= $500` ignores a `$20` bonus that pushes the actual cash payout to `$520` without manager approval.
- **Split-payout & stacking bypasses**: Per-request caps ignore cumulative daily totals, transaction velocity, KYC status, or mutually exclusive promo codes.

AxiomGate prevents those silent failures by pairing AI requirement extraction with exact formal verification and concrete counterexamples.

---

## How It Works

```text
Natural-Language Business Requirements
                │
                ▼
┌──────────────────────────────────────────┐
│   Dual-Pass Requirement Interpretation   │
│   • Pass 1: Extract Canonical Typed AST  │
│   • Pass 2: Requirement Ambiguity Check  │
└──────────────────┬───────────────────────┘
                   ▼
     Human Confirmation Gate (No silent guesses)
                   │
                   ▼
┌──────────────────────────────────────────┐
│        Canonical Typed AST (Zod)         │
│  Int (cents), Bool, Enum, +, -,          │
│  mul_const, comparisons, AND/OR/NOT, ITE │
│  Rejects floats, div/mod, & non-linear * │
└─────┬────────────────┬────────────────┬──┘
      │                │                │
      ▼                ▼                ▼
Exact BigInt      Executable       Z3 Python &
QF_LIA SMT        Python Code      SMT-LIB2
DPLL(Simplex)     Export           Export
      │
      ▼
Dual Counterexamples (Minimal Boundary + Realistic Scenario)
Both independently re-evaluated on the canonical AST
      │
      ▼
CEGIS-Style AST Repair Loop (max 3 attempts)
Proposes AST-only patches → validates schema → re-verifies
      │
      ▼
Verification Report + SHA-256 Spec Integrity Digest
```

1. **Dual-Pass Ambiguity Detection**: Pass 1 extracts a structured canonical specification; Pass 2 runs an adversarial reading to surface missing bounds, undefined limits, ambiguous time windows, missing state assumptions, and unclear eligibility. Users must explicitly confirm findings before verification runs.
2. **Canonical Typed AST**: Every financial value is represented as an integer in cents (`Int`). Unsupported operations—floating-point literals, division/modulo, and variable-by-variable multiplication—are rejected outright instead of silently approximated.
3. **Deterministic Dual Compilation**: The same validated AST compiles deterministically into:
   - Exact `QF_LIA` constraints solved via AxiomGate's pure TypeScript `BigInt` DPLL(Simplex) + Branch-and-Bound engine (with vacuity checks, branch reachability, and timeout → `UNKNOWN`).
   - Readable, type-checked **Executable Python** with strict `type(x) is int` validation and explicit ledger state transitions.
   - **Z3 Python (`z3-solver`)** and **SMT-LIB2** files so results can be re-checked independently in external Z3.
4. **Dual Counterexamples**: For every violated invariant, the solver returns both a **Minimal Boundary Counterexample** (smallest mathematical witness) and a **Realistic Scenario Counterexample** (human-readable magnitude from a second SMT query), each concretely confirmed by evaluating the canonical AST.
5. **CEGIS-Style Auto-Repair Loop**: Violated invariants, the canonical AST, and counterexamples feed an AST-only repair proposer (up to 3 attempts). Every proposed patch must pass strict schema validation and full re-verification before being marked `VERIFIED`.

---

## Interactive Demo Scenarios

All three preloaded exploit pairs run live on the real SMT solver on startup and flip from `VULNERABLE (SAT)` to `VERIFIED (UNSAT)` after repair:

1. **The Infinite Loyalty Bonus Exploit** (`refunds`):
   - *Vulnerable*: Allows repeated `$20` VIP bonuses on sequential `$1` partial refunds, accepts negative `days_since_purchase`, allows cumulative refunds above `original_paid_cents`, and skips the `$500` unapproved agent payout cap.
   - *Repaired*: Enforces `0 <= days_since_purchase <= 30`, cumulative refund headroom, `bonus_already_issued == false`, and the `$500` cap including pending bonus headroom.
2. **Promo Coupon Stacking Exploit** (`discounts`):
   - *Vulnerable*: Applies `WELCOME30` (`$30`) and `VIP30` (`$30`) independently on a `$45` cart, exceeding the `$50` discount cap and pushing net payable below `$0`.
   - *Repaired*: Enforces mutual exclusivity, cumulative cap headroom (`<= $50`), and cart subtotal floor (`net_payable_cents >= 0`).
3. **Split-Payout Approval Cap Bypass** (`payouts`):
   - *Vulnerable*: Checks only the single request (`<= $500`), letting repeated `$499` splits bypass the `$1,000`/day ceiling and `3`/day velocity cap, while ignoring `account_frozen` and `kyc_verified`.
   - *Repaired*: Blocks frozen and unverified accounts and enforces per-tx (`$500`), cumulative daily (`$1,000`), and split-count (`3/day`) ceilings unless `manager_approved` is true.
4. **Side-by-Side Transaction Sandbox**:
   - Jump from any solver counterexample straight into the **Exploit Sandbox** via **Try in Sandbox**.
   - Adjust sliders/toggles in exact integer cents, replay a realistic solver exploit, or step multi-transaction attacks to watch the **Vulnerable** and **Repaired** ledgers diverge in real time.

---

## Trust Boundaries & Honest Limitations

- **Bounded QF_LIA Scope**: Formal guarantees apply strictly to the modeled canonical AST subset (linear integer arithmetic, booleans, enumerations, `IF/ELSE`), declared preconditions, and bounded integer variable domains. They do not prove an entire production application is secure.
- **Human AST Confirmation Required**: Natural-language requirement extraction and the two-pass **Requirement Ambiguity Check** can miss domain nuances; human confirmation of the canonical AST is always required before verification.
- **Integrity Digest, Not a Proof Certificate**: The SHA-256 hash inside exported verification reports uniquely identifies the canonical specification and build metadata for auditability—it is **not** a mathematical proof certificate.
- **`UNKNOWN` Is Not Safe**: If the solver exceeds its timeout or search budget, it returns `UNKNOWN` (*Not verified*) rather than falsely claiming `UNSAT`.
- **Trusted Computing Base**: The AST validator, deterministic compilers, solver implementation, and runtime integration remain part of the trusted computing base. Always run differential and integration tests on exported code before production deployment.

---

## Quick Start

### Local Development
```bash
npm install
npm run test    # Run AST validation, dual-counterexample, vacuity, reachability & compiler tests
npm run dev     # Start Express API + Vite dev server on http://localhost:3000
```

> **AI Features (Optional)**: The preloaded exploit scenarios, exact SMT solver, interactive Exploit Sandbox, code export, and JSON verification reports work out of the box with zero API key. To enable Gemini-powered requirement extraction, two-pass ambiguity checks, and AI AST repair proposals, copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

### Production Build
```bash
npm run lint    # TypeScript type-check (tsc --noEmit)
npm run build   # Compile production client bundle into dist/
npm start       # Serve production build and API via Express on port 3000
```

### Docker Compose
```bash
GEMINI_API_KEY="your-key-here" docker compose up --build
```
