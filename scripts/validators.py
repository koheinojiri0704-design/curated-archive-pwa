#!/usr/bin/env python3
"""Strict deterministic guardrails and deduplication for curated portal entries."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

METAPHOR_PATTERNS = re.compile(
    r"(?:"
    r"心をくすぐ|好奇心をくすぐ|男心をくすぐ|乙女心をくすぐ|女心をくすぐ|"
    r"母性(?:本能)?をくすぐ|食欲をくすぐ|胸をくすぐ|遊び心をくすぐ|"
    r"本能をくすぐ|ツボをくすぐ|鼻をくすぐ|喉をくすぐ|のどをくすぐ|"
    r"冒険心をくすぐ|コレクター心をくすぐ|郷愁をくすぐ|フェチ心をくすぐ"
    r")"
)

PASSIVE_ONLY_PATTERNS = re.compile(
    r"(?:"
    r"くすぐられ(?:て|た|る|るのが|フェチ|弱い|放題|続け)|"
    r"くすぐりに弱い|くすぐったがり|くすぐり我慢|くすぐり耐久|"
    r"くすぐられて(?:大爆笑|反応|悶絶|苦戦)|"
    r"こちょこちょされ(?:て|た|る)"
    r")"
)

ACTIVE_FEMALE_TICKLER_HINTS = re.compile(
    r"(?:"
    r"をくすぐ(?:っ|る|り)|"
    r"くすぐる(?:のが好き|側|ほう|方|いたずら|イタズラ|クセ|癖)|"
    r"くすぐって(?:いた|みた|あげ|いる)|"
    r"くすぐったり|くすぐりながら|"
    r"こちょこちょ(?:し|する|攻撃|のけい|の刑)|"
    r"に乗(?:って|り)(?:くすぐ|こちょこちょ)|"
    r"メンバーをくすぐ|後輩をくすぐ|共演者をくすぐ"
    r")"
)

FICTION_OR_PRODUCT_KEYWORDS = re.compile(
    r"(?:"
    r"kakuyomu\.jp|syosetu\.com|zeta-ai\.io|goodnovel\.com|pixiv\.net/novel|"
    r"くすぐりエルモ|エルモ|ぬいぐるみ|小説|プロット|キャラ設定|AIへの指示|"
    r"男性声優|お笑い芸人.*からくすぐられ"
    r")",
    re.IGNORECASE,
)

HAND_PRODUCT_SPEC_KEYWORDS = re.compile(
    r"(?:"
    r"手袋|グローブ|オピネル|ナイフ|包丁|トートバッグ|ショルダーバッグ|"
    r"持ち手の長さ|ハンドバッグ|ゲーミングマウス|マウス|奈良の大仏|大仏|"
    r"デッサン人形|ハンドマネキン|マネキン|洗車用|作業用モデル|防寒"
    r")"
)

URL_RE = re.compile(r"^https?://[^\s<>\"']+$", re.IGNORECASE)


def normalize_name(name: str) -> str:
    return re.sub(r"[\s\u3000・･\-_（）()\[\]]+", "", str(name or "")).lower()


def is_valid_http_url(url: str) -> bool:
    if not isinstance(url, str) or not URL_RE.match(url.strip()):
        return False
    parsed = urlparse(url.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _to_float_or_none(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


def validate_tickle_episode(item: dict[str, Any]) -> tuple[bool, str]:
    """Validate an episode strictly ensuring the female celebrity is the active tickler."""
    if not isinstance(item, dict):
        return False, "not_a_dict"

    celebrity = str(item.get("celebrity") or "").strip()
    summary = str(item.get("summary") or "").strip()
    quote = str(item.get("quote") or "").strip()
    target = str(item.get("target") or "").strip()
    source_url = str(item.get("sourceUrl") or "").strip()
    role = str(item.get("roleVerified") or "").strip()

    if not celebrity:
        return False, "missing_celebrity"
    if len(summary) < 10:
        return False, "summary_too_short"
    if not is_valid_http_url(source_url):
        return False, "invalid_source_url"
    if role != "active_tickler":
        return False, "role_not_active_tickler"

    combined = " ".join([celebrity, summary, quote, target, str(item.get("sourceTitle") or ""), source_url])

    if FICTION_OR_PRODUCT_KEYWORDS.search(combined):
        return False, "fiction_or_toy_rejected"
    if METAPHOR_PATTERNS.search(combined):
        return False, "metaphor_rejected"

    # Reject if the celebrity herself is explicitly described as the passive target
    celeb_short = re.escape(celebrity.split("（")[0].strip())
    if celeb_short and re.search(rf"{celeb_short}(?:さん|ちゃん)?(?:が|は|も)?(?:くすぐられ|こちょこちょされ)", combined):
        return False, "celebrity_is_passive_target"

    if PASSIVE_ONLY_PATTERNS.search(combined) and not ACTIVE_FEMALE_TICKLER_HINTS.search(combined):
        return False, "passive_only_rejected"

    if not ACTIVE_FEMALE_TICKLER_HINTS.search(combined):
        return False, "no_active_tickler_evidence"

    return True, "ok"


def validate_hand_record(item: dict[str, Any]) -> tuple[bool, str]:
    """Validate a celebrity hand/finger measurement or verified qualitative episode."""
    if not isinstance(item, dict):
        return False, "not_a_dict"

    celebrity = str(item.get("celebrity") or "").strip()
    episode = str(item.get("episode") or "").strip()
    source_url = str(item.get("sourceUrl") or "").strip()

    if not celebrity:
        return False, "missing_celebrity"
    if len(episode) < 8:
        return False, "episode_too_short"
    if not is_valid_http_url(source_url):
        return False, "invalid_source_url"

    combined = " ".join([
        celebrity,
        episode,
        str(item.get("sourceTitle") or ""),
        str(item.get("measurementMethod") or ""),
        source_url,
    ])
    if HAND_PRODUCT_SPEC_KEYWORDS.search(combined):
        return False, "product_spec_rejected"

    hand_len = _to_float_or_none(item.get("handLengthCm"))
    middle_len = _to_float_or_none(item.get("middleFingerCm"))
    hand_width = _to_float_or_none(item.get("handWidthCm"))
    height_cm = _to_float_or_none(item.get("heightCm"))

    if hand_len is not None and not (13.0 <= hand_len <= 23.0):
        return False, "hand_length_out_of_range"
    if middle_len is not None and not (5.5 <= middle_len <= 11.5):
        return False, "middle_finger_out_of_range"
    if hand_width is not None and not (5.5 <= hand_width <= 10.5):
        return False, "hand_width_out_of_range"
    if height_cm is not None and not (135.0 <= height_cm <= 195.0):
        return False, "height_out_of_range"

    item["handLengthCm"] = hand_len
    item["middleFingerCm"] = middle_len
    item["handWidthCm"] = hand_width
    item["heightCm"] = height_cm
    item["verifiedNumeric"] = bool(hand_len is not None or middle_len is not None)

    return True, "ok"


def deduplicate_tickle_episodes(
    existing: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Append verified non-duplicate tickling-active episodes."""
    merged = list(existing)
    seen_url_keys: set[tuple[str, str]] = set()
    seen_summary_keys: set[tuple[str, str]] = set()

    for row in merged:
        cname = normalize_name(row.get("celebrity", ""))
        url = str(row.get("sourceUrl", "")).strip().rstrip("/")
        prefix = re.sub(r"\s+", "", str(row.get("summary", "")))[:28]
        seen_url_keys.add((cname, url))
        if prefix:
            seen_summary_keys.add((cname, prefix))

    added = 0
    for cand in candidates:
        ok, _ = validate_tickle_episode(cand)
        if not ok:
            continue
        cname = normalize_name(cand["celebrity"])
        url = str(cand["sourceUrl"]).strip().rstrip("/")
        prefix = re.sub(r"\s+", "", str(cand["summary"]))[:28]
        if (cname, url) in seen_url_keys or (prefix and (cname, prefix) in seen_summary_keys):
            continue
        merged.insert(0, cand)
        seen_url_keys.add((cname, url))
        if prefix:
            seen_summary_keys.add((cname, prefix))
        added += 1

    return merged, added


def deduplicate_hand_records(
    existing: list[dict[str, Any]],
    candidates: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Merge celebrity hand records, upgrading qualitative entries if numeric cm arrives."""
    merged = [dict(r) for r in existing]
    by_name: dict[str, int] = {
        normalize_name(r.get("celebrity", "")): idx for idx, r in enumerate(merged)
    }

    added_or_upgraded = 0
    for cand in candidates:
        ok, _ = validate_hand_record(cand)
        if not ok:
            continue
        key = normalize_name(cand["celebrity"])
        if key not in by_name:
            merged.append(cand)
            by_name[key] = len(merged) - 1
            added_or_upgraded += 1
            continue

        idx = by_name[key]
        cur = merged[idx]
        upgraded = False
        for field in ("handLengthCm", "middleFingerCm", "handWidthCm", "heightCm"):
            if cur.get(field) is None and cand.get(field) is not None:
                cur[field] = cand[field]
                upgraded = True
        if upgraded:
            cur["verifiedNumeric"] = bool(
                cur.get("handLengthCm") is not None or cur.get("middleFingerCm") is not None
            )
            if cand.get("measurementMethod") and not cur.get("measurementMethod"):
                cur["measurementMethod"] = cand["measurementMethod"]
            if cand.get("episode") and cand["episode"] not in cur.get("episode", ""):
                cur["episode"] = f"{cur.get('episode', '')} / {cand['episode']}".strip(" /")
            if cand.get("updatedAt"):
                cur["updatedAt"] = cand["updatedAt"]
            added_or_upgraded += 1

    return merged, added_or_upgraded
