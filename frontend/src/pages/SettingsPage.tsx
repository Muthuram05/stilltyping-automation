import { useState } from 'react';
import { api } from '../api';
import { PageHeader, useSession } from '../components/ui';
import { daysUntil } from '../format';

export default function SettingsPage({ onLoggedOut }: { onLoggedOut: () => void }) {
  const { me, setMe, showError } = useSession();
  const [resubscribing, setResubscribing] = useState(false);
  const expiresIn = daysUntil(me.token_expires_at);

  async function resubscribe() {
    setResubscribing(true);
    try {
      setMe(await api.resubscribe());
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setResubscribing(false);
    }
  }

  async function deleteAccount() {
    const ok = window.confirm(
      'Delete your account and all automations? Auto-DMs stop immediately. This cannot be undone.',
    );
    if (!ok) return;
    await api.deleteAccount();
    onLoggedOut();
  }

  return (
    <>
      <PageHeader title="Settings" lead="Your Instagram connection and account." />

      <section className="panel settings-section">
        <h2>Instagram account</h2>
        <div className="account-row">
          {me.profile_picture_url ? (
            <img className="avatar avatar-lg" src={me.profile_picture_url} alt="" />
          ) : (
            <span className="avatar avatar-fallback avatar-lg">{me.username.slice(0, 1).toUpperCase()}</span>
          )}
          <div>
            <div className="strong">@{me.username}</div>
            {me.name && <div className="muted small">{me.name}</div>}
          </div>
        </div>
        <dl className="facts">
          <div>
            <dt>Comment events</dt>
            <dd>
              {me.webhook_subscribed ? (
                <span className="pill pill-sent">On</span>
              ) : (
                <>
                  <span className="pill pill-failed">Off</span>{' '}
                  <button className="btn btn-sm btn-primary" onClick={resubscribe} disabled={resubscribing}>
                    {resubscribing ? 'Enabling…' : 'Enable now'}
                  </button>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Connection</dt>
            <dd>
              {expiresIn > 3650 ? 'Does not expire' : expiresIn < 0 ? 'Expired' : `Renew within ${expiresIn} days`}{' '}
              <a className="small" href="/auth/instagram">
                Reconnect
              </a>
            </dd>
          </div>
          <div>
            <dt>Plan</dt>
            <dd>{me.plan.name}</dd>
          </div>
        </dl>
      </section>

      <section className="panel settings-section">
        <h2>Legal</h2>
        <p className="small">
          <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a> ·{' '}
          <a href="/deletion">How to delete your data</a>
        </p>
      </section>

      <section className="panel settings-section danger-zone">
        <h2>Delete account</h2>
        <p className="muted small">
          Removes your automations, activity and contacts from StillTyping, and stops all DMs straight away.
        </p>
        <button className="btn btn-danger" onClick={deleteAccount}>
          Delete my account &amp; data
        </button>
      </section>
    </>
  );
}
