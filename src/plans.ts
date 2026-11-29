// What each plan unlocks in the dashboard. Keep in sync with backend/app/plans.py:
// the backend enforces the limits, this file only decides what to show and grey out.
import type { PlanId } from './types';

export type Feature =
  | 'public_replies'
  | 'reply_variations'
  | 'remove_branding'
  | 'any_comment_trigger'
  | 'end_dates'
  | 'click_analytics'
  | 'csv_export';

export const PLAN_FEATURES: Record<PlanId, Record<Feature, boolean>> = {
  free: {
    public_replies: false,
    reply_variations: false,
    remove_branding: false,
    any_comment_trigger: false,
    end_dates: false,
    click_analytics: false,
    csv_export: false,
  },
  pro: {
    public_replies: true,
    reply_variations: true,
    remove_branding: true,
    any_comment_trigger: true,
    end_dates: true,
    click_analytics: true,
    csv_export: false,
  },
  business: {
    public_replies: true,
    reply_variations: true,
    remove_branding: true,
    any_comment_trigger: true,
    end_dates: true,
    click_analytics: true,
    csv_export: true,
  },
};

export const REPLY_VARIATIONS: Record<PlanId, number> = { free: 1, pro: 3, business: 10 };

// The cheapest plan that has each feature, for "Upgrade to …" hints
export const UNLOCKED_ON: Record<Feature, PlanId> = {
  public_replies: 'pro',
  reply_variations: 'pro',
  remove_branding: 'pro',
  any_comment_trigger: 'pro',
  end_dates: 'pro',
  click_analytics: 'pro',
  csv_export: 'business',
};

export const PLAN_NAMES: Record<PlanId, string> = { free: 'Free', pro: 'Pro', business: 'Business' };

export const BRANDING_FOOTER = '⚡ Sent with StillTyping https://stilltyping.in/?ref=dm';

export function canUse(plan: PlanId | undefined, feature: Feature): boolean {
  return PLAN_FEATURES[plan ?? 'free'][feature];
}

export function formatInr(amount: number): string {
  return amount === 0 ? '₹0' : `₹${amount.toLocaleString('en-IN')}`;
}

// One row per line of the plan comparison table (home page and Plans & billing)
export type CompareValue = boolean | string;
export interface CompareRow {
  label: string;
  hint?: string;
  values: Record<PlanId, CompareValue>;
}

export const COMPARE_ROWS: CompareRow[] = [
  { label: 'Automations', values: { free: '1', pro: '10', business: 'Unlimited' } },
  { label: 'DMs a month', values: { free: '100', pro: '2,500', business: '25,000' } },
  {
    label: 'Keyword triggers',
    hint: 'Any language, including Tamil and Hindi',
    values: { free: true, pro: true, business: true },
  },
  { label: 'Each comment answered once', values: { free: true, pro: true, business: true } },
  { label: 'Skip comments with words you choose', values: { free: true, pro: true, business: true } },
  { label: 'Contacts list', values: { free: true, pro: true, business: true } },
  { label: 'Reply to every comment', values: { free: false, pro: true, business: true } },
  { label: 'Public replies under the comment', values: { free: false, pro: '3 versions', business: '10 versions' } },
  { label: 'DMs without the StillTyping footer', values: { free: false, pro: true, business: true } },
  { label: 'Automation end dates', values: { free: false, pro: true, business: true } },
  { label: 'Link clicks and click rate', values: { free: false, pro: true, business: true } },
  { label: 'CSV export of activity and contacts', values: { free: false, pro: false, business: true } },
];

export function yearlySaving(monthly: number, yearly: number): number {
  return monthly * 12 - yearly;
}
