import { useEffect, useState } from 'react';
import { api } from '../api';
import { timeAgo } from '../format';
import { canUse } from '../plans';
import type { Activity, PlanId } from '../types';

const AUTO_REFRESH_MS = 15_000;

interface Props {
  items: Activity[];
  onRefresh: () => Promise<void>;
  csvExport?: boolean;
  plan?: PlanId;
  onUpgrade?: () => void;
}

const PILL: Record<Activity['status'], string> = { sent: 'Sent', failed: 'Failed', skipped: 'Skipped' };

export default function ActivityLog({ items, onRefresh, csvExport = false, plan = 'free', onUpgrade }: Props) {
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } catch {
      // keep showing the last list; the next refresh will try again
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') onRefresh().catch(() => {});
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [onRefresh]);

  return (
    <div>
      <div className="row-between">
        <h2>Recent activity</h2>
        <div className="actions">
          {csvExport ? (
            <a className="btn btn-ghost btn-sm" href={api.activityCsvUrl} download>
              Export CSV
            </a>
          ) : (
            !canUse(plan, 'csv_export') &&
            onUpgrade && (
              <button className="btn btn-ghost btn-sm" onClick={onUpgrade} title="CSV export is on the Business plan">
                Export CSV 🔒
              </button>
            )
          )}
          <button className="btn btn-ghost btn-sm" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="empty">No DMs yet. When someone comments one of your keywords, it shows up here.</p>
      ) : (
        <ul className="activity">
          {items.map((a) => (
            <li key={a.id} className="act">
              <span className={`pill pill-${a.status}`}>{PILL[a.status] ?? a.status}</span>
              <div className="act-body">
                <div>
                  <strong>@{a.username ?? 'unknown'}</strong> commented “{a.comment_text}”
                  {a.rule_name && <span className="muted"> → {a.rule_name}</span>}
                </div>
                {a.error && <div className="error small">{a.error}</div>}
              </div>
              <time className="muted small" dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()}>
                {timeAgo(a.created_at)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
