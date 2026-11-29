import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { mediaLabel, mediaThumb, PREVIEW_USERNAME, renderMessage, toLocalInput } from '../format';
import { BRANDING_FOOTER, canUse, PLAN_NAMES, REPLY_VARIATIONS, UNLOCKED_ON } from '../plans';
import type { MatchType, Media, PlanId, Rule, RuleInput } from '../types';
import MediaPicker from './MediaPicker';

const DM_LIMIT = 1000;

interface Props {
  media: Media[];
  mediaLoading: boolean;
  mediaError: string | null;
  editing: Rule | null;
  /** Prefill for a new automation (a template or a duplicate) */
  draft?: Partial<RuleInput> | null;
  plan?: PlanId;
  emojiKeywords?: boolean;
  onUpgrade?: () => void;
  onSaved: (rule: Rule) => void | Promise<void>;
  onCancel: () => void;
}

// active_until is kept as a datetime-local string while editing and sent as ISO
function initialForm(rule: Rule | null, draft?: Partial<RuleInput> | null): RuleInput {
  const base: RuleInput = {
    name: rule?.name ?? '',
    media_id: rule?.media_id ?? null,
    media_label: rule?.media_label ?? null,
    media_thumbnail_url: rule?.media_thumbnail_url ?? null,
    match_type: rule?.match_type ?? 'contains',
    keywords: rule?.keywords.join(', ') ?? '',
    exclude_keywords: rule?.exclude_keywords?.join(', ') ?? '',
    once_per_person: rule?.once_per_person ?? false,
    dm_message: rule?.dm_message ?? '',
    public_reply: rule?.public_reply ?? '',
    track_links: rule?.track_links ?? true,
    active_until: rule?.active_until ? toLocalInput(rule.active_until) : null,
  };
  return rule ? base : { ...base, ...(draft ?? {}) };
}

function Locked({ feature, onUpgrade }: { feature: keyof typeof UNLOCKED_ON; onUpgrade?: () => void }) {
  const plan = PLAN_NAMES[UNLOCKED_ON[feature]];
  return (
    <span className="locked small">
      🔒 {plan} plan{' '}
      {onUpgrade && (
        <button type="button" className="link-button" onClick={onUpgrade}>
          Upgrade
        </button>
      )}
    </span>
  );
}

export default function RuleForm({
  media,
  mediaLoading,
  mediaError,
  editing,
  draft = null,
  plan = 'free',
  emojiKeywords = false,
  onUpgrade,
  onSaved,
  onCancel,
}: Props) {
  const [form, setForm] = useState<RuleInput>(() => initialForm(editing, draft));
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const replies = canUse(plan, 'public_replies');
  const endDates = canUse(plan, 'end_dates');
  const anyTrigger = canUse(plan, 'any_comment_trigger');
  const branded = !canUse(plan, 'remove_branding');
  const maxReplies = REPLY_VARIATIONS[plan];

  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  function pickMedia(m: Media | null) {
    setForm((f) => ({
      ...f,
      media_id: m?.id ?? null,
      media_label: m ? mediaLabel(m) : null,
      media_thumbnail_url: m ? (mediaThumb(m) ?? null) : null,
    }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const keywords = form.keywords.split(',').map((k) => k.trim()).filter(Boolean);
    if (form.match_type !== 'any' && keywords.length === 0) return setError({ text: 'Add at least one keyword.', upgrade: false });
    if (!form.dm_message.trim()) return setError({ text: 'Write the DM you want to send.', upgrade: false });
    const replyLines = form.public_reply.split('\n').filter((l) => l.trim());
    if (replyLines.length > maxReplies) {
      return setError({ text: `Your plan rotates up to ${maxReplies} public replies. Remove some lines.`, upgrade: true });
    }

    const body: RuleInput = {
      ...form,
      public_reply: replies ? form.public_reply : '',
      active_until: endDates && form.active_until ? new Date(form.active_until).toISOString() : null,
    };
    setSaving(true);
    try {
      const saved = editing ? await api.updateRule(editing.id, body) : await api.createRule(body);
      setForm(initialForm(null));
      await onSaved(saved);
    } catch (err) {
      setError({ text: (err as Error).message, upgrade: err instanceof ApiError && err.status === 402 });
    } finally {
      setSaving(false);
    }
  }

  const keywordsHidden = form.match_type === 'any';

  return (
    <form onSubmit={submit} aria-label={editing ? 'Edit automation' : 'New automation'}>
      <h2>{editing ? 'Edit automation' : 'New automation'}</h2>

      <fieldset className="field">
        <legend>1. Which reel?</legend>
        <MediaPicker
          media={media}
          loading={mediaLoading}
          error={mediaError}
          value={form.media_id}
          onChange={pickMedia}
        />
        {form.media_id && form.media_label && <p className="muted small">Selected: {form.media_label}</p>}
      </fieldset>

      <div className="field">
        <label htmlFor="match_type">2. When someone comments…</label>
        <select
          id="match_type"
          value={form.match_type}
          onChange={(e) => set('match_type', e.target.value as MatchType)}
        >
          <option value="contains">a comment containing any of these words</option>
          <option value="exact">exactly one of these words (nothing else)</option>
          <option value="any" disabled={!anyTrigger}>
            anything at all{anyTrigger ? '' : ' (Pro)'}
          </option>
        </select>
      </div>

      {!keywordsHidden && (
        <div className="field">
          <label htmlFor="keywords">Keywords</label>
          <input
            id="keywords"
            value={form.keywords}
            onChange={(e) => set('keywords', e.target.value)}
            placeholder="link, guide, send"
            autoComplete="off"
          />
          <p className="muted small">
            {emojiKeywords
              ? 'Separate with commas. Capital letters and punctuation are ignored. Emoji keywords like 🔥 work too (beta).'
              : 'Separate with commas. Capital letters, punctuation and emoji are ignored.'}
          </p>
        </div>
      )}

      <details className="field more-options" open={!!form.exclude_keywords || form.once_per_person}>
        <summary>Who not to answer</summary>
        <label htmlFor="exclude_keywords" className="small strong">
          Skip comments that contain
        </label>
        <input
          id="exclude_keywords"
          value={form.exclude_keywords}
          onChange={(e) => set('exclude_keywords', e.target.value)}
          placeholder="scam, fake, unfollow"
          autoComplete="off"
        />
        <label className="check small">
          <input
            type="checkbox"
            checked={form.once_per_person}
            onChange={(e) => set('once_per_person', e.target.checked)}
          />
          Send this DM only once per person, even if they comment again
        </label>
      </details>

      <div className="field">
        <label htmlFor="dm_message">3. Send them this DM</label>
        <textarea
          id="dm_message"
          rows={4}
          maxLength={DM_LIMIT}
          value={form.dm_message}
          onChange={(e) => set('dm_message', e.target.value)}
          placeholder="Hey {username}! Here's the link you asked for 👉 https://example.com"
        />
        <div className="row-between small muted">
          <span>
            <code>{'{username}'}</code> becomes their @handle.
          </span>
          <span>
            {form.dm_message.length}/{DM_LIMIT}
          </span>
        </div>
      </div>

      {form.dm_message.trim() && (
        <div className="dm-preview" aria-label="DM preview">
          <div className="dm-preview-head">Preview, as @{PREVIEW_USERNAME} sees it</div>
          <div className="bubble">
            {renderMessage(form.dm_message)}
            {branded && `\n\n${BRANDING_FOOTER}`}
          </div>
          {branded && (
            <div className="dm-preview-foot">
              The Free plan adds the StillTyping footer. <Locked feature="remove_branding" onUpgrade={onUpgrade} />
            </div>
          )}
        </div>
      )}

      <label className="check small">
        <input
          type="checkbox"
          checked={form.track_links}
          onChange={(e) => set('track_links', e.target.checked)}
        />
        Count link clicks (links in the DM go through a short stilltyping.in/r/… link)
      </label>

      <div className="field">
        <label htmlFor="public_reply">
          Also reply publicly under the comment <span className="muted">(optional)</span>
        </label>
        {replies ? (
          <>
            <textarea
              id="public_reply"
              rows={maxReplies > 1 ? 3 : 1}
              maxLength={1500}
              value={form.public_reply}
              onChange={(e) => set('public_reply', e.target.value)}
              placeholder={'Sent! Check your DMs 📩\nDone, {username} — check your inbox'}
            />
            <p className="muted small">One reply per line. We rotate between up to {maxReplies} so they don't all look the same.</p>
          </>
        ) : (
          <>
            <input id="public_reply" disabled value="" placeholder="Sent! Check your DMs 📩" />
            <Locked feature="public_replies" onUpgrade={onUpgrade} />
          </>
        )}
      </div>

      <div className="field">
        <label htmlFor="active_until">
          Stop answering after <span className="muted">(optional)</span>
        </label>
        <input
          id="active_until"
          type="datetime-local"
          disabled={!endDates}
          value={form.active_until ?? ''}
          onChange={(e) => set('active_until', e.target.value || null)}
        />
        {!endDates && <Locked feature="end_dates" onUpgrade={onUpgrade} />}
      </div>

      <div className="field">
        <label htmlFor="name">
          Name <span className="muted">(optional, only you see this)</span>
        </label>
        <input
          id="name"
          maxLength={80}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="e.g. Free guide reel"
        />
      </div>

      {error && (
        <p className="error" role="alert">
          {error.text}
          {error.upgrade && onUpgrade && (
            <>
              {' '}
              <button type="button" className="link-button" onClick={onUpgrade}>
                See plans
              </button>
            </>
          )}
        </p>
      )}

      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Create automation'}
        </button>
        {editing && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
