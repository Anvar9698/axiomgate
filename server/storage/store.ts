import fs from 'node:fs';
import path from 'node:path';
import type { CanonicalPolicy } from '../../src/shared/ast.ts';
import { DEMO_POLICIES } from '../../src/shared/demoPolicies.ts';
import { verifyPolicy, type VerificationRunResult } from '../solver/verifier.ts';

export interface StoredDatabase {
  policies: CanonicalPolicy[];
  runs: VerificationRunResult[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'axiomgate.json');

let memoryDb: StoredDatabase | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function saveDb(db: StoredDatabase): void {
  ensureDir();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function getDb(): StoredDatabase {
  if (memoryDb) return memoryDb;

  ensureDir();
  let dirty = false;
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredDatabase;
      if (Array.isArray(parsed.policies) && Array.isArray(parsed.runs)) {
        memoryDb = parsed;
      }
    } catch {
      memoryDb = null;
    }
  }

  if (!memoryDb) {
    memoryDb = { policies: [], runs: [] };
    dirty = true;
  }

  // Ensure every demo policy is present and has at least one run with realisticCounterexample support
  for (const demoPol of DEMO_POLICIES) {
    if (!memoryDb.policies.some((p) => p.id === demoPol.id)) {
      memoryDb.policies.push(structuredClone(demoPol));
      dirty = true;
    }
    const existingRun = memoryDb.runs.find((r) => r.policyId === demoPol.id);
    const needsRefresh =
      !existingRun ||
      (existingRun.overallStatus === 'VULNERABLE' &&
        !existingRun.invariantResults.some((i) => i.realisticCounterexample));
    if (needsRefresh) {
      const freshRun = verifyPolicy(demoPol);
      memoryDb.runs = [freshRun, ...memoryDb.runs.filter((r) => r.policyId !== demoPol.id)];
      dirty = true;
    }
  }

  if (dirty) {
    saveDb(memoryDb);
  }
  return memoryDb;
}

export function listPolicies(): CanonicalPolicy[] {
  return getDb().policies;
}

export function getPolicyById(id: string): CanonicalPolicy | undefined {
  return getDb().policies.find((p) => p.id === id);
}

export function upsertPolicy(policy: CanonicalPolicy): CanonicalPolicy {
  const db = getDb();
  const now = new Date().toISOString();
  const normalized: CanonicalPolicy = {
    ...policy,
    createdAt: policy.createdAt ?? now,
    updatedAt: now,
  };
  const idx = db.policies.findIndex((p) => p.id === policy.id);
  if (idx >= 0) {
    db.policies[idx] = normalized;
  } else {
    db.policies.unshift(normalized);
  }
  saveDb(db);
  return normalized;
}

export function listRuns(): VerificationRunResult[] {
  return getDb().runs;
}

export function getRunById(id: string): VerificationRunResult | undefined {
  return getDb().runs.find((r) => r.id === id);
}

export function saveRun(run: VerificationRunResult): VerificationRunResult {
  const db = getDb();
  db.runs.unshift(run);
  // Keep latest 100 runs to bound file size cleanly
  if (db.runs.length > 100) {
    db.runs = db.runs.slice(0, 100);
  }
  saveDb(db);
  return run;
}

export function getDashboardStats() {
  const db = getDb();
  const latestRunByPolicy = new Map<string, VerificationRunResult>();
  for (const run of db.runs) {
    if (!latestRunByPolicy.has(run.policyId)) {
      latestRunByPolicy.set(run.policyId, run);
    }
  }
  let verifiedPolicies = 0;
  let vulnerablePolicies = 0;
  for (const r of latestRunByPolicy.values()) {
    if (r.overallStatus === 'VERIFIED') verifiedPolicies++;
    if (r.overallStatus === 'VULNERABLE') vulnerablePolicies++;
  }
  const totalVulnerabilities = db.runs.reduce((acc, r) => acc + r.violationsCount, 0);
  const maxSingleExposureCents = db.runs.reduce((acc, r) => Math.max(acc, r.maxExposureCents), 0);

  return {
    totalPolicies: db.policies.length,
    totalRuns: db.runs.length,
    vulnerabilitiesDiscovered: totalVulnerabilities,
    verifiedPolicies,
    vulnerablePolicies,
    maxSingleExposureCents,
  };
}
