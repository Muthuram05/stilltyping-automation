import type {
  Activity,
  AdminReport,
  Analytics,
  BillingInterval,
  BillingSummary,
  Contact,
  Me,
  Media,
  Plan,
  PlanId,
  Rule,
  RuleInput,
  TestResult,
  AdminFlags,
} from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : `Request failed (${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return data as T;
}

export const api = {
  me: () => request<Me>('/api/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  resubscribe: () => request<Me>('/api/account/resubscribe', { method: 'POST' }),
  deleteAccount: () => request<void>('/api/account', { method: 'DELETE' }),
  media: () => request<Media[]>('/api/media'),
  rules: () => request<Rule[]>('/api/rules'),
  createRule: (input: RuleInput) => request<Rule>('/api/rules', { method: 'POST', body: input }),
  updateRule: (id: string, input: RuleInput) => request<Rule>(`/api/rules/${id}`, { method: 'PUT', body: input }),
  setRuleEnabled: (id: string, enabled: boolean) =>
    request<Rule>(`/api/rules/${id}`, { method: 'PATCH', body: { enabled } }),
  deleteRule: (id: string) => request<void>(`/api/rules/${id}`, { method: 'DELETE' }),
  testComment: (text: string, mediaId: string | null, username?: string) =>
    request<TestResult>('/api/rules/test', {
      method: 'POST',
      body: { text, media_id: mediaId, ...(username ? { username } : {}) },
    }),
  activity: () => request<Activity[]>('/api/activity'),
  plans: () => request<Plan[]>('/api/billing/plans'),
  billing: () => request<BillingSummary>('/api/billing'),
  changePlan: (plan: PlanId, interval: BillingInterval = 'monthly') =>
    request<BillingSummary>('/api/billing/change', { method: 'POST', body: { plan, interval } }),
  analytics: (days = 30) => request<Analytics>(`/api/analytics?days=${days}`),
  contacts: (q = '') =>
    request<{ total: number; contacts: Contact[] }>(`/api/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminReport: (days = 30) => request<AdminReport>(`/api/admin/report?days=${days}`),
  adminFlags: (days = 30) => request<AdminFlags>(`/api/admin/flags?days=${days}`),
  activityCsvUrl: '/api/activity/export.csv',
  contactsCsvUrl: '/api/contacts/export.csv',
};
