import { vi } from 'vitest';
import type { Activity, AdminChannel, AdminReport, Analytics, Contact, Me, Media, Plan, PlanId, Rule, Usage } from './types';

type Handler = unknown | ((body: unknown) => unknown);
export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** Fakes fetch(). Keys look like "GET /api/rules". A handler may return a value, or a Response. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    if (!(key in routes)) return new Response(JSON.stringify({ detail: `Unmocked ${key}` }), { status: 500 });
    const handler = routes[key];
    const result = typeof handler === 'function' ? (handler as (b: unknown) => unknown)(body) : handler;
    if (result instanceof Response) return result;
    if (result === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, routes };
}

export const jsonError = (status: number, detail: string) =>
  new Response(JSON.stringify({ detail }), { status, headers: { 'Content-Type': 'application/json' } });

const PLAN_DATA: Record<PlanId, Plan> = {
  free: {
    id: 'free', name: 'Free', price_inr: 0, price_inr_yearly: 0, max_automations: 1, monthly_dm_limit: 100,
    public_replies: false, reply_variations: 1, remove_branding: false, any_comment_trigger: false,
    end_dates: false, click_analytics: false, csv_export: false, highlights: ['1 automation', '100 DMs a month'],
  },
  pro: {
    id: 'pro', name: 'Pro', price_inr: 499, price_inr_yearly: 4990, max_automations: 10, monthly_dm_limit: 2500,
    public_replies: true, reply_variations: 3, remove_branding: true, any_comment_trigger: true,
    end_dates: true, click_analytics: true, csv_export: false, highlights: ['10 automations', '2,500 DMs a month'],
  },
  business: {
    id: 'business', name: 'Business', price_inr: 1499, price_inr_yearly: 14990, max_automations: null, monthly_dm_limit: 25000,
    public_replies: true, reply_variations: 10, remove_branding: true, any_comment_trigger: true,
    end_dates: true, click_analytics: true, csv_export: true, highlights: ['Unlimited automations', 'CSV export'],
  },
};

export const plan = (id: PlanId = 'free'): Plan => PLAN_DATA[id];
export const allPlans = (): Plan[] => [plan('free'), plan('pro'), plan('business')];

export const usage = (overrides: Partial<Usage> = {}): Usage => ({
  dms_this_month: 12,
  monthly_dm_limit: 100,
  automations: 1,
  max_automations: 1,
  resets_at: '2026-12-01T00:00:00Z',
  ...overrides,
});

export const me = (overrides: Partial<Me> = {}): Me => ({
  ig_user_id: '1784',
  username: 'creator',
  name: 'Creator',
  profile_picture_url: null,
  token_expires_at: new Date(Date.now() + 50 * 86_400_000).toISOString(),
  webhook_subscribed: true,
  webhook_error: null,
  stats: { total_sent: 42, sent_7d: 7, failed_7d: 1 },
  plan: plan('free'),
  usage: usage(),
  features: { smart_matching: false, emoji_keywords: false, csv_export: false },
  ...overrides,
});

export const reel = (id: string, caption = `Caption ${id}`): Media => ({
  id,
  caption,
  media_type: 'VIDEO',
  media_product_type: 'REELS',
  thumbnail_url: `https://cdn.test/${id}.jpg`,
  timestamp: '2026-10-01T10:00:00+0000',
});

export const rule = (overrides: Partial<Rule> = {}): Rule => ({
  id: 'r1',
  name: 'Free guide',
  media_id: null,
  media_label: null,
  media_thumbnail_url: null,
  match_type: 'contains',
  keywords: ['link', 'guide'],
  dm_message: 'Hi {username}! https://example.com/guide',
  public_reply: 'Check your DMs',
  enabled: true,
  sent_count: 12,
  created_at: '2026-10-01T10:00:00Z',
  ...overrides,
});

export const activity = (overrides: Partial<Activity> = {}): Activity => ({
  id: 1,
  rule_id: 'r1',
  rule_name: 'Free guide',
  comment_id: 'c1',
  media_id: 'reel1',
  username: 'fan_01',
  comment_text: 'LINK pls',
  status: 'sent',
  error: null,
  created_at: new Date().toISOString(),
  ...overrides,
});

export const analytics = (days = 14, overrides: Partial<Analytics> = {}): Analytics => ({
  days: Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 30 - days + i)).toISOString().slice(0, 10),
    sent: i % 3,
    failed: i === 2 ? 1 : 0,
    skipped: 0,
    clicked: i % 3 === 2 ? 1 : 0,
  })),
  totals: { sent: 12, failed: 1, skipped: 0, clicked: 4, dms_with_links: 10, click_rate: 0.4 },
  by_rule: [{ rule_id: 'r1', name: 'Free guide', sent: 12, clicked: 4, click_rate: 0.4 }],
  by_hour: Array.from({ length: 24 }, (_, h) => (h === 20 ? 6 : h % 4)),
  top_keywords: [
    { keyword: 'link', count: 9 },
    { keyword: 'guide', count: 3 },
  ],
  clicks_available: true,
  ...overrides,
});

export const contact = (overrides: Partial<Contact> = {}): Contact => ({
  username: 'fan_01',
  commenter_id: '999',
  first_seen: '2026-11-20T10:00:00Z',
  last_seen: new Date().toISOString(),
  comments: 2,
  dms: 2,
  clicked: true,
  automations: ['Free guide'],
  ...overrides,
});

export const adminChannel = (overrides: Partial<AdminChannel> = {}): AdminChannel => ({
  ig_user_id: '1784',
  username: 'stilltyping.in',
  name: 'StillTyping',
  profile_picture_url: null,
  account_type: 'BUSINESS',
  plan: 'pro',
  plan_name: 'Pro',
  billing_interval: 'monthly',
  mrr_inr: 499,
  connected_at: '2026-10-16T12:30:00Z',
  webhook_subscribed: true,
  webhook_error: null,
  token_expires_at: new Date(Date.now() + 50 * 86_400_000).toISOString(),
  automations_active: 2,
  automations_total: 3,
  dms_this_month: 120,
  monthly_dm_limit: 2500,
  dms_in_range: 140,
  failed_in_range: 2,
  skipped_in_range: 1,
  clicks_in_range: 50,
  dms_with_links: 130,
  click_rate: 0.3846,
  people_reached: 110,
  dms_all_time: 300,
  last_activity_at: new Date().toISOString(),
  ...overrides,
});

export const adminReport = (overrides: Partial<AdminReport> = {}): AdminReport => {
  const channels = [
    adminChannel(),
    adminChannel({ ig_user_id: '1785', username: 'ramviswa05', name: 'Ram Viswa', plan: 'free', plan_name: 'Free', mrr_inr: 0 }),
    adminChannel({ ig_user_id: '1786', username: 'curious.if', name: 'Curious If', webhook_subscribed: false }),
  ];
  return {
    range_days: 30,
    generated_at: new Date().toISOString(),
    totals: {
      channels: 3, active_automations: 6, dms_this_month: 360, dms_in_range: 420, dms_all_time: 900,
      failed_in_range: 6, skipped_in_range: 3, clicks_in_range: 150, dms_with_links: 390, click_rate: 0.3846,
      people_reached: 330, mrr_inr: 998, plan_mix: { free: 1, pro: 2, business: 0 },
    },
    days: analytics(30).days,
    channels,
    recent: [
      {
        id: 9, channel: 'curious.if', channel_ig_user_id: '1786', username: 'fan_77', comment_text: 'link please',
        rule_name: 'Waitlist', status: 'sent', error: null, created_at: new Date().toISOString(),
      },
    ],
    attention: [{ channel: 'curious.if', kind: 'webhook', message: '@curious.if: comment events are off, so no DMs go out.' }],
    ...overrides,
  };
};

/** Standard logged-in backend. Override any route per test. */
export function loggedInApi(overrides: Record<string, Handler> = {}) {
  return mockApi({
    'GET /api/me': me(),
    'GET /api/rules': [rule()],
    'GET /api/media': [reel('reel1'), reel('reel2')],
    'GET /api/activity': [activity()],
    'GET /api/analytics?days=14': analytics(14),
    'GET /api/analytics?days=30': analytics(30),
    'GET /api/contacts': { total: 1, contacts: [contact()] },
    'GET /api/billing/plans': allPlans(),
    'GET /api/billing': { plan: plan('free'), plan_changed_at: null, billing_interval: 'monthly', usage: usage(), demo_billing: true },
    ...overrides,
  });
}
