"""Pure keyword-matching logic, kept free of I/O so it is easy to test."""

import unicodedata
from dataclasses import dataclass
from typing import Iterable, Protocol


class RuleLike(Protocol):
    enabled: bool
    media_id: str | None
    match_type: str
    keywords: list[str]
    created_at: object


# Emoji presentation selectors, zero-width joiners and skin tones: dropped so "❤️" and "❤" match
_EMOJI_NOISE = {"\ufe0e", "\ufe0f", "\u200d"}


def _is_emoji(c: str) -> bool:
    return unicodedata.category(c) == "So"


def normalize(text: str | None, keep_emoji: bool = False) -> str:
    """Lowercase, drop punctuation/emoji, collapse spaces.

    Letters and combining marks are kept so keywords in Tamil, Hindi etc. work.
    With keep_emoji, each emoji becomes its own word, so "🔥🔥 pls" is "🔥 🔥 pls".
    """
    text = unicodedata.normalize("NFKC", text or "").casefold()
    chars = []
    for c in text:
        if keep_emoji and (c in _EMOJI_NOISE or unicodedata.category(c) == "Sk"):
            continue
        if keep_emoji and _is_emoji(c):
            chars.append(f" {c} ")
        else:
            chars.append(c if unicodedata.category(c)[0] in "LMN" else " ")
    return " ".join("".join(chars).split())


def parse_keywords(value: str | Iterable[str] | None) -> list[str]:
    # Emoji are kept in stored keywords; whether they can trigger is decided when matching
    items = value.split(",") if isinstance(value, str) else list(value or [])
    seen: dict[str, None] = {}
    for item in items:
        kw = normalize(item, keep_emoji=True)
        if kw:
            seen.setdefault(kw, None)
    return list(seen)


def _within_one_edit(a: str, b: str) -> bool:
    """True if a and b differ by at most one insertion, deletion, substitution or swap of neighbours."""
    if a == b:
        return True
    la, lb = len(a), len(b)
    if abs(la - lb) > 1:
        return False
    if la == lb:
        diff = [i for i in range(la) if a[i] != b[i]]
        if len(diff) == 1:
            return True
        return len(diff) == 2 and diff[1] == diff[0] + 1 and a[diff[0]] == b[diff[1]] and a[diff[1]] == b[diff[0]]
    if la > lb:
        a, b = b, a
    # b is one longer: skip one character of b
    i = j = 0
    skipped = False
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            i += 1
            j += 1
        elif skipped:
            return False
        else:
            skipped = True
            j += 1
    return True


# Short words are left alone: one typo in "pdf" is a different word, not a misspelling
SMART_MIN_LENGTH = 4


def _smart_contains(text: str, keyword: str) -> bool:
    words, kw_words = text.split(), keyword.split()
    n = len(kw_words)
    for start in range(len(words) - n + 1):
        window = words[start : start + n]
        if all(
            w == k or (len(k) >= SMART_MIN_LENGTH and not _is_emoji(k[0]) and _within_one_edit(w, k))
            for w, k in zip(window, kw_words)
        ):
            return True
    return False


def is_excluded(rule: RuleLike, comment_text: str | None) -> bool:
    """True when the comment contains one of the rule's excluded words (whole words, like keywords)."""
    excluded = getattr(rule, "exclude_keywords", None) or []
    if not excluded:
        return False
    padded = f" {normalize(comment_text, keep_emoji=True)} "
    return any(f" {word} " in padded for word in excluded)


def rule_matches_text(rule: RuleLike, comment_text: str | None, smart: bool = False, emoji: bool = False) -> bool:
    if is_excluded(rule, comment_text):
        return False
    if rule.match_type == "any":
        return True
    text = normalize(comment_text, keep_emoji=emoji)
    if not text:
        return False
    keywords = rule.keywords if emoji else [k for k in rule.keywords if not any(_is_emoji(c) for c in k)]
    if rule.match_type == "exact":
        if text in keywords:
            return True
        return smart and any(_smart_contains(text, k) and len(text.split()) == len(k.split()) for k in keywords)
    # "contains": whole words only, so "link" matches "LINK pls!" but not "linkedin"
    padded = f" {text} "
    if any(f" {kw} " in padded for kw in keywords):
        return True
    return smart and any(_smart_contains(text, k) for k in keywords)


def find_matching_rule(
    rules: Iterable[RuleLike], media_id: str | None, text: str | None, smart: bool = False, emoji: bool = False
):
    """Rules pinned to this reel beat "all reels" rules; ties go to the oldest rule."""
    candidates = [
        r
        for r in rules
        if r.enabled
        and (r.media_id is None or r.media_id == media_id)
        and rule_matches_text(r, text, smart=smart, emoji=emoji)
    ]
    candidates.sort(key=lambda r: (r.media_id is None, str(r.created_at)))
    return candidates[0] if candidates else None


def render_message(template: str, username: str | None) -> str:
    return template.replace("{username}", f"@{username}" if username else "there")


@dataclass
class MatchPreview:
    rule: object | None
    dm: str | None
    public_reply: str | None


def preview(
    rules: Iterable[RuleLike],
    media_id: str | None,
    text: str,
    username: str | None,
    smart: bool = False,
    emoji: bool = False,
) -> MatchPreview:
    rule = find_matching_rule(rules, media_id, text, smart=smart, emoji=emoji)
    if rule is None:
        return MatchPreview(None, None, None)
    reply = render_message(rule.public_reply, username) if getattr(rule, "public_reply", None) else None
    return MatchPreview(rule, render_message(rule.dm_message, username), reply)
