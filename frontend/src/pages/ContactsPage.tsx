import { useEffect, useState } from 'react';
import { api } from '../api';
import Icon from '../components/Icon';
import { PageHeader, UpgradeNote, useSession } from '../components/ui';
import { timeAgo } from '../format';
import { canUse } from '../plans';
import { Link } from '../router';
import type { Contact } from '../types';

export default function ContactsPage() {
  const { me, showError } = useSession();
  const [query, setQuery] = useState('');
  const [data, setData] = useState<{ total: number; contacts: Contact[] } | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      api.contacts(query.trim()).then(setData).catch((e) => showError(e.message));
    }, query ? 250 : 0);
    return () => window.clearTimeout(id);
  }, [query, showError]);

  const exportable = canUse(me.plan.id, 'csv_export');
  const clicks = canUse(me.plan.id, 'click_analytics');

  return (
    <>
      <PageHeader
        title="Contacts"
        lead="Everyone who commented one of your keywords, newest first."
        actions={
          exportable ? (
            <a className="btn btn-ghost" href={api.contactsCsvUrl} download>
              <Icon name="download" size={16} /> Export CSV
            </a>
          ) : (
            <Link className="btn btn-ghost" to="/app/billing" title="CSV export is on the Business plan">
              <Icon name="lock" size={16} /> Export CSV
            </Link>
          )
        }
      />

      <section className="panel">
        <div className="row-between list-head">
          <label className="search search-wide">
            <Icon name="search" size={16} />
            <input
              aria-label="Search contacts"
              placeholder="Search by @username"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <span className="muted small">
            {data ? `${data.total.toLocaleString()} ${data.total === 1 ? 'person' : 'people'}` : 'Loading…'}
          </span>
        </div>

        {data && data.contacts.length === 0 ? (
          <p className="empty">
            {query
              ? `Nobody matches “${query}”.`
              : 'Nobody yet. When someone comments one of your keywords, they show up here.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Automations</th>
                  <th scope="col" className="num">
                    Comments
                  </th>
                  <th scope="col" className="num">
                    DMs
                  </th>
                  <th scope="col">Clicked</th>
                  <th scope="col">Last comment</th>
                </tr>
              </thead>
              <tbody>
                {data?.contacts.map((c) => (
                  <tr key={c.username}>
                    <td>
                      <a href={`https://instagram.com/${c.username}`} target="_blank" rel="noreferrer" className="person">
                        <span className="avatar avatar-fallback avatar-sm">{c.username.slice(0, 1).toUpperCase()}</span>
                        @{c.username}
                      </a>
                    </td>
                    <td className="small">{c.automations.join(', ') || '–'}</td>
                    <td className="num">{c.comments}</td>
                    <td className="num">{c.dms}</td>
                    <td>
                      {c.clicked === null ? (
                        <span className="muted">–</span>
                      ) : c.clicked ? (
                        <span className="pill pill-sent">Clicked</span>
                      ) : (
                        <span className="muted small">Not yet</span>
                      )}
                    </td>
                    <td className="small muted">
                      <time dateTime={c.last_seen} title={new Date(c.last_seen).toLocaleString()}>
                        {timeAgo(c.last_seen)}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!clicks && <UpgradeNote feature="click_analytics">See who clicked your link on Pro.</UpgradeNote>}
      </section>
    </>
  );
}
