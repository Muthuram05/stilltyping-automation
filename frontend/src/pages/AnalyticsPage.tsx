import { useEffect, useState } from 'react';
import { api } from '../api';
import { DailyChart, HourChart, PageHeader, percent, UpgradeNote, useSession } from '../components/ui';
import type { Analytics } from '../types';

const RANGES = [7, 30, 90] as const;

export default function AnalyticsPage() {
  const { showError } = useSession();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [data, setData] = useState<Analytics | null>(null);

  useEffect(() => {
    setData(null);
    api.analytics(days).then(setData).catch((e) => showError(e.message));
  }, [days, showError]);

  const clicks = data?.clicks_available ?? false;
  const t = data?.totals;
  const busiest = data ? data.by_hour.indexOf(Math.max(...data.by_hour)) : -1;
  const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? 'am' : 'pm'}`;

  return (
    <>
      <PageHeader
        title="Analytics"
        lead="How many people your automations reached, and what they did next."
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

      <section className="kpis panel" aria-label="Totals">
        <div className="kpi">
          <div className="kpi-label">DMs sent</div>
          <div className="kpi-value">{t ? t.sent.toLocaleString() : '–'}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Link clicks</div>
          {clicks ? (
            <div className="kpi-value">{t ? t.clicked.toLocaleString() : '–'}</div>
          ) : (
            <UpgradeNote feature="click_analytics">Clicks are counted on Pro.</UpgradeNote>
          )}
        </div>
        <div className="kpi">
          <div className="kpi-label">Click rate</div>
          {clicks ? (
            <>
              <div className="kpi-value">{t ? percent(t.click_rate) : '–'}</div>
              <div className="kpi-sub">of {t?.dms_with_links.toLocaleString() ?? 0} DMs with a link</div>
            </>
          ) : (
            <div className="kpi-value muted">–</div>
          )}
        </div>
        <div className="kpi">
          <div className="kpi-label">Not sent</div>
          <div className="kpi-value">{t ? (t.failed + t.skipped).toLocaleString() : '–'}</div>
          <div className="kpi-sub">{t ? `${t.failed} failed, ${t.skipped} skipped` : ''}</div>
        </div>
      </section>

      <section className="panel">
        <h2>DMs per day</h2>
        {data ? <DailyChart days={data.days} showClicks={clicks} /> : <div className="skeleton chart-skeleton" />}
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>By automation</h2>
          {data && data.by_rule.length > 0 ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Automation</th>
                    <th scope="col" className="num">
                      Sent
                    </th>
                    <th scope="col" className="num">
                      Clicked
                    </th>
                    <th scope="col" className="num">
                      Click rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_rule.map((r) => (
                    <tr key={r.rule_id}>
                      <td>{r.name}</td>
                      <td className="num">{r.sent.toLocaleString()}</td>
                      <td className="num">{clicks ? r.clicked.toLocaleString() : '–'}</td>
                      <td className="num">
                        {clicks ? (
                          <span className="rate">
                            <span className="rate-bar" style={{ width: `${Math.min(100, r.click_rate * 100)}%` }} />
                            {percent(r.click_rate)}
                          </span>
                        ) : (
                          '–'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">No DMs in this period yet.</p>
          )}
          {!clicks && <UpgradeNote feature="click_analytics">See which automation gets clicked most on Pro.</UpgradeNote>}
        </section>

        <div className="stack">
          <section className="panel">
            <h2>When people comment</h2>
            {data && data.by_hour.some(Boolean) ? (
              <>
                <p className="muted small">
                  Busiest around <strong>{hourLabel(busiest)}</strong>, Indian time. Posting an hour or two before helps your
                  reel catch that wave.
                </p>
                <HourChart hours={data.by_hour} />
              </>
            ) : (
              <p className="empty">Comment times appear here after your first DMs.</p>
            )}
          </section>
          <section className="panel">
            <h2>Words that triggered DMs</h2>
            {data && data.top_keywords.length > 0 ? (
              <ul className="word-cloud">
                {data.top_keywords.map((k) => (
                  <li key={k.keyword}>
                    <span className="chip">{k.keyword}</span>
                    <span className="muted small">{k.count}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">Your keywords appear here once comments come in.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
