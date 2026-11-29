import { useState } from 'react';
import { COMPARE_ROWS, formatInr, PLAN_NAMES, yearlySaving, type CompareValue } from '../../plans';
import type { Plan, PlanId } from '../../types';
import { PLAN_ORDER } from './fallbackPlans';

type Period = 'monthly' | 'yearly';

const LOGIN_URL = '/auth/instagram';

const PLAN_FOR: Record<PlanId, string> = {
  free: 'Try it on one reel.',
  pro: 'More automations, public replies and link clicks.',
  business: 'For brands and shops running many reels at once.',
};

const BUTTON_LABEL: Record<PlanId, string> = {
  free: 'Start free',
  pro: 'Start with Pro',
  business: 'Start with Business',
};

export default function Pricing({ plans, loggedIn = false }: { plans: Plan[]; loggedIn?: boolean }) {
  const [period, setPeriod] = useState<Period>('monthly');

  return (
    <section id="pricing" className="home-section home-pricing" aria-labelledby="home-pricing-title">
      <div className="home-wrap">
        <div className="home-pricing-head">
          <div>
            <h2 id="home-pricing-title" className="home-h2">
              Pricing
            </h2>
            <p className="home-lead">
              Prices are in rupees. Start on Free and upgrade when you need more automations or more DMs a month.
            </p>
          </div>
          <div className="home-period">
            <div className="home-toggle" role="group" aria-label="Billing period">
              <button
                type="button"
                className="home-toggle-option"
                aria-pressed={period === 'monthly'}
                onClick={() => setPeriod('monthly')}
              >
                Monthly
              </button>
              <button
                type="button"
                className="home-toggle-option"
                aria-pressed={period === 'yearly'}
                onClick={() => setPeriod('yearly')}
              >
                Yearly
              </button>
            </div>
            <p className="home-period-note">Paying yearly gets you two months free.</p>
          </div>
        </div>

        <div className="home-plans">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} period={period} loggedIn={loggedIn} />
          ))}
        </div>

        <CompareTable />
      </div>
    </section>
  );
}

function PlanCard({ plan, period, loggedIn }: { plan: Plan; period: Period; loggedIn: boolean }) {
  const yearly = period === 'yearly';
  const free = plan.price_inr === 0;
  const amount = yearly ? plan.price_inr_yearly : plan.price_inr;
  const saving = yearlySaving(plan.price_inr, plan.price_inr_yearly);
  const featured = plan.id === 'pro';
  const titleId = `home-plan-${plan.id}`;

  let note = 'Change plans any time';
  if (free) note = 'No card needed';
  else if (yearly && saving > 0) note = `${formatInr(saving)} less than paying monthly`;

  return (
    <article className={`home-plan${featured ? ' home-plan-featured' : ''}`} aria-labelledby={titleId}>
      <div className="home-plan-top">
        <h3 id={titleId} className="home-plan-name">
          {plan.name || PLAN_NAMES[plan.id]}
        </h3>
        {featured && <p className="home-plan-flag">Best for growing creators</p>}
      </div>
      <p className="home-plan-for">{PLAN_FOR[plan.id]}</p>
      <p className="home-price">
        <span className="home-price-amount">{formatInr(amount)}</span>
        {!free && <span className="home-price-period">{yearly ? 'a year' : 'a month'}</span>}
      </p>
      <p className="home-price-note">{note}</p>
      <ul className="home-plan-list">
        {plan.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      {/* Logged-in visitors change plan from the dashboard rather than logging in again */}
      <a
        className={`home-btn ${featured ? 'home-btn-primary' : 'home-btn-ghost'}`}
        href={loggedIn ? '/app/billing' : LOGIN_URL}
      >
        {loggedIn ? `Choose ${plan.name || PLAN_NAMES[plan.id]}` : BUTTON_LABEL[plan.id]}
      </a>
    </article>
  );
}

function CompareTable() {
  return (
    <div className="home-compare">
      <h3 id="home-compare-title" className="home-h3">
        Compare plans
      </h3>
      <p className="home-table-tip" aria-hidden="true">
        Swipe the table sideways to see Pro and Business.
      </p>
      {/* Scrolls sideways on its own on narrow screens; focusable so keyboard users can scroll it too */}
      <div className="home-table-scroll" role="region" aria-labelledby="home-compare-title" tabIndex={0}>
        <table className="home-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="home-sr-only">Feature</span>
              </th>
              {PLAN_ORDER.map((id) => (
                <th scope="col" key={id}>
                  {PLAN_NAMES[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row">
                  {row.label}
                  {row.hint && <span className="home-table-hint">{row.hint}</span>}
                </th>
                {PLAN_ORDER.map((id) => (
                  <td key={id}>
                    <CompareCell value={row.values[id]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CompareCell({ value }: { value: CompareValue }) {
  if (value === true) {
    return (
      <>
        <svg className="home-check" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
          <circle cx="10" cy="10" r="10" fill="#E8F8F0" />
          <path d="M6 10.4l2.6 2.6L14.2 7.4" fill="none" stroke="#0A7A4B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="home-sr-only">Included</span>
      </>
    );
  }
  if (value === false) {
    return (
      <>
        <span className="home-dash" aria-hidden="true" />
        <span className="home-sr-only">Not included</span>
      </>
    );
  }
  return <span className="home-table-value">{value}</span>;
}
