import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import Icon from '../components/Icon';
import { DailyChart, Meter, PageHeader, percent, useSession } from '../components/ui';
import { daysUntil, timeAgo } from '../format';
import { formatInr, PLAN_NAMES } from '../plans';
import { Link } from '../router';
import type { AdminChannel, AdminFlag, AdminFlags, AdminReport, PlanId } from '../types';

const RANGES = [7, 30, 90] as const;
const TOKEN_WARNING_DAYS = 10;
const PILL: Record<string, string> = { sent: 'Sent', failed: 'Failed', skipped: 'Skipped' };
const FLAGSMITH_APP = 'https://app.flagsmith.com';
const SCOPE: Record<AdminFlag['scope'], string> = {
  environment: 'Whole service',
  account: 'Per Instagram account',
  commenter: 'Per commenter',
};
const MODE: Record<AdminFlags['mode'], string> = {
  local: 'Connected · evaluated in the app from a copy refreshed every 15 seconds',
  remote: 'Connected · evaluated by the Flagsmith API',
  off: 'Not connected · every flag uses its default',
};

function flagState(f: AdminFlag): { label: string; tone: 'sent' | 'failed' | 'skipped' } {
  if (!f.in_flagsmith) return { label: 'Default', tone: 'skipped' };
  if (f.kind === 'experiment') return { label: f.enabled ? 'Running' : 'Off', tone: f.enabled ? 'sent' : 'skipped' };
  return f.enabled ? { label: 'On', tone: f.name === 'pause_all_dms' ? 'failed' : 'sent' } : { label: 'Off', tone: 'skipped' };
}

function FlagsPanels({ flags }: { flags: AdminFlags | null }) {
  const variants = flags?.experiment.variants ?? [];
  const best = variants.length > 1 ? variants.reduce((a, b) => (b.click_rate > a.click_rate ? b : a)) : null;
  return (
    <div className="grid-2">
      <section className="panel" aria-label="Feature flags">
        <div className="panel-head">
          <h2>
            <Icon name="flag" size={18} /> Feature flags
          </h2>
          <a className="btn btn-ghost btn-sm" href={FLAGSMITH_APP} target="_blank" rel="noreferrer">
            Open Flagsmith
          </a>
        </div>
        {flags ? (
          <>
            <p className={`small ${flags.connected ? 'muted' : 'error'}`}>{MODE[flags.mode]}</p>
            <ul className="flag-list">
              {flags.flags.map((f) => {
                const state = flagState(f);
                return (
                  <li key={f.name}>
                    <div>
                      <div>
                        <strong>{f.title}</strong> <code>{f.name}</code>
                      </div>
                      <div className="muted small">
                        {f.description} {SCOPE[f.scope]}.
                      </div>
                      {f.kind === 'value' && f.enabled && f.value && <div className="small">“{f.value}”</div>}
                    </div>
                    <span className={`pill pill-${state.tone}`}>{state.label}</span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="empty">Loading…</p>
        )}
      </section>

      <section className="panel" aria-label="DM footer experiment">
        <h2>DM footer experiment</h2>
        <p className="muted small">
          Free-plan DMs end with a StillTyping footer. Flagsmith splits commenters between footer copies (
          <code>dm_footer_copy</code>); a click on the footer link counts as a conversion.
        </p>
        {variants.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Footer copy</th>
                  <th className="num">DMs</th>
                  <th className="num">Clicked</th>
                  <th className="num">Click rate</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => (
                  <tr key={v.variant}>
                    <td>
                      <div>“{v.text}”</div>
                      <div className="muted small">
                        {v.variant === 'control' ? 'Control' : `Variant ${v.variant}`} · {v.people.toLocaleString()}{' '}
                        {v.people === 1 ? 'person' : 'people'}
                        {best && best.variant === v.variant && best.click_rate > 0 && ' · leading'}
                      </div>
                    </td>
                    <td className="num">{v.dms.toLocaleString()}</td>
                    <td className="num">{v.clicked.toLocaleString()}</td>
                    <td className="num">{percent(v.click_rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">
            {flags
              ? `No Free-plan DMs in the last ${flags.experiment.range_days} days. Paid plans send DMs without the footer.`
              : 'Loading…'}
          </p>
        )}
      </section>
    </div>
  );
}

function channelStatus(c: AdminChannel): { label: string; tone: 'sent' | 'failed' | 'skipped' } {
  if (!c.webhook_subscribed) return { label: 'Webhook off', tone: 'failed' };
  if (c.token_expires_at && daysUntil(c.token_expires_at) < TOKEN_WARNING_DAYS) return { label: 'Token expiring', tone: 'skipped' };
  return { label: 'Live', tone: 'sent' };
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function SuperAdminPage() {
  const { showError } = useSession();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [data, setData] = useState<AdminReport | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [flags, setFlags] = useState<AdminFlags | null>(null);

  useEffect(() => {
    setData(null);
    api
      .adminReport(days)
      .then(setData)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 403) setDenied(e.message);
        else showError(e.message);
      });
  }, [days, showError]);

  useEffect(() => {
    setFlags(null);
    api
      .adminFlags(days)
      .then(setFlags)
      .catch(() => setFlags(null));
  }, [days]);

  if (denied) {
    return (
      <>
        <PageHeader title="Super admin" />
        <section className="panel admin-denied">
          <Icon name="lock" size={22} />
          <p>{denied}</p>
          <Link to="/" className="btn btn-ghost btn-sm">
            Back to Overview
          </Link>
        </section>
      </>
    );
  }

  const t = data?.totals;
  const mix = t
    ? (Object.entries(t.plan_mix) as [PlanId, number][]).map(([id, n]) => `${n} ${PLAN_NAMES[id] ?? id}`).join(', ')
    : '';

  return (
    <>
      <PageHeader
        title="Super admin"
        lead="Every connected Instagram account, in one report."
        actions={
          <div className="segmented" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button key={r} aria-pressed={days === r} onClick={() => setDays(r)}>
                {r} days
              </button>
            ))}
          </div>
        }
      />

      <section className="kpis kpis-8 panel" aria-label="All channels">
        <div className="kpi">
          <div className="kpi-label">Connected channels</div>
          <div className="kpi-value">{t ? t.channels : '–'}</div>
          <div className="kpi-sub">{t ? `${t.active_automations} automations running` : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">DMs this month</div>
          <div className="kpi-value">{t ? t.dms_this_month.toLocaleString() : '–'}</div>
          <div className="kpi-sub">{t ? `${t.dms_all_time.toLocaleString()} all time` : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">DMs, last {days} days</div>
          <div className="kpi-value">{t ? t.dms_in_range.toLocaleString() : '–'}</div>
          <div className="kpi-sub">{t ? `${t.failed_in_range} failed, ${t.skipped_in_range} skipped` : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Link clicks</div>
          <div className="kpi-value">{t ? t.clicks_in_range.toLocaleString() : '–'}</div>
          <div className="kpi-sub">{t ? `${percent(t.click_rate)} of DMs with a link` : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">People reached</div>
          <div className="kpi-value">{t ? t.people_reached.toLocaleString() : '–'}</div>
          <div className="kpi-sub">got a DM in the last {days} days</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Monthly revenue</div>
          <div className="kpi-value">{t ? formatInr(t.mrr_inr) : '–'}</div>
          <div className="kpi-sub">yearly plans counted per month</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Plans</div>
          <div className="kpi-value kpi-value-sm">{mix || '–'}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Needs attention</div>
          <div className="kpi-value">{data ? data.attention.length : '–'}</div>
          <div className="kpi-sub">{data && data.attention.length === 0 ? 'All channels healthy' : ''}</div>
        </div>
      </section>

      <section className="panel">
        <h2>DMs per day, all channels</h2>
        {data ? <DailyChart days={data.days} showClicks /> : <div className="skeleton chart-skeleton" />}
      </section>

      <section className="panel">
        <div className="row-between">
          <h2>Channels</h2>
          {data && <span className="muted small">Busiest first, by DMs in the last {days} days</span>}
        </div>
        {data && data.channels.length > 0 ? (
          <div className="table-wrap">
            <table className="table admin-table">
              <thead>
                <tr>
                  <th scope="col">Channel</th>
                  <th scope="col">Plan</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">
                    Automations
                  </th>
                  <th scope="col">DMs this month</th>
                  <th scope="col" className="num">
                    DMs, {days} days
                  </th>
                  <th scope="col" className="num">
                    Click rate
                  </th>
                  <th scope="col" className="num">
                    People
                  </th>
                  <th scope="col">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {data.channels.map((c) => {
                  const status = channelStatus(c);
                  return (
                    <tr key={c.ig_user_id}>
                      <td>
                        <a
                          href={`https://instagram.com/${c.username}`}
                          target="_blank"
                          rel="noreferrer"
                          className="person admin-channel"
                        >
                          {c.profile_picture_url ? (
                            <img className="avatar avatar-sm" src={c.profile_picture_url} alt="" />
                          ) : (
                            <span className="avatar avatar-fallback avatar-sm">{c.username.slice(0, 1).toUpperCase()}</span>
                          )}
                          <span>
                            <span className="admin-handle">@{c.username}</span>
                            <span className="muted small admin-sub">
                              {c.name ? `${c.name}, ` : ''}since {shortDate(c.connected_at)}
                            </span>
                          </span>
                        </a>
                      </td>
                      <td>
                        <span className={`plan-pill plan-pill-${c.plan}`}>{c.plan_name}</span>
                        <div className="muted small">
                          {formatInr(c.mrr_inr)}/mo{c.billing_interval === 'yearly' ? ', yearly' : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`pill pill-${status.tone}`} title={c.webhook_error ?? undefined}>
                          {status.label}
                        </span>
                      </td>
                      <td className="num">
                        {c.automations_active}
                        <span className="muted"> / {c.automations_total}</span>
                      </td>
                      <td className="admin-usage">
                        <Meter
                          value={c.dms_this_month}
                          max={c.monthly_dm_limit}
                          label={`@${c.username} DMs used this month`}
                        />
                        <span className="small">
                          {c.dms_this_month.toLocaleString()}
                          <span className="muted"> / {c.monthly_dm_limit.toLocaleString()}</span>
                        </span>
                      </td>
                      <td className="num">{c.dms_in_range.toLocaleString()}</td>
                      <td className="num">{c.dms_with_links ? percent(c.click_rate) : '–'}</td>
                      <td className="num">{c.people_reached.toLocaleString()}</td>
                      <td className="small muted">
                        {c.last_activity_at ? (
                          <time dateTime={c.last_activity_at} title={new Date(c.last_activity_at).toLocaleString()}>
                            {timeAgo(c.last_activity_at)}
                          </time>
                        ) : (
                          'No comments yet'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : data ? (
          <p className="empty">No Instagram accounts are connected yet.</p>
        ) : (
          <div className="skeleton chart-skeleton" />
        )}
      </section>

      <FlagsPanels flags={flags} />

      <div className="grid-2">
        <section className="panel">
          <h2>Latest activity, all channels</h2>
          {data && data.recent.length > 0 ? (
            <ul className="activity">
              {data.recent.map((a) => (
                <li key={a.id} className="act">
                  <span className={`pill pill-${a.status}`}>{PILL[a.status] ?? a.status}</span>
                  <div className="act-body">
                    <div>
                      <strong>@{a.username ?? 'unknown'}</strong> commented “{a.comment_text}”
                      {a.rule_name && <span className="muted"> → {a.rule_name}</span>}
                    </div>
                    <div className="muted small">on @{a.channel}</div>
                    {a.error && <div className="error small">{a.error}</div>}
                  </div>
                  <time className="muted small" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()}>
                    {timeAgo(a.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">{data ? 'No comments on any channel yet.' : 'Loading…'}</p>
          )}
        </section>

        <section className="panel">
          <h2>Needs attention</h2>
          {data && data.attention.length > 0 ? (
            <ul className="attention-list">
              {data.attention.map((a, i) => (
                <li key={`${a.channel}-${a.kind}-${i}`} className={`attention-${a.kind}`}>
                  <Icon name={a.kind === 'usage' ? 'chart' : a.kind === 'token' ? 'lock' : 'x'} size={16} />
                  <span>{a.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">{data ? 'Nothing needs attention.' : 'Loading…'}</p>
          )}
        </section>
      </div>
    </>
  );
}
