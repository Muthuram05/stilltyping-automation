import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { daysUntil } from '../format';
import { Link } from '../router';
import type { Me } from '../types';
import Icon, { type IconName } from './Icon';
import { Meter } from './ui';

export const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Overview', icon: 'home' },
  { to: '/app/automations', label: 'Automations', icon: 'bolt' },
  { to: '/app/analytics', label: 'Analytics', icon: 'chart' },
  { to: '/app/contacts', label: 'Contacts', icon: 'users' },
  { to: '/app/billing', label: 'Plans & billing', icon: 'card' },
  { to: '/app/settings', label: 'Settings', icon: 'gear' },
];

// Only StillTyping staff see this one (Me.is_super_admin)
export const ADMIN_NAV = { to: '/superadmin', label: 'Super admin', icon: 'shield' as IconName };

export function isSuperAdminPath(path: string): boolean {
  return path === '/superadmin' || path === '/super-admin' || path.startsWith('/superadmin/');
}

export function activeNav(path: string): string {
  if (path === '/' || path === '/app' || path === '/app/') return '/';
  if (isSuperAdminPath(path)) return ADMIN_NAV.to;
  return NAV.find((n) => n.to !== '/' && path.startsWith(n.to))?.to ?? '/';
}

interface Props {
  me: Me;
  path: string;
  error: string | null;
  onDismissError: () => void;
  onResubscribe: () => Promise<void>;
  onLogout: () => Promise<void>;
  children: ReactNode;
}

export default function AppShell({ me, path, error, onDismissError, onResubscribe, onLogout, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [resubscribing, setResubscribing] = useState(false);
  const current = activeNav(path);
  const daysLeft = daysUntil(me.token_expires_at);
  const { usage, plan } = me;
  const nav = me.is_super_admin ? [...NAV, ADMIN_NAV] : NAV;

  async function resubscribe() {
    setResubscribing(true);
    try {
      await onResubscribe();
    } finally {
      setResubscribing(false);
    }
  }

  return (
    <div className="shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-top">
          <Link to="/" className="sidebar-brand" onClick={() => setMenuOpen(false)}>
            <img src="/favicon.svg" alt="" width={30} height={30} />
            <span>StillTyping</span>
          </Link>
          <button
            className="menu-toggle"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Icon name={menuOpen ? 'x' : 'menu'} size={20} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main">
          {nav.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`nav-item ${current === item.to ? 'nav-active' : ''}`}
              aria-current={current === item.to ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="sidebar-plan" aria-label="Your plan">
          <div className="row-between">
            <span className="sidebar-plan-name">{plan.name} plan</span>
            <Link to="/app/billing" className="sidebar-plan-link" onClick={() => setMenuOpen(false)}>
              {plan.id === 'business' ? 'Manage' : 'Upgrade'}
            </Link>
          </div>
          <Meter value={usage.dms_this_month} max={usage.monthly_dm_limit} label="DMs used this month" />
          <div className="sidebar-plan-usage">
            {usage.dms_this_month.toLocaleString()} / {usage.monthly_dm_limit.toLocaleString()} DMs this month
          </div>
        </div>

        <div className="sidebar-account">
          {me.profile_picture_url ? (
            <img className="avatar" src={me.profile_picture_url} alt="" />
          ) : (
            <span className="avatar avatar-fallback">{me.username.slice(0, 1).toUpperCase()}</span>
          )}
          <span className="username">@{me.username}</span>
          <button className="icon-button" onClick={onLogout} aria-label="Log out" title="Log out">
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      <div className="main">
        {me.notice && (
          <div className="banner banner-notice" role="status">
            <Icon name="bell" size={16} />
            <span>{me.notice}</span>
          </div>
        )}
        {!me.webhook_subscribed && (
          <div className="banner banner-warning" role="alert">
            <span>
              Comment events aren't enabled for your account yet, so no DMs will be sent.
              {me.webhook_error && <span className="muted"> ({me.webhook_error})</span>}
            </span>
            <button className="btn btn-sm btn-primary" onClick={resubscribe} disabled={resubscribing}>
              {resubscribing ? 'Enabling…' : 'Enable now'}
            </button>
          </div>
        )}
        {daysLeft <= 7 && (
          <div className="banner banner-warning" role="alert">
            <span>
              {daysLeft < 0
                ? 'Your Instagram connection has expired. Log in again to keep sending DMs.'
                : `Your Instagram connection expires in ${daysLeft} day(s). Log in again to renew it.`}
            </span>
            <a className="btn btn-sm btn-primary" href="/auth/instagram">
              Reconnect
            </a>
          </div>
        )}
        {usage.dms_this_month >= usage.monthly_dm_limit && (
          <div className="banner banner-error" role="alert">
            <span>
              You've used all {usage.monthly_dm_limit.toLocaleString()} DMs on {plan.name} this month, so new comments are
              being skipped.
            </span>
            <Link className="btn btn-sm btn-primary" to="/app/billing">
              See plans
            </Link>
          </div>
        )}
        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            <button className="banner-close" aria-label="Dismiss" onClick={onDismissError}>
              ×
            </button>
          </div>
        )}
        <div className="page">{children}</div>
        <footer className="footer">
          <a href="/home">Home page</a>
          <a href="/privacy">Privacy policy</a>
          <a href="/terms">Terms of service</a>
        </footer>
      </div>
    </div>
  );
}

export async function logoutAndForget(onLoggedOut: () => void) {
  await api.logout();
  onLoggedOut();
}
