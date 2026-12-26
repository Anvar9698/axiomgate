import type { CanonicalPolicy, PolicyValidationResult } from '../shared/ast';
import type {
  AmbiguityCheckResponse,
  CodeExportResponse,
  DashboardPayload,
  InterpretationResponse,
  RepairResponse,
  VerificationRunResult,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && String(data.error)) ||
      `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  getDashboard: () => requestJson<DashboardPayload>('/api/dashboard'),

  validatePolicy: async (policy: unknown): Promise<PolicyValidationResult> => {
    const res = await fetch('/api/policies/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ policy }),
    });
    return (await res.json()) as PolicyValidationResult;
  },

  interpretRequirements: (requirements: string, policyName: string, useRefundTemplate = true) =>
    requestJson<InterpretationResponse>('/api/requirements/interpret', {
      method: 'POST',
      body: JSON.stringify({ requirements, policyName, useRefundTemplate }),
    }),

  runAmbiguityCheck: (requirements: string, pass1Summary?: string) =>
    requestJson<AmbiguityCheckResponse>('/api/requirements/ambiguity-check', {
      method: 'POST',
      body: JSON.stringify({ requirements, pass1Summary }),
    }),

  runVerification: (payload: {
    policyId?: string;
    policy?: CanonicalPolicy;
    enabledInvariantIds?: string[];
    timeoutMs?: number;
  }) =>
    requestJson<{ run: VerificationRunResult; policy: CanonicalPolicy }>('/api/verification/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getVerification: (id: string) =>
    requestJson<{ run: VerificationRunResult; policy: CanonicalPolicy | null }>(`/api/verification/${id}`),

  getReport: (id: string) => requestJson<Record<string, unknown>>(`/api/verification/${id}/report`),

  proposeRepair: (payload: { runId: string; attempt?: number; useReferenceDemoRepair?: boolean }) =>
    requestJson<RepairResponse>('/api/verification/repair', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportCode: (payload: { policyId?: string; policy?: CanonicalPolicy; invariantId?: string }) =>
    requestJson<CodeExportResponse>('/api/code/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
