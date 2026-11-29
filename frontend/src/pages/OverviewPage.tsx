import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import ActivityLog from '../components/ActivityLog';
import Icon from '../components/Icon';
import { DailyChart, Meter, PageHeader, percent, UpgradeNote, useSession } from '../components/ui';
import { canUse } from '../plans';
import { Link, navigate } from '../router';
import type { Activity, Analytics, Rule } from '../types';

export default function OverviewPage() {
  const { me, reloadMe, showError } = useSession();
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [contacts, setContacts] = useState<number | null>(null);

  useEffect(() => {
    api.analytics(14).then(setAnalytics).catch((e) => showError(e.message));
    api.activity().then(setActivity).catch((e) => showError(e.message));
    api.rules().then(setRules).catch((e) => showError(e.message));
    api
      .contacts()
      .then((c) => setContacts(c.total))
      .catch(() => setContacts(null));
  }, [showError]);

  const refresh = useCallback(async () => {
    const [items, fresh, list] = await Promise.all([api.activity(), api.analytics(14), api.rules(), reloadMe()]);
    setActivity(items);
    setAnalytics(fresh);
    setRules(list);
  }, [reloadMe]);

  const clicks = canUse(me.plan.id, 'click_analytics');
  const active = rules?.filter((r) => r.enabled).length ?? 0;
  const name = me.name?.split(' ')[0] || `@${me.username}`;

  const steps = [
    { done: true, label: 'Connect your Instagram account' },
    { done: me.webhook_subscribed, label: 'Turn on comment events', to: '/app/settings' },
    { done: (rules?.length ?? 0) > 0, label: 'Create your first automation', to: '/app/automations' },
    { done: me.stats.total_sent > 0, label: 'Send your first DM: ask a friend to comment your keyword', to: '/app/automations' },
  ];
  const checklistDone = steps.every((s) => s.done);

  return (
    <>
      <PageHeader
        title={`Welcome back, ${name}`}
        lead="What your reels did in the last 14 days."
        actions={
          <Link className="btn btn-primary" to="/app/automations">
            <Icon name="plus" size={16} /> New automation
          </Link>
        }
      />

      <section className="kpis panel" aria-label="Stats">
        <div className="kpi">
          <div className="kpi-label">DMs this month</div>
          <div className="kpi-value">
            {me.usage.dms_this_month.toLocaleString()}
            <span className="kpi-of"> / {me.usage.monthly_dm_limit.toLocaleString()}</span>
          </div>
          <Meter value={me.usage.dms_this_month} max={me.usage.monthly_dm_limit} label="DMs used this month" />
        </div>
        <div className="kpi">
          <div className="kpi-label">DMs sent (all time)</div>
          <div className="kpi-value">{me.stats.total_sent.toLocaleString()}</div>
          <div className="kpi-sub">
            {me.stats.sent_7d.toLocaleString()} in the last 7 days
            {me.stats.failed_7d > 0 && <span className="text-bad"> · {me.stats.failed_7d} failed</span>}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Link clicks (14 days)</div>
          {clicks ? (
            <>
              <div className="kpi-value">{(analytics?.totals.clicked ?? 0).toLocaleString()}</div>
              <div className="kpi-sub">{percent(analytics?.totals.click_rate ?? 0)} of DMs with a link</div>
            </>
          ) : (
            <UpgradeNote feature="click_analytics">Clicks are counted on Pro.</UpgradeNote>
          )}
        </div>
        <div className="kpi">
          <div className="kpi-label">Active automations</div>
          <div className="kpi-value">
            {active}
            {me.usage.max_automations !== null && <span className="kpi-of"> / {me.usage.max_automations}</span>}
          </div>
          <div className="kpi-sub">
            {contacts === null ? '' : `${contacts.toLocaleString()} ${contacts === 1 ? 'person' : 'people'} reached`}
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <div className="row-between">
            <h2>DMs per day</h2>
            <Link to="/app/analytics" className="small">
              Open analytics
            </Link>
          </div>
          {analytics ? <DailyChart days={analytics.days} showClicks={clicks} /> : <div className="skeleton chart-skeleton" />}
        </section>

        {checklistDone ? (
          <section className="panel">
            <h2>Top automations</h2>
            {analytics && analytics.by_rule.length > 0 ? (
              <ol className="leaderboard">
                {analytics.by_rule.slice(0, 5).map((r) => (
                  <li key={r.rule_id}>
                    <span className="leader-name">{r.name}</span>
                    <span className="leader-stat">
                      {r.sent} sent{clicks && ` · ${percent(r.click_rate)} clicked`}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="empty">No DMs in the last 14 days yet.</p>
            )}
          </section>
        ) : (
          <section className="panel" aria-label="Getting started">
            <h2>Getting started</h2>
            <ol className="checklist">
              {steps.map((s) => (
                <li key={s.label} className={s.done ? 'done' : ''}>
                  <span className="check-mark" aria-hidden="true">
                    {s.done && <Icon name="check" size={14} />}
                  </span>
                  {s.done || !s.to ? (
                    <span>
                      {s.label}
                      <span className="visually-hidden">{s.done ? ' (done)' : ''}</span>
                    </span>
                  ) : (
                    <Link to={s.to}>{s.label}</Link>
                  )}
                </li>
              ))}
            </ol>
            {me.plan.id === 'free' && (
              <p className="muted small">
                On Free, DMs end with a short StillTyping footer. <Link to="/app/billing">Remove it with Pro</Link>.
              </p>
            )}
          </section>
        )}
      </div>

      <section className="panel">
        <ActivityLog
          items={activity}
          onRefresh={refresh}
          csvExport={me.features?.csv_export ?? false}
          plan={me.plan.id}
          onUpgrade={() => navigate('/app/billing')}
        />
      </section>
    </>
  );
}
