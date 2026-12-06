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
    r"メンバーをくすぐ|後輩をくすぐ|共演者をくすぐ|"
    r"M男(?:を|へ|に)?(?:の)?くすぐ|男性(?:を|へ)くすぐ|男(?:を|の子を)くすぐ"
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

ALLOWED_GENRES = {"general", "male_target_work"}
MALE_TARGET_HINTS = re.compile(r"(?:M男|男性|男優|男をくすぐ|男の子を)")
PHOTO_HOSTS = {"upload.wikimedia.org", "thumb.wikimedia.org"}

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

    genre = str(item.get("genre") or "general").strip()
    if genre not in ALLOWED_GENRES:
        return False, "unknown_genre"
    if genre == "male_target_work":
        # Female performer tickling a male (e.g. M男くすぐり titles listed in public filmographies)
        if "くすぐ" not in combined or not MALE_TARGET_HINTS.search(combined):
            return False, "male_target_work_without_evidence"
        if str(item.get("targetGender") or "male") != "male":
            return False, "male_target_work_target_mismatch"
        item["targetGender"] = "male"
    item["genre"] = genre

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
    min_hand = _to_float_or_none(item.get("estimatedMinHandCm"))
    min_finger = _to_float_or_none(item.get("estimatedMinFingerCm"))
    index_len = _to_float_or_none(item.get("indexFingerCm"))
    reported_finger = _to_float_or_none(item.get("reportedFingerCm"))

    if hand_len is not None and not (13.0 <= hand_len <= 23.0):
        return False, "hand_length_out_of_range"
    if middle_len is not None and not (5.5 <= middle_len <= 11.5):
        return False, "middle_finger_out_of_range"
    if hand_width is not None and not (5.5 <= hand_width <= 10.5):
        return False, "hand_width_out_of_range"
    if height_cm is not None and not (135.0 <= height_cm <= 195.0):
        return False, "height_out_of_range"
    if min_hand is not None and not (15.0 <= min_hand <= 23.0):
        return False, "min_hand_out_of_range"
    if min_finger is not None and not (6.0 <= min_finger <= 11.5):
        return False, "min_finger_out_of_range"
    if index_len is not None and not (5.0 <= index_len <= 10.0):
        return False, "index_finger_out_of_range"
    if reported_finger is not None and not (5.5 <= reported_finger <= 11.5):
        return False, "reported_finger_out_of_range"

    # A lower-bound estimate is only credible when its basis is stated, and never overrides a measurement.
    if (min_hand is not None or min_finger is not None) and not str(item.get("minBasis") or "").strip():
        return False, "min_estimate_without_basis"
    if hand_len is not None:
        min_hand = None
    if middle_len is not None:
        min_finger = None

    item["handLengthCm"] = hand_len
    item["middleFingerCm"] = middle_len
    item["handWidthCm"] = hand_width
    item["heightCm"] = height_cm
    item["estimatedMinHandCm"] = min_hand
    item["estimatedMinFingerCm"] = min_finger
    item["indexFingerCm"] = index_len
    item["reportedFingerCm"] = reported_finger
    item["verifiedNumeric"] = bool(hand_len is not None or middle_len is not None)
    item["precision"] = hand_precision(item)

    return True, "ok"


def hand_precision(item: dict[str, Any]) -> str:
    """measured (実測) > reported (二次情報の報告値) > min_estimate (下限目安) > qualitative."""
    if item.get("handLengthCm") is not None or item.get("middleFingerCm") is not None:
        return "measured"
    if item.get("indexFingerCm") is not None or item.get("reportedFingerCm") is not None:
        return "reported"
    if item.get("estimatedMinHandCm") is not None or item.get("estimatedMinFingerCm") is not None:
        return "min_estimate"
    return "qualitative"


def is_usable_photo_url(url: str) -> bool:
    """Only openly licensed Wikimedia-hosted portraits are accepted as celebrity photos."""
    if not is_valid_http_url(url):
        return False
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or parsed.netloc not in PHOTO_HOSTS:
        return False
    low = url.lower().split("?")[0]
    return not ("logo" in low or low.endswith(".svg") or low.endswith(".svg.png"))


def sanitize_profile(profile: dict[str, Any]) -> dict[str, Any]:
    """Keep only well-formed profile fields (photo, hand-photo links, verified traits)."""
    out: dict[str, Any] = {}
    photo = str(profile.get("photoUrl") or "").strip()
    if is_usable_photo_url(photo):
        out["photoUrl"] = photo
        credit_url = str(profile.get("photoCreditUrl") or "").strip()
        if is_valid_http_url(credit_url):
            out["photoCreditUrl"] = credit_url
        out["photoCredit"] = str(profile.get("photoCredit") or "Wikipedia / Wikimedia Commons")
    links = []
    for link in profile.get("handPhotoLinks") or []:
        if isinstance(link, dict) and is_valid_http_url(str(link.get("url") or "")) and link.get("label"):
            links.append({"label": str(link["label"]), "url": str(link["url"]).strip()})
    if links:
        out["handPhotoLinks"] = links
    hand_photo = str(profile.get("handPhotoUrl") or "").strip()
    if is_valid_http_url(hand_photo):
        out["handPhotoUrl"] = hand_photo
    traits = [str(t) for t in (profile.get("traits") or []) if str(t).strip()]
    if traits:
        out["traits"] = traits[:4]
    if profile.get("isGroup"):
        out["isGroup"] = True
    return out


def merge_profiles(
    existing: dict[str, dict[str, Any]],
    candidates: dict[str, dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], int]:
    """Add missing photo/hand-photo/trait info without ever overwriting verified existing values."""
    merged = {k: dict(v) for k, v in (existing or {}).items()}
    changed = 0
    for name, cand in (candidates or {}).items():
        clean = sanitize_profile(cand)
        if not clean:
            continue
        cur = merged.setdefault(name, {})
        before = dict(cur)
        for key, val in clean.items():
            if key == "handPhotoLinks":
                known = {x["url"] for x in cur.get("handPhotoLinks", [])}
                extra = [x for x in val if x["url"] not in known]
                if extra:
                    cur["handPhotoLinks"] = cur.get("handPhotoLinks", []) + extra
            elif key == "traits":
                known_t = set(cur.get("traits", []))
                extra_t = [t for t in val if t not in known_t]
                if extra_t:
                    cur["traits"] = (cur.get("traits", []) + extra_t)[:4]
            elif key not in cur:
                cur[key] = val
        if cur != before:
            changed += 1
    return merged, changed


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
        for field in (
            "handLengthCm", "middleFingerCm", "handWidthCm", "heightCm",
            "estimatedMinHandCm", "estimatedMinFingerCm", "indexFingerCm", "reportedFingerCm",
        ):
            if cur.get(field) is None and cand.get(field) is not None:
                cur[field] = cand[field]
                upgraded = True
        if upgraded:
            cur["verifiedNumeric"] = bool(
                cur.get("handLengthCm") is not None or cur.get("middleFingerCm") is not None
            )
            if cur.get("handLengthCm") is not None:
                cur["estimatedMinHandCm"] = None
            if cur.get("middleFingerCm") is not None:
                cur["estimatedMinFingerCm"] = None
            cur["precision"] = hand_precision(cur)
            if cand.get("measurementMethod") and not cur.get("measurementMethod"):
                cur["measurementMethod"] = cand["measurementMethod"]
            if cand.get("episode") and cand["episode"] not in cur.get("episode", ""):
                cur["episode"] = f"{cur.get('episode', '')} / {cand['episode']}".strip(" /")
            if cand.get("updatedAt"):
                cur["updatedAt"] = cand["updatedAt"]
            added_or_upgraded += 1

    return merged, added_or_upgraded
