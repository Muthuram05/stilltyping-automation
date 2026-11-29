import { createContext, useContext, type ReactNode } from 'react';
import { PLAN_NAMES, UNLOCKED_ON, type Feature } from '../plans';
import { Link } from '../router';
import type { DayCounts, Me } from '../types';
import Icon from './Icon';

export interface Session {
  me: Me;
  reloadMe: () => Promise<void>;
  setMe: (me: Me) => void;
  showError: (message: string) => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession outside the app shell');
  return session;
}

export function PageHeader({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {lead && <p className="page-lead">{lead}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

/** Says which plan unlocks a feature, with a link to the plans page. */
export function UpgradeNote({ feature, children }: { feature: Feature; children?: ReactNode }) {
  return (
    <div className="upgrade-note">
      <Icon name="lock" size={16} />
      <span>
        {children ?? `Available on ${PLAN_NAMES[UNLOCKED_ON[feature]]}.`}{' '}
        <Link to="/app/billing">See plans</Link>
      </span>
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number | null; label: string }) {
  const share = max ? Math.min(1, value / max) : 0;
  const tone = share >= 1 ? 'full' : share >= 0.8 ? 'high' : 'ok';
  return (
    <div
      className={`meter meter-${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max ?? undefined}
      aria-valuenow={value}
    >
      <span style={{ width: max ? `${share * 100}%` : '4%' }} />
    </div>
  );
}

export function percent(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** DMs per day as bars, clicks per day as dots above them. Plain SVG, scales to its container. */
export function DailyChart({ days, showClicks }: { days: DayCounts[]; showClicks: boolean }) {
  const width = 640;
  const height = 200;
  const pad = { top: 12, right: 8, bottom: 26, left: 30 };
  const max = Math.max(4, ...days.map((d) => d.sent + d.failed + d.skipped));
  const top = Math.ceil(max / 4) * 4;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const slot = innerW / days.length;
  const barW = Math.max(3, Math.min(18, slot * 0.62));
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const labelEvery = Math.ceil(days.length / 7);
  const total = days.reduce((n, d) => n + d.sent, 0);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`DMs per day: ${total} sent in ${days.length} days`}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line className="chart-grid" x1={pad.left} x2={width - pad.right} y1={y(top * t)} y2={y(top * t)} />
            <text className="chart-axis" x={pad.left - 6} y={y(top * t) + 4} textAnchor="end">
              {Math.round(top * t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = pad.left + slot * i + (slot - barW) / 2;
          const sentTop = y(d.sent);
          const otherTop = y(d.sent + d.failed + d.skipped);
          return (
            <g key={d.date}>
              <title>{`${shortDate(d.date)}: ${d.sent} sent, ${d.failed} failed, ${d.skipped} skipped${showClicks ? `, ${d.clicked} clicked` : ''}`}</title>
              {d.failed + d.skipped > 0 && (
                <rect className="bar-other" x={x} y={otherTop} width={barW} height={sentTop - otherTop} rx={2} />
              )}
              {d.sent > 0 && <rect className="bar-sent" x={x} y={sentTop} width={barW} height={y(0) - sentTop} rx={2} />}
              {showClicks && d.clicked > 0 && <circle className="dot-click" cx={x + barW / 2} cy={y(d.clicked)} r={3.5} />}
              {i % labelEvery === 0 && (
                <text className="chart-axis" x={x + barW / 2} y={height - 8} textAnchor="middle">
                  {shortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="chart-legend">
        <span>
          <i className="key key-sent" /> Sent
        </span>
        <span>
          <i className="key key-other" /> Failed or skipped
        </span>
        {showClicks && (
          <span>
            <i className="key key-click" /> Clicked
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** Comments by hour of day, Indian time. */
export function HourChart({ hours }: { hours: number[] }) {
  const max = Math.max(1, ...hours);
  const busiest = hours.indexOf(Math.max(...hours));
  const fmt = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;
  return (
    <figure className="hours">
      <div className="hours-bars" role="img" aria-label={`Busiest hour: ${fmt(busiest)}`}>
        {hours.map((n, h) => (
          <span key={h} title={`${fmt(h)}: ${n} comments`} style={{ height: `${Math.max(4, (n / max) * 100)}%` }} className={h === busiest && n ? 'busiest' : ''} />
        ))}
      </div>
      <figcaption className="hours-axis">
        <span>12am</span>
        <span>6am</span>
        <span>12pm</span>
        <span>6pm</span>
        <span>11pm</span>
      </figcaption>
    </figure>
  );
}
