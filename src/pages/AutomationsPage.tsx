import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import ActivityLog from '../components/ActivityLog';
import CommentTester from '../components/CommentTester';
import Icon from '../components/Icon';
import RuleForm from '../components/RuleForm';
import RuleList from '../components/RuleList';
import { PageHeader, useSession } from '../components/ui';
import { canUse } from '../plans';
import { navigate } from '../router';
import { TEMPLATES, type Template } from '../templates';
import type { Activity, Media, Rule, RuleInput } from '../types';

export default function AutomationsPage() {
  const { me, reloadMe, showError } = useSession();
  const [rules, setRules] = useState<Rule[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [draft, setDraft] = useState<{ key: string; values: Partial<RuleInput> } | null>(null);
  const [query, setQuery] = useState('');

  const loadRules = useCallback(() => api.rules().then(setRules), []);
  const refreshActivity = useCallback(async () => {
    const [items] = await Promise.all([api.activity(), reloadMe(), loadRules()]);
    setActivity(items);
  }, [loadRules, reloadMe]);

  useEffect(() => {
    loadRules().catch((e) => showError(e.message));
    api.activity().then(setActivity).catch((e) => showError(e.message));
    api
      .media()
      .then(setMedia)
      .catch((e) => setMediaError(e.message))
      .finally(() => setMediaLoading(false));
  }, [loadRules, showError]);

  function toTop() {
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function applyTemplate(t: Template) {
    setEditing(null);
    setDraft({ key: `${t.id}-${Date.now()}`, values: t.draft });
  }

  function duplicate(rule: Rule) {
    setEditing(null);
    setDraft({
      key: `dup-${rule.id}-${Date.now()}`,
      values: {
        name: `${rule.name} (copy)`.slice(0, 80),
        media_id: rule.media_id,
        media_label: rule.media_label,
        media_thumbnail_url: rule.media_thumbnail_url,
        match_type: rule.match_type,
        keywords: rule.keywords.join(', '),
        exclude_keywords: rule.exclude_keywords?.join(', ') ?? '',
        once_per_person: rule.once_per_person ?? false,
        dm_message: rule.dm_message,
        public_reply: rule.public_reply ?? '',
        track_links: rule.track_links ?? true,
      },
    });
    toTop();
  }

  const q = query.trim().toLowerCase();
  // Running automations first, newest at the top; paused and ended ones after
  const now = Date.now();
  const running = (r: Rule) => r.enabled && !(r.active_until && new Date(r.active_until).getTime() <= now);
  const ordered = [...rules].sort(
    (a, b) => Number(running(b)) - Number(running(a)) || b.created_at.localeCompare(a.created_at),
  );
  const shown = q
    ? ordered.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.keywords.some((k) => k.includes(q)) ||
          r.dm_message.toLowerCase().includes(q),
      )
    : ordered;
  const limit = me.usage.max_automations;

  return (
    <>
      <PageHeader
        title="Automations"
        lead={
          limit === null
            ? `${rules.length} automation${rules.length === 1 ? '' : 's'}. Your plan has no limit.`
            : `${rules.length} of ${limit} automation${limit === 1 ? '' : 's'} on your ${me.plan.name} plan.`
        }
        actions={
          <button
            className="btn btn-primary"
            onClick={() => {
              setEditing(null);
              setDraft(null);
              toTop();
            }}
          >
            <Icon name="plus" size={16} /> New automation
          </button>
        }
      />

      <div className="layout">
        <section className="panel">
          {!editing && (
            <div className="templates" aria-label="Start from a template">
              <div className="templates-head small">Start from a template</div>
              <div className="template-row">
                {TEMPLATES.map((t) => (
                  <button key={t.id} type="button" className="template" onClick={() => applyTemplate(t)} title={t.description}>
                    <span className="template-emoji" aria-hidden="true">
                      {t.emoji}
                    </span>
                    <span>{t.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <RuleForm
            key={editing?.id ?? draft?.key ?? 'new'}
            media={media}
            mediaLoading={mediaLoading}
            mediaError={mediaError}
            editing={editing}
            draft={draft?.values}
            plan={me.plan.id}
            emojiKeywords={me.features?.emoji_keywords ?? false}
            onUpgrade={() => navigate('/app/billing')}
            onSaved={async () => {
              setEditing(null);
              setDraft(null);
              await Promise.all([loadRules(), reloadMe()]);
            }}
            onCancel={() => setEditing(null)}
          />
        </section>

        <div className="stack">
          <section className="panel">
            <div className="row-between list-head">
              <h2>Your automations</h2>
              {rules.length > 3 && (
                <label className="search">
                  <Icon name="search" size={16} />
                  <input
                    aria-label="Search automations"
                    placeholder="Search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )}
            </div>
            <RuleList
              rules={shown}
              showClicks={canUse(me.plan.id, 'click_analytics')}
              onEdit={(rule) => {
                setDraft(null);
                setEditing(rule);
                toTop();
              }}
              onDuplicate={duplicate}
              onChanged={async () => {
                await Promise.all([loadRules(), reloadMe()]);
              }}
              onError={showError}
            />
            {q && shown.length === 0 && <p className="empty">No automation matches “{query}”.</p>}
          </section>

          <section className="panel">
            <CommentTester media={media} />
          </section>

          <section className="panel">
            <ActivityLog
              items={activity}
              onRefresh={refreshActivity}
              csvExport={me.features?.csv_export ?? false}
              plan={me.plan.id}
              onUpgrade={() => navigate('/app/billing')}
            />
          </section>
        </div>
      </div>
    </>
  );
}
