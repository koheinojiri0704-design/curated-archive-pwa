#!/usr/bin/env python3
"""Daily automated research pipeline for the encrypted celebrity archive PWA.

Supports:
1. Gemini API + Google Search Grounding (primary when GEMINI_API_KEY is configured)
2. Zero-key fallback via Google News Japan RSS, Japanese Wikipedia API, and curated feeds
"""

from __future__ import annotations

import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from validators import (
    ACTIVE_FEMALE_TICKLER_HINTS,
    FICTION_OR_PRODUCT_KEYWORDS,
    HAND_PRODUCT_SPEC_KEYWORDS,
    METAPHOR_PATTERNS,
    PASSIVE_ONLY_PATTERNS,
    deduplicate_hand_records,
    deduplicate_tickle_episodes,
    is_valid_http_url,
    merge_profiles,
    validate_hand_record,
    validate_tickle_episode,
)
from vault_crypto import decrypt_vault, write_encrypted_vault

REPO_ROOT = SCRIPT_DIR.parent
DEFAULT_VAULT_PATH = REPO_ROOT / "docs" / "data" / "vault.enc.json"
DEFAULT_META_PATH = REPO_ROOT / "docs" / "data" / "meta.json"

USER_AGENT = "Mozilla/5.0 (compatible; CuratedArchiveBot/1.0; +https://github.com/)"
HTTP_TIMEOUT = 15

FALLBACK_GEMINI_MODELS = [
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
]

TICKLE_RSS_QUERIES = [
    '"をくすぐった" OR "をくすぐる" 女優 OR アイドル OR 声優',
    '"こちょこちょ" "した" OR "攻撃" 女優 OR アイドル OR 乃木坂 OR 日向坂 OR 声優',
    '"くすぐり" "くすぐる側" OR "いたずら" 女優 OR アイドル OR タレント -心 -胸',
]

HAND_RSS_QUERIES = [
    '"手の大きさ" cm OR センチ 女優 OR アイドル OR モデル OR 声優',
    '"中指" OR "指の長さ" cm OR センチ 女優 OR アイドル OR ハンドモデル',
    '"手が大きい" OR "手が小さい" 女優 OR アイドル OR アナウンサー',
]

WIKI_HAND_QUERIES = [
    '"手の大きさ" cm 女優 OR アイドル OR グラビア',
    '"中指の長さ" OR "手の長さ" cm モデル OR タレント',
]

# 女性が男性をくすぐる（M男くすぐり等）作品の発見用（Wikipedia全文検索。成人向けは題名・出演者の事実のみ扱う）
WIKI_MALE_WORK_QUERIES = [
    '"M男くすぐり"',
    '"くすぐり" "M男" 出演 女優',
]

MAX_PROFILE_LOOKUPS_PER_RUN = 12
WIKI_REST_SUMMARY = "https://ja.wikipedia.org/api/rest_v1/page/summary/"

CURATED_HAND_FEEDS = [
    "https://yosh1110-hand.blog.jp/index.rdf",
    "https://yosh1110-hand.blog.jp/atom.xml",
]


def _make_id(prefix: str, celebrity: str, source_url: str) -> str:
    digest = hashlib.sha1(f"{celebrity}|{source_url}".encode("utf-8")).hexdigest()[:10]
    return f"{prefix}-{digest}"


def _clean_html(text: str) -> str:
    unescaped = html.unescape(text or "")
    stripped = re.sub(r"<[^>]+>", " ", unescaped)
    return re.sub(r"\s+", " ", stripped).strip()


def _http_get_text(url: str, headers: dict[str, str] | None = None, timeout: int = HTTP_TIMEOUT) -> str:
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        charset = resp.headers.get_content_charset() or "utf-8"
        return resp.read().decode(charset, errors="replace")


def _http_post_json(url: str, payload: dict[str, Any], timeout: int = 35) -> dict[str, Any]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "User-Agent": USER_AGENT,
            "Content-Type": "application/json; charset=utf-8",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _verify_url_reachable(url: str) -> str | None:
    """Return final reachable URL if status < 400, else None."""
    if not is_valid_http_url(url):
        return None
    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                if resp.status < 400:
                    return str(resp.geturl() or url)
        except urllib.error.HTTPError as err:
            if method == "HEAD" and err.code in (403, 405):
                continue
            return None
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            if method == "HEAD":
                continue
            return None
    return None


def discover_flash_model(api_key: str) -> str:
    """Discover the latest stable Gemini Flash model dynamically via /v1beta/models."""
    override = os.environ.get("GEMINI_MODEL", "").strip()
    if override:
        return override.removeprefix("models/")

    url = f"https://generativelanguage.googleapis.com/v1beta/models?key={urllib.parse.quote(api_key)}"
    try:
        data = json.loads(_http_get_text(url, timeout=15))
    except Exception:
        return FALLBACK_GEMINI_MODELS[0]

    candidates: list[tuple[tuple[int, ...], int, str]] = []
    excluded = ("tts", "image", "audio", "omni", "deprecated", "exp", "thinking", "pro")
    for model in data.get("models", []):
        name = str(model.get("name", "")).removeprefix("models/")
        methods = model.get("supportedGenerationMethods", [])
        if "generateContent" not in methods:
            continue
        lower = name.lower()
        if "flash" not in lower:
            continue
        if any(tok in lower for tok in excluded):
            continue
        nums = tuple(int(n) for n in re.findall(r"\d+", lower))
        # Prefer standard flash over flash-lite and stable over preview
        lite_penalty = 0 if "lite" not in lower else -1
        preview_penalty = 0 if "preview" not in lower else -2
        candidates.append((nums, lite_penalty + preview_penalty, name))

    if candidates:
        candidates.sort(reverse=True)
        return candidates[0][2]
    return FALLBACK_GEMINI_MODELS[0]


def _extract_json_array(raw_text: str) -> list[dict[str, Any]]:
    if not raw_text:
        return []
    fenced = re.findall(r"```(?:json)?\s*(\[.*?\])\s*```", raw_text, flags=re.DOTALL)
    candidates = fenced + [raw_text]
    for blob in candidates:
        start = blob.find("[")
        end = blob.rfind("]")
        if start == -1 or end == -1 or end <= start:
            continue
        try:
            parsed = json.loads(blob[start : end + 1])
            if isinstance(parsed, list):
                return [item for item in parsed if isinstance(item, dict)]
        except json.JSONDecodeError:
            continue
    return []


def _extract_grounding_urls(resp_json: dict[str, Any]) -> set[str]:
    urls: set[str] = set()
    for cand in resp_json.get("candidates", []):
        meta = cand.get("groundingMetadata", {})
        for chunk in meta.get("groundingChunks", []):
            web = chunk.get("web", {})
            uri = str(web.get("uri") or "").strip()
            if uri:
                urls.add(uri)
    return urls


def _gemini_grounded_query(
    api_key: str,
    model_name: str,
    prompt: str,
) -> tuple[list[dict[str, Any]], set[str], str]:
    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{urllib.parse.quote(model_name)}:generateContent?key={urllib.parse.quote(api_key)}"
    )
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "tools": [{"google_search": {}}],
        "generationConfig": {
            "temperature": 0.2,
            "maxOutputTokens": 4096,
        },
    }
    resp = _http_post_json(endpoint, payload, timeout=45)
    parts: list[str] = []
    for cand in resp.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            if "text" in part:
                parts.append(str(part["text"]))
    raw_text = "\n".join(parts)
    return _extract_json_array(raw_text), _extract_grounding_urls(resp), raw_text


def run_gemini_research(
    api_key: str,
    custom_topic: str = "",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str, list[str]]:
    """Run grounded Gemini queries for active tickling episodes and hand measurements."""
    notes: list[str] = []
    model_name = discover_flash_model(api_key)
    models_to_try = [model_name] + [m for m in FALLBACK_GEMINI_MODELS if m != model_name]

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    topic_focus = f"\n追加優先トピック: {custom_topic}" if custom_topic else ""

    tickle_prompt = f"""今日は {today_str} です。Google検索を使って、日本の女性芸能人（女優・女性アイドル・女性声優・女性モデル・女性タレント・女性アナウンサー）に関する一次情報（ラジオ番組公式レポ、芸能ニュース、インタビュー記事、テレビ番組公式まとめ、公式ブログ）を調査してください。{topic_focus}

【厳守条件 — くすぐる側のみ】
1. 対象は「女性芸能人本人が誰かをくすぐった／くすぐるのが好き／こちょこちょした」という **くすぐる側（能動・仕掛ける側）** のエピソード・発言のみです。
2. 以下は絶対に含めないでください：
   - 女性芸能人が「くすぐられる側」「くすぐりに弱い」「くすぐったがり」だけの話
   - 「心をくすぐる」「好奇心をくすぐる」「男心をくすぐる」「母性本能をくすぐる」などの比喩表現
   - 創作小説（カクヨム・なろう・AIチャット等）やぬいぐるみ・おもちゃ（エルモ等）
3. 検索で見つかった実在の記事URLのみを `sourceUrl` に記載し、URLを推測・創作しないでください。
4. 出力は以下のJSON配列のみを ```json ... ``` コードブロックで返してください（0件の場合は `[]`）。

フィールド仕様:
[
  {{
    "celebrity": "女性芸能人名（グループ名があれば括弧または中黒）",
    "profession": "職業カテゴリ（女優/アイドル/声優/タレント/モデル等）",
    "roleVerified": "active_tickler",
    "target": "くすぐった相手（例: メンバー、後輩、共演者など）",
    "quote": "記事内の実際の発言や要点の短い引用",
    "summary": "「〜をくすぐった」「〜にこちょこちょした」等、能動行為が明確な要約（40〜140字）",
    "media": "媒体・番組名",
    "publishedDate": "YYYY-MM-DD",
    "sourceTitle": "記事タイトル",
    "sourceUrl": "https://...",
    "tags": ["タグ1", "タグ2"]
  }}
]"""

    hand_prompt = f"""今日は {today_str} です。Google検索を使って、日本の女性芸能人（女優・女性アイドル・モデル・グラビア・パーツモデル・声優・アナウンサー）の「手の大きさ（cm）」「指の長さ・中指の長さ（cm）」の公表・計測値、または手のサイズに関する話題エピソード（大きい／小さい／手比べ）を調査してください。{topic_focus}

【厳守条件】
1. 数値（handLengthCm / middleFingerCm / handWidthCm / heightCm）は記事や本人発信・Wikipedia等に明記された実測値のみを入れてください。推測で数値を書かず、数値の記載がなければ null にしてください。
   - 人差し指の長さのみ明記なら indexFingerCm、部位不明の「指の長さ」報告なら reportedFingerCm に入れてください。
   - 数値が無く「手が大きい」「指が長い」等の定性的な発言・証言のみの場合に限り、保守的な下限目安 estimatedMinHandCm（手長, 17.5〜19.5）または estimatedMinFingerCm（中指, 7.5〜9.0）を入れ、根拠を必ず minBasis に書いてください（実測値がある場合は入れない）。
2. 手袋・バッグ・ナイフ・マウス等の商品仕様や仏像サイズは絶対に含めないでください。
3. 実在する検索結果のURLのみを `sourceUrl` に入れてください。
4. 出力は以下のJSON配列のみを ```json ... ``` コードブロックで返してください（0件の場合は `[]`）。

フィールド仕様:
[
  {{
    "celebrity": "女性芸能人名",
    "profession": "職業カテゴリ",
    "heightCm": 170.0 or null,
    "handLengthCm": 19.4 or null,
    "middleFingerCm": 8.5 or null,
    "indexFingerCm": null,
    "reportedFingerCm": null,
    "estimatedMinHandCm": null,
    "estimatedMinFingerCm": null,
    "minBasis": "下限目安を入れた場合のみ根拠（例: 本人が「手が大きい」と発言）",
    "handWidthCm": null,
    "sizeCategory": "large" | "small" | "average" | "balanced",
    "measurementMethod": "測定方法や文脈（例: 手首の付け根〜中指先 / 番組計測 / 定性的エピソード）",
    "episode": "本人発言や記事内容の要約（30〜140字）",
    "sourceTitle": "記事タイトル",
    "sourceUrl": "https://...",
    "updatedAt": "{today_str}"
  }}
]"""

    male_prompt = f"""今日は {today_str} です。Google検索を使って、日本の女優・セクシー女優・グラビアアイドル等の女性が「男性をくすぐる」内容の作品・番組・企画（くすぐりフェチ作品、M男くすぐり、男性へのくすぐり責め等）に **くすぐる側として出演** している情報を調査してください。{topic_focus}

【厳守条件】
1. 作品の題名・レーベル/配信元・出演者・年が公式サイトやWikipedia等で確認できるものだけを対象にし、性的な描写や露骨な表現は一切書かないでください（題名と事実のみ）。
2. 女性が「くすぐられる側」の作品は絶対に含めないでください。
3. 実在する検索結果のURLのみ `sourceUrl` に記載し、推測・創作しないでください。
4. 出力は次のJSON配列のみを ```json ... ``` で返してください（0件なら `[]`）。

[
  {{
    "celebrity": "出演女性名",
    "profession": "セクシー女優 / 女優 / グラドル 等",
    "roleVerified": "active_tickler",
    "genre": "male_target_work",
    "targetGender": "male",
    "target": "男性（M男）",
    "quote": "作品題名や公式紹介文の短い引用（露骨な表現は除く）",
    "summary": "「〜で男性をくすぐる側として出演」程度の中立な要約（40〜120字）",
    "media": "レーベル・配信元・番組名",
    "publishedDate": "YYYY-MM-DD",
    "sourceTitle": "ページタイトル",
    "sourceUrl": "https://...",
    "tags": ["男性くすぐり", "作品"]
  }}
]"""

    used_model = model_name
    tickle_raw: list[dict[str, Any]] = []
    hand_raw: list[dict[str, Any]] = []
    tickle_grounding: set[str] = set()
    hand_grounding: set[str] = set()

    for candidate_model in models_to_try:
        try:
            t_items, t_urls, _ = _gemini_grounded_query(api_key, candidate_model, tickle_prompt)
            h_items, h_urls, _ = _gemini_grounded_query(api_key, candidate_model, hand_prompt)
            try:
                m_items, m_urls, _ = _gemini_grounded_query(api_key, candidate_model, male_prompt)
            except Exception as m_exc:
                m_items, m_urls = [], set()
                notes.append(f"Gemini male-work query failed: {type(m_exc).__name__}")
            for m_item in m_items:
                m_item["genre"] = "male_target_work"
                m_item["targetGender"] = "male"
            t_items = list(t_items) + list(m_items)
            t_urls = set(t_urls) | set(m_urls)
            tickle_raw = t_items
            hand_raw = h_items
            tickle_grounding = t_urls
            hand_grounding = h_urls
            used_model = candidate_model
            break
        except Exception as exc:
            notes.append(f"Gemini {candidate_model} failed: {type(exc).__name__}: {exc}")
            continue

    verified_tickle: list[dict[str, Any]] = []
    for item in tickle_raw:
        url = str(item.get("sourceUrl") or "").strip()
        if not is_valid_http_url(url):
            continue
        if url not in tickle_grounding:
            resolved = _verify_url_reachable(url)
            if not resolved:
                notes.append(f"Dropped unverified tickle URL: {url}")
                continue
            item["sourceUrl"] = resolved
        item.setdefault("id", _make_id("tk", str(item.get("celebrity", "")), str(item.get("sourceUrl", ""))))
        item.setdefault("roleVerified", "active_tickler")
        item.setdefault("tags", [])
        item["discoveredAt"] = today_str
        verified_tickle.append(item)

    verified_hands: list[dict[str, Any]] = []
    for item in hand_raw:
        url = str(item.get("sourceUrl") or "").strip()
        if not is_valid_http_url(url):
            continue
        if url not in hand_grounding:
            resolved = _verify_url_reachable(url)
            if not resolved:
                notes.append(f"Dropped unverified hand URL: {url}")
                continue
            item["sourceUrl"] = resolved
        item.setdefault("id", _make_id("hd", str(item.get("celebrity", "")), str(item.get("sourceUrl", ""))))
        item.setdefault("updatedAt", today_str)
        verified_hands.append(item)

    return verified_tickle, verified_hands, used_model, notes


def _fetch_google_news_rss(query: str) -> list[dict[str, str]]:
    encoded = urllib.parse.quote(query)
    rss_url = f"https://news.google.com/rss/search?q={encoded}&hl=ja&gl=JP&ceid=JP:ja"
    xml_text = _http_get_text(rss_url, timeout=12)
    root = ET.fromstring(xml_text)
    entries: list[dict[str, str]] = []
    for item in root.findall("./channel/item")[:12]:
        entries.append({
            "title": _clean_html(item.findtext("title") or ""),
            "link": (item.findtext("link") or "").strip(),
            "pubDate": (item.findtext("pubDate") or "").strip(),
            "description": _clean_html(item.findtext("description") or ""),
        })
    return entries


def _fetch_wikipedia_search(query: str) -> list[dict[str, str]]:
    params = urllib.parse.urlencode({
        "action": "query",
        "list": "search",
        "srsearch": query,
        "srlimit": "8",
        "format": "json",
    })
    url = f"https://ja.wikipedia.org/w/api.php?{params}"
    data = json.loads(_http_get_text(url, timeout=12))
    out: list[dict[str, str]] = []
    for row in data.get("query", {}).get("search", []):
        title = str(row.get("title") or "").strip()
        if not title:
            continue
        snippet = _clean_html(str(row.get("snippet") or ""))
        page_url = f"https://ja.wikipedia.org/wiki/{urllib.parse.quote(title)}"
        out.append({"title": title, "snippet": snippet, "url": page_url})
    return out


def _fetch_curated_feed(feed_url: str) -> list[dict[str, str]]:
    xml_text = _http_get_text(feed_url, timeout=12)
    root = ET.fromstring(xml_text)
    entries: list[dict[str, str]] = []
    # Support RSS 1.0 RDF, RSS 2.0, and Atom
    for elem in root.iter():
        tag = elem.tag.split("}")[-1]
        if tag in ("item", "entry"):
            title = ""
            link = ""
            desc = ""
            date_str = ""
            for child in elem:
                ctag = child.tag.split("}")[-1]
                if ctag == "title":
                    title = _clean_html(child.text or "")
                elif ctag == "link":
                    link = (child.attrib.get("href") or child.text or "").strip()
                elif ctag in ("description", "summary", "content"):
                    desc = _clean_html(child.text or "")
                elif ctag in ("date", "pubDate", "published", "updated"):
                    date_str = (child.text or "").strip()
            if title and link:
                entries.append({"title": title, "link": link, "description": desc, "pubDate": date_str})
    return entries[:15]


def _extract_hand_numbers(text: str) -> tuple[float | None, float | None, float | None]:
    hand_cm = None
    middle_cm = None
    height_cm = None

    m_hand = re.search(r"(?:手の大きさ|手の長さ|手のサイズ|手長)[^0-9]{0,12}(\d{2}(?:\.\d)?)\s*(?:cm|センチ)", text)
    if m_hand:
        val = float(m_hand.group(1))
        if 13.0 <= val <= 23.0:
            hand_cm = val

    m_mid = re.search(r"中指(?:の長さ|長)?[^0-9]{0,12}(\d(?:\.\d)?)\s*(?:cm|センチ)", text)
    if m_mid:
        val = float(m_mid.group(1))
        if 5.5 <= val <= 11.5:
            middle_cm = val

    m_height = re.search(r"(?:身長|T)?[（(]?\s*(1[4-8]\d(?:\.\d)?)\s*cm", text)
    if m_height:
        val = float(m_height.group(1))
        if 135.0 <= val <= 195.0:
            height_cm = val

    return hand_cm, middle_cm, height_cm


def run_free_fallback_research(custom_topic: str = "") -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """Zero-key research via Google News RSS, Japanese Wikipedia API, and curated feeds."""
    notes: list[str] = []
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    day_idx = datetime.now(timezone.utc).timetuple().tm_yday

    tickle_candidates: list[dict[str, Any]] = []
    hand_candidates: list[dict[str, Any]] = []

    # 1. Google News RSS (Tickling)
    t_query = f"{custom_topic} くすぐる OR こちょこちょ" if custom_topic else TICKLE_RSS_QUERIES[day_idx % len(TICKLE_RSS_QUERIES)]
    try:
        for entry in _fetch_google_news_rss(t_query):
            text = f"{entry['title']} {entry['description']}"
            if METAPHOR_PATTERNS.search(text) or FICTION_OR_PRODUCT_KEYWORDS.search(text):
                continue
            if PASSIVE_ONLY_PATTERNS.search(text) and not ACTIVE_FEMALE_TICKLER_HINTS.search(text):
                continue
            if not ACTIVE_FEMALE_TICKLER_HINTS.search(text):
                continue
            # Extract likely celebrity subject before が/は/、
            m_name = re.match(r"^([^\s、。「」『』【】]{2,14}?)(?:さん|ちゃん|が|は|、|・)", entry["title"])
            if not m_name:
                continue
            celeb = m_name.group(1)
            tickle_candidates.append({
                "id": _make_id("tk", celeb, entry["link"]),
                "celebrity": celeb,
                "profession": "芸能ニュース自動抽出",
                "roleVerified": "active_tickler",
                "target": "共演者・メンバー等",
                "quote": entry["title"],
                "summary": entry["description"][:140] if len(entry["description"]) >= 12 else entry["title"],
                "media": "Google News RSS",
                "publishedDate": today_str,
                "discoveredAt": today_str,
                "sourceTitle": entry["title"],
                "sourceUrl": entry["link"],
                "tags": ["RSS自動収集"],
            })
    except Exception as exc:
        notes.append(f"Tickle RSS skipped/error: {type(exc).__name__}")

    # 1b. Wikipedia: 女性が男性をくすぐる（M男くすぐり）作品の出演情報
    try:
        w_male = WIKI_MALE_WORK_QUERIES[day_idx % len(WIKI_MALE_WORK_QUERIES)]
        for row in _fetch_wikipedia_search(w_male):
            text = f"{row['title']} {row['snippet']}"
            if not (re.search(r"くすぐ", text) and re.search(r"M男|男性", text)):
                continue
            if METAPHOR_PATTERNS.search(text) or FICTION_OR_PRODUCT_KEYWORDS.search(text):
                continue
            tickle_candidates.append({
                "id": _make_id("tk", row["title"], row["url"]),
                "celebrity": row["title"],
                "profession": "Wikipedia記載の出演者",
                "roleVerified": "active_tickler",
                "genre": "male_target_work",
                "targetGender": "male",
                "target": "男性（M男）",
                "quote": row["snippet"][:120],
                "summary": f"Wikipediaの出演作品欄に、男性をくすぐる内容（M男くすぐり）の作品記載あり。{row['snippet'][:80]}",
                "media": "Wikipedia（出演作品記載）",
                "publishedDate": today_str,
                "discoveredAt": today_str,
                "sourceTitle": f"{row['title']} - Wikipedia",
                "sourceUrl": row["url"],
                "tags": ["男性くすぐり", "作品", "RSS自動収集"],
            })
    except Exception as exc:
        notes.append(f"Wikipedia male-work search skipped/error: {type(exc).__name__}")

    # 2. Google News RSS (Hands)
    h_query = f"{custom_topic} 手の大きさ OR 指の長さ" if custom_topic else HAND_RSS_QUERIES[day_idx % len(HAND_RSS_QUERIES)]
    try:
        for entry in _fetch_google_news_rss(h_query):
            text = f"{entry['title']} {entry['description']}"
            if HAND_PRODUCT_SPEC_KEYWORDS.search(text):
                continue
            hand_cm, middle_cm, height_cm = _extract_hand_numbers(text)
            if hand_cm is None and middle_cm is None and not re.search(r"手が大き|手が小さ|指が長", text):
                continue
            m_name = re.match(r"^([^\s、。「」『』【】]{2,14}?)(?:さん|ちゃん|が|は|、|・|（)", entry["title"])
            if not m_name:
                continue
            celeb = m_name.group(1)
            size_cat = "large" if ("大き" in text or (hand_cm and hand_cm >= 18.0)) else ("small" if "小さ" in text else "balanced")
            hand_candidates.append({
                "id": _make_id("hd", celeb, entry["link"]),
                "celebrity": celeb,
                "profession": "芸能ニュース自動抽出",
                "heightCm": height_cm,
                "handLengthCm": hand_cm,
                "middleFingerCm": middle_cm,
                "handWidthCm": None,
                "verifiedNumeric": bool(hand_cm is not None or middle_cm is not None),
                "sizeCategory": size_cat,
                "measurementMethod": "ニュース記載値" if (hand_cm or middle_cm) else "エピソード記録",
                "episode": (entry["description"] or entry["title"])[:140],
                "sourceTitle": entry["title"],
                "sourceUrl": entry["link"],
                "updatedAt": today_str,
            })
    except Exception as exc:
        notes.append(f"Hand RSS skipped/error: {type(exc).__name__}")

    # 3. Curated Hand Blog RSS/Atom
    for feed_url in CURATED_HAND_FEEDS:
        try:
            feed_items = _fetch_curated_feed(feed_url)
            for entry in feed_items:
                title = entry["title"]
                # Expected format like: 「足立 玲菜」さん（177cm）の手
                m_blog = re.match(r"^「([^」]{2,20})」さん(?:（(\d{3}(?:\.\d)?)cm）)?", title)
                if not m_blog:
                    continue
                celeb = re.sub(r"\s+", "", m_blog.group(1))
                h_val = float(m_blog.group(2)) if m_blog.group(2) else None
                text = f"{title} {entry['description']}"
                if HAND_PRODUCT_SPEC_KEYWORDS.search(text):
                    continue
                hand_cm, middle_cm, height_cm = _extract_hand_numbers(text)
                height_final = height_cm or h_val
                if height_final is not None and not (135.0 <= height_final <= 195.0):
                    height_final = None
                clean_desc = re.sub(
                    r"^この投稿をInstagramで見る.*?がシェアした投稿\s*",
                    "",
                    entry["description"] or "",
                ).strip()
                hand_candidates.append({
                    "id": _make_id("hd", celeb, entry["link"]),
                    "celebrity": celeb,
                    "profession": "モデル・アイドル・女優",
                    "heightCm": height_final,
                    "handLengthCm": hand_cm,
                    "middleFingerCm": middle_cm,
                    "handWidthCm": None,
                    "verifiedNumeric": bool(hand_cm is not None or middle_cm is not None),
                    "sizeCategory": "large",
                    "measurementMethod": "本人・ブログ計測" if (hand_cm or middle_cm) else "定性的手サイズ紹介",
                    "episode": (clean_desc or title)[:150],
                    "sourceTitle": title,
                    "sourceUrl": entry["link"],
                    "updatedAt": today_str,
                })
            break
        except Exception as exc:
            notes.append(f"Curated feed {feed_url} skipped: {type(exc).__name__}")

    # 4. Japanese Wikipedia search
    w_query = WIKI_HAND_QUERIES[day_idx % len(WIKI_HAND_QUERIES)]
    try:
        for row in _fetch_wikipedia_search(w_query):
            text = f"{row['title']} {row['snippet']}"
            if HAND_PRODUCT_SPEC_KEYWORDS.search(text):
                continue
            hand_cm, middle_cm, height_cm = _extract_hand_numbers(text)
            if hand_cm is None and middle_cm is None:
                continue
            hand_candidates.append({
                "id": _make_id("hd", row["title"], row["url"]),
                "celebrity": row["title"],
                "profession": "Wikipedia記載人物",
                "heightCm": height_cm,
                "handLengthCm": hand_cm,
                "middleFingerCm": middle_cm,
                "handWidthCm": None,
                "verifiedNumeric": True,
                "sizeCategory": "large" if (hand_cm and hand_cm >= 18.0) else "balanced",
                "measurementMethod": "Wikipediaプロフィール記載",
                "episode": row["snippet"][:140],
                "sourceTitle": f"{row['title']} - Wikipedia",
                "sourceUrl": row["url"],
                "updatedAt": today_str,
            })
    except Exception as exc:
        notes.append(f"Wikipedia search skipped/error: {type(exc).__name__}")

    return tickle_candidates, hand_candidates, notes


def fetch_wikipedia_thumbnail(name: str) -> dict[str, str] | None:
    """Portrait from the person's own Wikipedia article (REST summary). Returns None unless title == name."""
    try:
        url = WIKI_REST_SUMMARY + urllib.parse.quote(name, safe="")
        data = json.loads(_http_get_text(url, timeout=12))
    except Exception:
        return None
    if str(data.get("title") or "").strip() != name or data.get("type") != "standard":
        return None
    thumb = (data.get("thumbnail") or {}).get("source")
    if not thumb:
        return None
    page = ((data.get("content_urls") or {}).get("desktop") or {}).get("page") or (
        f"https://ja.wikipedia.org/wiki/{urllib.parse.quote(name)}"
    )
    return {"photoUrl": thumb, "photoCreditUrl": page, "photoCredit": f"{name} - Wikipedia"}


def build_profile_candidates(
    hands: list[dict[str, Any]],
    tickle: list[dict[str, Any]],
    existing_profiles: dict[str, dict[str, Any]],
    notes: list[str],
) -> dict[str, dict[str, Any]]:
    """Portraits (Wikipedia only) + hand-source pages as hand-photo links for newly validated records."""
    candidates: dict[str, dict[str, Any]] = {}
    for rec in hands:
        name = str(rec.get("celebrity") or "").split("（")[0].strip()
        url = str(rec.get("sourceUrl") or "").strip()
        if not name or not is_valid_http_url(url):
            continue
        host = urllib.parse.urlparse(url).netloc
        candidates.setdefault(name, {}).setdefault("handPhotoLinks", []).append(
            {"label": f"手元の情報・出典（{host}）", "url": url}
        )
    for rec in tickle:
        name = str(rec.get("celebrity") or "").split("（")[0].strip()
        if name:
            candidates.setdefault(name, {})

    lookups = 0
    for name in list(candidates):
        if (existing_profiles.get(name) or {}).get("photoUrl"):
            continue
        if lookups >= MAX_PROFILE_LOOKUPS_PER_RUN:
            break
        lookups += 1
        time.sleep(1.1)  # Wikipedia REST rate limit
        thumb = fetch_wikipedia_thumbnail(name)
        if thumb:
            candidates[name].update(thumb)
    if lookups:
        notes.append(f"Profile photo lookups: {lookups}")
    return candidates


def run_pipeline(
    vault_path: Path = DEFAULT_VAULT_PATH,
    meta_path: Path = DEFAULT_META_PATH,
    dry_run: bool = False,
) -> dict[str, Any]:
    password = os.environ.get("PORTAL_PASSWORD", "")
    if not password:
        raise RuntimeError("PORTAL_PASSWORD environment variable is required")

    envelope = json.loads(vault_path.read_text(encoding="utf-8"))
    vault = decrypt_vault(envelope, password)

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    custom_topic = os.environ.get("CUSTOM_TOPIC", "").strip()

    all_tickle_candidates: list[dict[str, Any]] = []
    all_hand_candidates: list[dict[str, Any]] = []
    notes: list[str] = []
    mode = "rss_wiki_fallback"
    model_used = "none"

    if gemini_key:
        t_gem, h_gem, model_used, gem_notes = run_gemini_research(gemini_key, custom_topic)
        notes.extend(gem_notes)
        all_tickle_candidates.extend(t_gem)
        all_hand_candidates.extend(h_gem)
        if t_gem or h_gem:
            mode = "gemini_search_grounding"
        else:
            mode = "gemini_plus_rss_fallback"

    # Run free fallback when Gemini key is absent or yielded zero verified results
    if not gemini_key or (not all_tickle_candidates and not all_hand_candidates):
        t_rss, h_rss, rss_notes = run_free_fallback_research(custom_topic)
        notes.extend(rss_notes)
        all_tickle_candidates.extend(t_rss)
        all_hand_candidates.extend(h_rss)

    filtered_out = 0
    valid_tickle: list[dict[str, Any]] = []
    for item in all_tickle_candidates:
        ok, reason = validate_tickle_episode(item)
        if ok:
            valid_tickle.append(item)
        else:
            filtered_out += 1
            notes.append(f"Filtered tickle ({reason}): {item.get('celebrity', '?')}")

    valid_hands: list[dict[str, Any]] = []
    for item in all_hand_candidates:
        ok, reason = validate_hand_record(item)
        if ok:
            valid_hands.append(item)
        else:
            filtered_out += 1
            notes.append(f"Filtered hand ({reason}): {item.get('celebrity', '?')}")

    existing_tickle = vault.get("tickleEpisodes", [])
    existing_hands = vault.get("handRecords", [])

    merged_tickle, added_tickle = deduplicate_tickle_episodes(existing_tickle, valid_tickle)
    merged_hands, added_hands = deduplicate_hand_records(existing_hands, valid_hands)

    profile_candidates = build_profile_candidates(
        valid_hands, valid_tickle, vault.get("profiles") or {}, notes
    )
    merged_profiles, added_profiles = merge_profiles(vault.get("profiles") or {}, profile_candidates)
    vault["profiles"] = merged_profiles
    vault.setdefault("watchlist", [])
    vault["schemaVersion"] = max(int(vault.get("schemaVersion") or 1), 2)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    vault["tickleEpisodes"] = merged_tickle
    vault["handRecords"] = merged_hands
    vault["lastUpdated"] = now_iso

    log_entry = {
        "runAt": now_iso,
        "mode": mode,
        "modelUsed": model_used,
        "addedTickle": added_tickle,
        "addedHands": added_hands,
        "filteredOut": filtered_out,
        "updatedProfiles": added_profiles,
        "status": "ok",
        "note": "; ".join(notes[:4]) if notes else "定時リサーチ完了",
    }
    research_log = list(vault.get("researchLog", []))
    research_log.insert(0, log_entry)
    vault["researchLog"] = research_log[:60]

    if not dry_run:
        write_encrypted_vault(vault, password, vault_path, meta_path)

    return log_entry


def main() -> int:
    dry_run = os.environ.get("DRY_RUN", "").strip() in ("1", "true", "TRUE", "yes")
    vault_path = Path(os.environ.get("VAULT_PATH", str(DEFAULT_VAULT_PATH)))
    meta_path = Path(os.environ.get("META_PATH", str(DEFAULT_META_PATH)))
    try:
        summary = run_pipeline(vault_path=vault_path, meta_path=meta_path, dry_run=dry_run)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:
        print(f"Daily research failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
