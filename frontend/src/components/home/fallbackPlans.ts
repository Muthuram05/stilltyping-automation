import type { Plan, PlanId } from '../../types';

// Shown until GET /api/billing/plans answers, and kept if it fails, so the pricing
// section is never empty. Mirrors backend/app/plans.py: change both together.
export const FALLBACK_PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    price_inr: 0,
    price_inr_yearly: 0,
    max_automations: 1,
    monthly_dm_limit: 100,
    public_replies: false,
    reply_variations: 1,
    remove_branding: false,
    any_comment_trigger: false,
    end_dates: false,
    click_analytics: false,
    csv_export: false,
    highlights: ['1 automation', '100 DMs a month', 'Keyword triggers', 'StillTyping footer on DMs'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price_inr: 499,
    price_inr_yearly: 4990,
    max_automations: 10,
    monthly_dm_limit: 2500,
    public_replies: true,
    reply_variations: 3,
    remove_branding: true,
    any_comment_trigger: true,
    end_dates: true,
    click_analytics: true,
    csv_export: false,
    highlights: [
      '10 automations',
      '2,500 DMs a month',
      'Public replies, up to 3 variations',
      'No StillTyping footer',
      'Reply to every comment',
      'Automation end dates',
      'Link click analytics',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    price_inr: 1499,
    price_inr_yearly: 14990,
    max_automations: null,
    monthly_dm_limit: 25000,
    public_replies: true,
    reply_variations: 10,
    remove_branding: true,
    any_comment_trigger: true,
    end_dates: true,
    click_analytics: true,
    csv_export: true,
    highlights: [
      'Unlimited automations',
      '25,000 DMs a month',
      'Up to 10 public reply variations',
      'Everything in Pro',
      'CSV export of activity',
    ],
  },
];

export const PLAN_ORDER: PlanId[] = ['free', 'pro', 'business'];

/** Known plans in Free, Pro, Business order; anything malformed is dropped. */
export function orderPlans(list: unknown): Plan[] {
  if (!Array.isArray(list)) return [];
  const byId = new Map<PlanId, Plan>();
  for (const item of list as Plan[]) {
    if (item && PLAN_ORDER.includes(item.id) && typeof item.price_inr === 'number') byId.set(item.id, item);
  }
  return PLAN_ORDER.flatMap((id) => {
    const found = byId.get(id);
    return found ? [found] : [];
  });
}
