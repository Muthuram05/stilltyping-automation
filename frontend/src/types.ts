export type MatchType = 'contains' | 'exact' | 'any';
export type PlanId = 'free' | 'pro' | 'business';

export interface Stats {
  total_sent: number;
  sent_7d: number;
  failed_7d: number;
  skipped_7d?: number;
  clicked_7d?: number;
}

export interface Plan {
  id: PlanId;
  name: string;
  price_inr: number;
  price_inr_yearly: number;
  max_automations: number | null;
  monthly_dm_limit: number;
  public_replies: boolean;
  reply_variations: number;
  remove_branding: boolean;
  any_comment_trigger: boolean;
  end_dates: boolean;
  click_analytics: boolean;
  csv_export: boolean;
  highlights: string[];
}

export interface Usage {
  dms_this_month: number;
  monthly_dm_limit: number;
  automations: number;
  max_automations: number | null;
  resets_at: string;
}

export interface Features {
  smart_matching: boolean;
  emoji_keywords: boolean;
  csv_export: boolean;
}

export type BillingInterval = 'monthly' | 'yearly';

export interface BillingSummary {
  plan: Plan;
  plan_changed_at: string | null;
  billing_interval?: BillingInterval;
  usage: Usage;
  demo_billing: boolean;
  paused_automations?: number;
}

export interface Me {
  ig_user_id: string;
  username: string;
  name: string | null;
  profile_picture_url: string | null;
  token_expires_at: string;
  webhook_subscribed: boolean;
  webhook_error: string | null;
  stats: Stats;
  plan: Plan;
  usage: Usage;
  features?: Features;
  is_super_admin?: boolean;
  /** Remote config from Flagsmith (dashboard_notice), shown as a banner on every page */
  notice?: string | null;
}

export interface Media {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  thumbnail_url?: string;
  media_url?: string;
  permalink?: string;
  timestamp: string;
}

export interface Rule {
  id: string;
  name: string;
  media_id: string | null;
  media_label: string | null;
  media_thumbnail_url: string | null;
  match_type: MatchType;
  keywords: string[];
  exclude_keywords?: string[];
  once_per_person?: boolean;
  dm_message: string;
  public_reply: string | null;
  enabled: boolean;
  sent_count: number;
  track_links?: boolean;
  active_until?: string | null;
  clicked_count?: number;
  created_at: string;
}

export interface RuleInput {
  name: string;
  media_id: string | null;
  media_label: string | null;
  media_thumbnail_url: string | null;
  match_type: MatchType;
  keywords: string;
  exclude_keywords: string;
  once_per_person: boolean;
  dm_message: string;
  public_reply: string;
  track_links: boolean;
  active_until: string | null;
}

export interface Activity {
  id: number;
  rule_id: string | null;
  rule_name: string | null;
  comment_id: string;
  media_id: string | null;
  username: string | null;
  comment_text: string | null;
  status: 'sent' | 'failed' | 'skipped';
  error: string | null;
  created_at: string;
}

export interface TestResult {
  matched: boolean;
  rule: Rule | null;
  dm: string | null;
  /** Free plan: which footer copy the Flagsmith experiment gives this commenter */
  footer_variant?: string | null;
  public_reply: string | null;
}

export interface DayCounts {
  date: string;
  sent: number;
  failed: number;
  skipped: number;
  clicked: number;
}

export interface Analytics {
  days: DayCounts[];
  totals: { sent: number; failed: number; skipped: number; clicked: number; dms_with_links: number; click_rate: number };
  by_rule: { rule_id: string; name: string; sent: number; clicked: number; click_rate: number }[];
  by_hour: number[];
  top_keywords: { keyword: string; count: number }[];
  clicks_available: boolean;
}

export interface Contact {
  username: string;
  commenter_id: string | null;
  first_seen: string;
  last_seen: string;
  comments: number;
  dms: number;
  clicked: boolean | null;
  automations: string[];
}

/** One connected Instagram account, as StillTyping staff see it on /superadmin. */
export interface AdminChannel {
  ig_user_id: string;
  username: string;
  name: string | null;
  profile_picture_url: string | null;
  account_type: string | null;
  plan: PlanId;
  plan_name: string;
  billing_interval: BillingInterval;
  mrr_inr: number;
  connected_at: string;
  webhook_subscribed: boolean;
  webhook_error: string | null;
  token_expires_at: string | null;
  automations_active: number;
  automations_total: number;
  dms_this_month: number;
  monthly_dm_limit: number;
  dms_in_range: number;
  failed_in_range: number;
  skipped_in_range: number;
  clicks_in_range: number;
  dms_with_links: number;
  click_rate: number;
  people_reached: number;
  dms_all_time: number;
  last_activity_at: string | null;
}

export interface AdminActivity {
  id: number;
  channel: string;
  channel_ig_user_id: string;
  username: string | null;
  comment_text: string | null;
  rule_name: string | null;
  status: Activity['status'];
  error: string | null;
  created_at: string;
}

export interface AdminAttention {
  channel: string;
  kind: 'webhook' | 'token' | 'usage' | 'failures';
  message: string;
}

export interface AdminReport {
  range_days: number;
  generated_at: string;
  totals: {
    channels: number;
    active_automations: number;
    dms_this_month: number;
    dms_in_range: number;
    dms_all_time: number;
    failed_in_range: number;
    skipped_in_range: number;
    clicks_in_range: number;
    dms_with_links: number;
    click_rate: number;
    people_reached: number;
    mrr_inr: number;
    plan_mix: Record<PlanId, number>;
  };
  days: DayCounts[];
  channels: AdminChannel[];
  recent: AdminActivity[];
  attention: AdminAttention[];
}

export interface AdminFlag {
  name: string;
  title: string;
  description: string;
  kind: 'switch' | 'value' | 'experiment';
  scope: 'environment' | 'account' | 'commenter';
  in_flagsmith: boolean;
  enabled: boolean | null;
  value: string | null;
}

export interface FooterVariant {
  variant: string;
  text: string;
  dms: number;
  people: number;
  clicked: number;
  click_rate: number;
}

export interface AdminFlags {
  connected: boolean;
  mode: 'local' | 'remote' | 'off';
  flags: AdminFlag[];
  experiment: { flag: string; range_days: number; variants: FooterVariant[] };
}
