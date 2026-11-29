import { useEffect, useState } from 'react';
import { api } from '../api';
import Icon from '../components/Icon';
import { Meter, PageHeader, useSession } from '../components/ui';
import { COMPARE_ROWS, formatInr, PLAN_NAMES, yearlySaving, type CompareValue } from '../plans';
import type { BillingInterval, Plan, PlanId } from '../types';

const ORDER: PlanId[] = ['free', 'pro', 'business'];
const FOR: Record<PlanId, string> = {
  free: 'Try it on one reel.',
  pro: 'For creators posting every week.',
  business: 'For brands and teams with several accounts’ worth of reels.',
};

function Cell({ value }: { value: CompareValue }) {
  if (value === true)
    return (
      <span className="yes">
        <Icon name="check" size={16} />
        <span className="visually-hidden">Included</span>
      </span>
    );
  if (value === false)
    return (
      <span className="no">
        –<span className="visually-hidden">Not included</span>
      </span>
    );
  return <span>{value}</span>;
}

export default function BillingPage() {
  const { me, setMe, reloadMe, showError } = useSession();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [interval, setBillingInterval] = useState<BillingInterval>('monthly');
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.plans().then(setPlans).catch((e) => showError(e.message));
    api
      .billing()
      .then((b) => b.billing_interval && setBillingInterval(b.billing_interval))
      .catch(() => undefined);
  }, [showError]);

  async function choose(plan: PlanId) {
    const downgrade = ORDER.indexOf(plan) < ORDER.indexOf(me.plan.id);
    if (downgrade && !window.confirm(`Switch to ${PLAN_NAMES[plan]}? Automations beyond its limit will be paused.`)) return;
    setBusy(plan);
    setError(null);
    setNotice(null);
    try {
      const summary = await api.changePlan(plan, interval);
      setMe({ ...me, plan: summary.plan, usage: summary.usage });
      await reloadMe();
      const paused = summary.paused_automations ?? 0;
      setNotice(
        `You're on ${summary.plan.name} now.` +
          (paused ? ` ${paused} automation${paused === 1 ? ' was' : 's were'} paused to fit the plan.` : ''),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const { usage } = me;
  const resets = new Date(usage.resets_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

  return (
    <>
      <PageHeader title="Plans & billing" lead="Change plan whenever you like. Usage resets on the 1st of every month, Indian time." />

      <section className="panel current-plan" aria-label="Current plan">
        <div>
          <div className="kpi-label">Current plan</div>
          <div className="current-plan-name">
            {me.plan.name}
            <span className="muted">
              {me.plan.price_inr ? ` ${formatInr(me.plan.price_inr)} a month` : ' free forever'}
            </span>
          </div>
        </div>
        <div className="current-usage">
          <div className="row-between small">
            <span>DMs this month</span>
            <span>
              <strong>{usage.dms_this_month.toLocaleString()}</strong> / {usage.monthly_dm_limit.toLocaleString()}
            </span>
          </div>
          <Meter value={usage.dms_this_month} max={usage.monthly_dm_limit} label="DMs used this month" />
          <div className="row-between small">
            <span>Automations</span>
            <span>
              <strong>{usage.automations}</strong> / {usage.max_automations ?? 'Unlimited'}
            </span>
          </div>
          <Meter value={usage.automations} max={usage.max_automations} label="Automations used" />
          <div className="muted small">Resets on {resets}</div>
        </div>
      </section>

      <div className="row-between billing-bar">
        <div className="segmented" role="group" aria-label="Billing period">
          <button aria-pressed={interval === 'monthly'} onClick={() => setBillingInterval('monthly')}>
            Monthly
          </button>
          <button aria-pressed={interval === 'yearly'} onClick={() => setBillingInterval('yearly')}>
            Yearly, 2 months free
          </button>
        </div>
        <span className="muted small">Demo checkout: plan changes apply at once and no payment is taken.</span>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="plan-grid">
        {plans.map((plan) => {
          const current = plan.id === me.plan.id;
          const higher = ORDER.indexOf(plan.id) > ORDER.indexOf(me.plan.id);
          const yearly = interval === 'yearly' && plan.price_inr > 0;
          return (
            <article
              key={plan.id}
              className={`plan-card plan-${plan.id} ${current ? 'plan-current' : ''}`}
              aria-label={`${plan.name} plan`}
            >
              <header>
                <div className="row-between">
                  <h3>{plan.name}</h3>
                  {current && <span className="tag tag-ok">Your plan</span>}
                </div>
                <p className="muted small">{FOR[plan.id]}</p>
                <div className="plan-price">
                  {formatInr(yearly ? plan.price_inr_yearly : plan.price_inr)}
                  <span className="muted small">{plan.price_inr === 0 ? ' forever' : yearly ? ' a year' : ' a month'}</span>
                </div>
                <div className="plan-saving small">
                  {yearly ? `Save ${formatInr(yearlySaving(plan.price_inr, plan.price_inr_yearly))} a year` : ' '}
                </div>
              </header>
              <ul className="plan-list">
                {plan.highlights.map((h) => (
                  <li key={h}>
                    <Icon name="check" size={15} />
                    {h}
                  </li>
                ))}
              </ul>
              {current ? (
                <button className="btn btn-ghost" disabled>
                  Current plan
                </button>
              ) : (
                <button
                  className={`btn ${higher ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => choose(plan.id)}
                  disabled={busy !== null}
                >
                  {busy === plan.id ? 'Switching…' : higher ? `Upgrade to ${plan.name}` : `Switch to ${plan.name}`}
                </button>
              )}
            </article>
          );
        })}
      </div>

      <section className="panel">
        <h2>Compare plans</h2>
        <div className="table-wrap">
          <table className="table compare">
            <thead>
              <tr>
                <th scope="col">Feature</th>
                {ORDER.map((id) => (
                  <th key={id} scope="col" className={id === me.plan.id ? 'col-current' : ''}>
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
                    {row.hint && <div className="muted small">{row.hint}</div>}
                  </th>
                  {ORDER.map((id) => (
                    <td key={id} className={id === me.plan.id ? 'col-current' : ''}>
                      <Cell value={row.values[id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
