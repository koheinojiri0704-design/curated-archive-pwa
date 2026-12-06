import {
  STYLES,
  ZONES,
  baseName,
  fingerValue,
  handValue,
  precisionLabel,
  precisionOf,
  rankCell,
  rankOverall,
} from "./ranking.js";

export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

export function formatDateJp(isoStr) {
  if (!isoStr) return "—";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return escapeHtml(isoStr);
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatShortDate(dateStr) {
  if (!dateStr) return "—";
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  return escapeHtml(dateStr);
}

/** Portrait avatar with monogram fallback (img errors are swapped to the monogram in app.js). */
export function avatarHtml(name, profiles, size = "md") {
  const base = baseName(name);
  const profile = (profiles || {})[base];
  const initial = escapeHtml(Array.from(base)[0] || "?");
  const url = profile && safeHttpUrl(profile.photoUrl);
  if (url) {
    return `<span class="avatar avatar-${size}" data-initial="${initial}"><img class="avatar-img" src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-avatar-initial="${initial}" /></span>`;
  }
  return `<span class="avatar avatar-${size} avatar-mono" aria-hidden="true">${initial}</span>`;
}

function precisionBadge(rec) {
  const p = precisionOf(rec);
  if (p === "none") return "";
  const cls = { measured: "badge-success", reported: "badge-accent", min: "badge-min", qualitative: "" }[p] || "";
  return `<span class="badge ${cls}">${escapeHtml(precisionLabel(p))}</span>`;
}

function valueText(v, digits = 1) {
  if (!v) return "—";
  const pre = v.kind === "min" ? "≥ " : v.kind === "converted" ? "≈ " : "";
  return `${pre}${v.cm.toFixed(digits)} cm`;
}

function sizeCategoryLabel(cat) {
  const map = {
    long_fingers: "指長め",
    large: "大きめ",
    small: "小さめ",
    average: "平均付近",
    balanced: "バランス型",
  };
  return map[cat] || "サイズ情報";
}

function modeLabel(mode) {
  const map = {
    gemini_search_grounding: "Gemini + Google検索",
    gemini_plus_rss_fallback: "Gemini + RSSフォールバック",
    rss_wiki_fallback: "RSS + Wikipedia",
    initial_verified_curation: "初期検証シード",
    v2_curation: "v2検証キュレーション",
  };
  return map[mode] || mode || "自動リサーチ";
}

function renderTickleCard(item, isSaved, profiles) {
  const safeUrl = safeHttpUrl(item.sourceUrl);
  const customBadge = item.isCustom
    ? `<span class="badge badge-success">マイ追加</span>`
    : "";
  const tagsHtml = (item.tags || [])
    .slice(0, 3)
    .map((t) => `<span class="badge">${escapeHtml(t)}</span>`)
    .join("");

  return `
    <article class="card episode-card" data-detail-type="tickle" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
      <div class="card-header-row">
        ${avatarHtml(item.celebrity, profiles, "md")}
        <div class="card-header-main">
          <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
          <div class="badge-row">
            <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
            <span class="badge badge-accent">相手: ${escapeHtml(item.target || "共演者・周囲")}</span>
            ${item.genre === "male_target_work" ? `<span class="badge badge-work">男性くすぐり作品</span>` : ""}
            ${customBadge}
            ${tagsHtml}
          </div>
        </div>
        <button
          type="button"
          class="bookmark-btn ${isSaved ? "saved" : ""}"
          data-bookmark-id="${escapeHtml(item.id)}"
          aria-label="お気に入り切替"
          title="お気に入り"
        >${isSaved ? "★" : "☆"}</button>
      </div>
      ${item.quote ? `<blockquote class="quote-block">「${escapeHtml(item.quote)}」</blockquote>` : ""}
      <p class="card-summary">${escapeHtml(item.summary)}</p>
      <div class="card-footer-row">
        <span>${escapeHtml(item.media || "メディア")} ・ ${formatShortDate(item.publishedDate || item.discoveredAt)}</span>
        ${
          safeUrl
            ? `<a class="source-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" data-stop-card="1">出典 ↗</a>`
            : `<span>出典確認済み</span>`
        }
      </div>
    </article>
  `;
}

export function renderHomeTab({ vault, mergedTickle, mergedHands, installTipDismissed, bookmarks, profiles, aptEntries }) {
  const benchmarks = vault.benchmarks || {};
  const numericCount = mergedHands.filter(
    (h) => (h.handLengthCm !== null && h.handLengthCm !== undefined) ||
           (h.middleFingerCm !== null && h.middleFingerCm !== undefined)
  ).length;
  const latestLog = (vault.researchLog || [])[0];
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  const latestTickles = mergedTickle.slice(0, 3);
  const topHands = [...mergedHands]
    .filter((h) => typeof h.handLengthCm === "number")
    .sort((a, b) => b.handLengthCm - a.handLengthCm)
    .slice(0, 3);

  return `
    <section class="status-hero-card">
      <div class="status-kicker">DAILY RESEARCH ARCHIVE</div>
      <h2 class="status-headline">最新リサーチ・サマリー</h2>
      <div class="stats-strip">
        <div class="stat-cell">
          <span class="stat-value">${mergedTickle.length}</span>
          <span class="stat-label">くすぐる側</span>
        </div>
        <div class="stat-cell">
          <span class="stat-value">${mergedHands.length}</span>
          <span class="stat-label">手・指データ</span>
        </div>
        <div class="stat-cell">
          <span class="stat-value">${numericCount}</span>
          <span class="stat-label">cm実測ランク</span>
        </div>
      </div>
      <div class="status-footer-meta">
        <span>最終更新: ${formatDateJp(vault.lastUpdated)}</span>
        <span>方式: ${escapeHtml(modeLabel(latestLog?.mode))}</span>
      </div>
    </section>

    ${
      !isStandalone && !installTipDismissed
        ? `
      <aside class="ios-install-banner" id="ios-install-banner">
        <div>
          <strong>iPhoneホーム画面に追加できます</strong><br>
          Safari下部の共有ボタン（□↑）→「ホーム画面に追加」を選ぶと、ロック付き専用アプリとして起動できます。
        </div>
        <button type="button" class="icon-pill-btn" id="dismiss-install-tip">閉じる</button>
      </aside>
    `
        : ""
    }

    <div class="section-heading-row">
      <h2 class="section-heading">注目の「くすぐる側」ピックアップ</h2>
      <button type="button" class="source-link" data-jump-tab="tickle">すべて見る →</button>
    </div>
    ${latestTickles.map((item) => renderTickleCard(item, Boolean(bookmarks && bookmarks.has(item.id)), profiles)).join("")}

    <div class="section-heading-row">
      <h2 class="section-heading">総合適性ランキング TOP3</h2>
      <button type="button" class="source-link" data-jump-tab="aptitude">9パターン別 →</button>
    </div>
    ${rankOverall(aptEntries || [])
      .slice(0, 3)
      .map(
        (e, i) => `
      <article class="card rank-card" data-detail-type="celeb" data-id="${escapeHtml(e.name)}" tabindex="0" role="button">
        <div class="rank-row">
          <div class="rank-medal rank-${i + 1}">${i + 1}</div>
          ${avatarHtml(e.name, profiles, "md")}
          <div class="rank-info">
            <h3 class="celebrity-name">${escapeHtml(e.name)}</h3>
            <div class="badge-row">${precisionBadge(e.hand)}<span class="badge">くすぐる実績 ${e.tickleCount}件</span></div>
          </div>
          <div class="rank-metric-col">
            <div class="rank-value">${e.overall} pt</div>
            <div class="rank-delta">9パターン平均</div>
          </div>
        </div>
      </article>`
      )
      .join("")}

    <div class="section-heading-row">
      <h2 class="section-heading">手の大きさ トップ実測値</h2>
      <button type="button" class="source-link" data-jump-tab="hands">ランキングへ →</button>
    </div>
    ${topHands
      .map((item, i) => {
        const avg = Number(benchmarks.handLengthAvgCm) || 17.1;
        const delta = item.handLengthCm - avg;
        const deltaStr = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} cm`;
        return `
        <article class="card rank-card" data-detail-type="hand" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
          <div class="rank-row">
            <div class="rank-medal rank-${i + 1}">${i + 1}</div>
            ${avatarHtml(item.celebrity, profiles, "md")}
            <div class="rank-info">
              <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
              <div class="badge-row">
                <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
                ${item.heightCm ? `<span class="badge">身長 ${item.heightCm} cm</span>` : ""}
              </div>
            </div>
            <div class="rank-metric-col">
              <div class="rank-value">${item.handLengthCm.toFixed(1)} cm</div>
              <div class="rank-delta">平均比 ${deltaStr}</div>
            </div>
          </div>
        </article>
      `;
      })
      .join("")}
  `;
}

export function renderTickleTab({ mergedTickle, state, bookmarks, profiles }) {
  const chips = [
    { key: "all", label: "すべて" },
    { key: "male_work", label: "男性くすぐり・動画" },
    { key: "ラジオ", label: "ラジオ" },
    { key: "TV・配信", label: "TV・配信" },
    { key: "発言・セリフ", label: "発言・セリフ" },
    { key: "メンバー間", label: "メンバー間" },
    { key: "saved", label: "お気に入り" },
  ];

  const q = (state.tickleSearch || "").trim().toLowerCase();
  const filtered = mergedTickle.filter((item) => {
    if (state.tickleFilter === "saved" && !bookmarks.has(item.id)) return false;
    if (state.tickleFilter === "male_work" && item.genre !== "male_target_work") return false;
    if (state.tickleFilter !== "all" && state.tickleFilter !== "saved" && state.tickleFilter !== "male_work") {
      const tagMatch = (item.tags || []).some((t) => t.includes(state.tickleFilter));
      const mediaMatch = String(item.media || "").includes(state.tickleFilter);
      if (!tagMatch && !mediaMatch) return false;
    }
    if (q) {
      const hay = [
        item.celebrity,
        item.profession,
        item.target,
        item.quote,
        item.summary,
        item.media,
        ...(item.tags || []),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="reassurance-strip">✓ 女性が「くすぐる側」のみ厳選（男性をくすぐる作品を含む）</div>
    <div class="search-box-wrap">
      <input
        id="tickle-search"
        class="search-input"
        type="search"
        placeholder="名前・番組・エピソードを検索…"
        value="${escapeHtml(state.tickleSearch || "")}"
      />
    </div>
    <div class="chip-scroll" role="tablist" aria-label="エピソード絞り込み">
      ${chips
        .map(
          (c) => `
        <button
          type="button"
          class="chip-btn ${state.tickleFilter === c.key ? "active" : ""}"
          data-tickle-filter="${escapeHtml(c.key)}"
        >${escapeHtml(c.label)}</button>
      `
        )
        .join("")}
    </div>
    ${
      filtered.length
        ? filtered.map((item) => renderTickleCard(item, bookmarks.has(item.id), profiles)).join("")
        : `<div class="empty-state">該当するエピソードがありません。検索条件を変更してください。</div>`
    }
  `;
}

export function renderHandsTab({ vault, mergedHands, state, profiles }) {
  const benchmarks = vault.benchmarks || {
    handLengthAvgCm: 17.1,
    middleFingerAvgCm: 7.3,
    handWidthAvgCm: 7.4,
    handToHeightRatioAvgPct: 10.8,
  };

  const metricTabs = [
    { key: "handLength", label: "手の大きさ" },
    { key: "middleFinger", label: "指の長さ" },
    { key: "ratio", label: "身長比 (%)" },
    { key: "qualitative", label: "エピソード" },
  ];

  const isDesc = state.handSortOrder !== "asc";
  const metric = state.handMetric || "handLength";

  let rankedHtml = "";
  let compareHtml = "";

  if (metric === "handLength" || metric === "middleFinger") {
    const isHand = metric === "handLength";
    const field = isHand ? "handLengthCm" : "middleFingerCm";
    const avg = isHand ? Number(benchmarks.handLengthAvgCm) || 17.1 : Number(benchmarks.middleFingerAvgCm) || 7.3;
    const minScale = isHand ? 14.0 : 5.5;
    const maxScale = isHand ? 22.0 : 10.5;
    const userVal = isHand ? Number(state.userHandCm || 17.1) : Number(state.userFingerCm || 7.3);

    const includeMin = state.includeMin !== false;
    const rows = mergedHands
      .map((h) => ({ h, v: isHand ? handValue(h, includeMin) : fingerValue(h, includeMin) }))
      .filter((r) => r.v)
      .sort((a, b) => (isDesc ? b.v.cm - a.v.cm : a.v.cm - b.v.cm));

    const measuredRows = rows.filter((r) => r.v.kind === "measured");
    const higherCount = measuredRows.filter((r) => r.v.cm > userVal).length;
    const lowerCount = measuredRows.filter((r) => r.v.cm < userVal).length;
    const projectedRank = isDesc ? higherCount + 1 : lowerCount + 1;
    const userDelta = userVal - avg;

    if (state.compareOpen) {
      compareHtml = `
        <div class="compare-panel">
          <div class="compare-top">
            <strong>自分のサイズと比較（${isHand ? "手の長さ" : "中指の長さ"}）</strong>
            <span class="rank-delta" id="compare-val-label">${userVal.toFixed(1)} cm</span>
          </div>
          <input
            id="compare-slider"
            class="compare-slider"
            type="range"
            min="${minScale}"
            max="${maxScale}"
            step="0.1"
            value="${userVal.toFixed(1)}"
          />
          <div class="compare-result" id="compare-result-text">
            実測データ ${measuredRows.length} 名中 <strong>${projectedRank} 位相当</strong>
            （日本人女性平均 ${avg.toFixed(1)} cm 比 ${userDelta >= 0 ? "+" : ""}${userDelta.toFixed(1)} cm）
          </div>
        </div>
      `;
    }

    const avgPct = Math.min(96, Math.max(4, ((avg - minScale) / (maxScale - minScale)) * 100));

    rankedHtml = rows.length
      ? rows
          .map(({ h: item, v }, idx) => {
            const val = v.cm;
            const delta = val - avg;
            const pct = Math.min(100, Math.max(8, ((val - minScale) / (maxScale - minScale)) * 100));
            const rankNum = idx + 1;
            const medalClass = rankNum <= 3 ? `rank-${rankNum}` : "";
            const safeUrl = safeHttpUrl(item.sourceUrl);

            return `
            <article class="card rank-card" data-detail-type="hand" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
              <div class="rank-row">
                <div class="rank-medal ${medalClass}">${rankNum}</div>
                ${avatarHtml(item.celebrity, profiles, "md")}
                <div class="rank-info">
                  <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
                  <div class="badge-row">
                    <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
                    ${item.heightCm ? `<span class="badge">身長 ${item.heightCm} cm</span>` : ""}
                    <span class="badge ${{ measured: "badge-success", reported: "badge-accent", converted: "badge-accent", min: "badge-min" }[v.kind]}">${{ measured: "実測", reported: "報告値", converted: "換算値", min: "下限目安" }[v.kind]}</span>
                    ${item.isCustom ? `<span class="badge badge-success">マイ追加</span>` : ""}
                  </div>
                </div>
                <div class="rank-metric-col">
                  <div class="rank-value ${v.kind === "min" ? "rank-value-min" : ""}">${valueText(v)}</div>
                  <div class="rank-delta">平均比 ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} cm</div>
                </div>
              </div>
              <div class="scale-bar-wrap" aria-hidden="true">
                <div class="scale-bar-fill" style="width: ${pct.toFixed(1)}%"></div>
                <div class="scale-avg-tick" style="left: ${avgPct.toFixed(1)}%" title="日本人女性平均 ${avg.toFixed(1)} cm"></div>
              </div>
              <div class="scale-labels">
                <span>${minScale.toFixed(0)} cm</span>
                <span>平均 ${avg.toFixed(1)} cm</span>
                <span>${maxScale.toFixed(0)} cm</span>
              </div>
              <p class="card-summary" style="margin-top:8px;">${escapeHtml(item.episode)}</p>
              ${v.kind === "min" && item.minBasis ? `<p class="min-basis">下限目安の根拠: ${escapeHtml(item.minBasis)}</p>` : ""}
              ${v.kind === "converted" || v.kind === "reported" ? `<p class="min-basis">${escapeHtml(v.label)}（参考値）</p>` : ""}
              <div class="card-footer-row">
                <span>${escapeHtml(item.measurementMethod || "公表値")}</span>
                ${
                  safeUrl
                    ? `<a class="source-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" data-stop-card="1">出典 ↗</a>`
                    : ""
                }
              </div>
            </article>
          `;
          })
          .join("")
      : `<div class="empty-state">該当する数値データがまだありません。</div>`;
  } else if (metric === "ratio") {
    const avgRatio = Number(benchmarks.handToHeightRatioAvgPct) || 10.8;
    const rows = mergedHands
      .filter((h) => typeof h.handLengthCm === "number" && typeof h.heightCm === "number" && h.heightCm > 0)
      .map((h) => ({ ...h, ratioPct: (h.handLengthCm / h.heightCm) * 100 }))
      .sort((a, b) => (isDesc ? b.ratioPct - a.ratioPct : a.ratioPct - b.ratioPct));

    rankedHtml = rows.length
      ? rows
          .map((item, idx) => {
            const rankNum = idx + 1;
            const medalClass = rankNum <= 3 ? `rank-${rankNum}` : "";
            const delta = item.ratioPct - avgRatio;
            const pct = Math.min(100, Math.max(12, ((item.ratioPct - 9.0) / 3.5) * 100));
            const avgPct = ((avgRatio - 9.0) / 3.5) * 100;
            return `
            <article class="card rank-card" data-detail-type="hand" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
              <div class="rank-row">
                <div class="rank-medal ${medalClass}">${rankNum}</div>
                ${avatarHtml(item.celebrity, profiles, "md")}
                <div class="rank-info">
                  <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
                  <div class="badge-row">
                    <span class="badge">手 ${item.handLengthCm.toFixed(1)} cm</span>
                    <span class="badge">身長 ${item.heightCm.toFixed(0)} cm</span>
                  </div>
                </div>
                <div class="rank-metric-col">
                  <div class="rank-value">${item.ratioPct.toFixed(2)}%</div>
                  <div class="rank-delta">平均比 ${delta >= 0 ? "+" : ""}${delta.toFixed(2)}%</div>
                </div>
              </div>
              <div class="scale-bar-wrap" aria-hidden="true">
                <div class="scale-bar-fill" style="width: ${pct.toFixed(1)}%"></div>
                <div class="scale-avg-tick" style="left: ${avgPct.toFixed(1)}%"></div>
              </div>
              <div class="scale-labels">
                <span>9.0%</span>
                <span>標準目安 ${avgRatio.toFixed(1)}%</span>
                <span>12.5%</span>
              </div>
            </article>
          `;
          })
          .join("")
      : `<div class="empty-state">身長と手長の両方が判明しているデータが不足しています。</div>`;
  } else {
    const filterKey = state.qualFilter || "all";
    const qualRows = mergedHands.filter((h) => {
      if (filterKey === "all") return true;
      return h.sizeCategory === filterKey;
    });
    rankedHtml = `
      <div class="chip-scroll">
        ${[
          { k: "all", l: "すべて" },
          { k: "large", l: "大きめ" },
          { k: "long_fingers", l: "指長め" },
          { k: "small", l: "小さめ" },
          { k: "average", l: "平均・手比べ" },
        ]
          .map(
            (c) =>
              `<button type="button" class="chip-btn ${filterKey === c.k ? "active" : ""}" data-qual-filter="${c.k}">${c.l}</button>`
          )
          .join("")}
      </div>
      ${qualRows
        .map((item) => {
          const safeUrl = safeHttpUrl(item.sourceUrl);
          return `
          <article class="card rank-card" data-detail-type="hand" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
            <div class="card-header-row">
              ${avatarHtml(item.celebrity, profiles, "md")}
              <div class="card-header-main">
                <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
                <div class="badge-row">
                  <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
                  <span class="badge badge-accent">${sizeCategoryLabel(item.sizeCategory)}</span>
                  ${precisionBadge(item)}
                  ${item.handLengthCm ? `<span class="badge">手長 ${item.handLengthCm.toFixed(1)} cm</span>` : ""}
                  ${item.middleFingerCm ? `<span class="badge">中指 ${item.middleFingerCm.toFixed(1)} cm</span>` : ""}
                  ${!item.handLengthCm && item.estimatedMinHandCm ? `<span class="badge badge-min">手長 ≥ ${item.estimatedMinHandCm.toFixed(1)} cm</span>` : ""}
                  ${item.indexFingerCm ? `<span class="badge">人差し指 ${item.indexFingerCm.toFixed(1)} cm</span>` : ""}
                  ${item.reportedFingerCm ? `<span class="badge">指 ${item.reportedFingerCm.toFixed(1)} cm（報告値）</span>` : ""}
                  ${item.isCustom ? `<span class="badge badge-success">マイ追加</span>` : ""}
                </div>
              </div>
            </div>
            <p class="card-summary" style="margin-top:10px;">${escapeHtml(item.episode)}</p>
            <div class="card-footer-row">
              <span>${escapeHtml(item.measurementMethod || "サイズ話題")}</span>
              ${
                safeUrl
                  ? `<a class="source-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" data-stop-card="1">出典 ↗</a>`
                  : ""
              }
            </div>
          </article>
        `;
        })
        .join("")}
    `;
  }

  return `
    <div class="segmented-control" role="tablist" aria-label="ランキング指標切替">
      ${metricTabs
        .map(
          (m) => `
        <button
          type="button"
          class="segment-btn ${metric === m.key ? "active" : ""}"
          data-hand-metric="${m.key}"
        >${m.label}</button>
      `
        )
        .join("")}
    </div>
    ${
      metric !== "qualitative"
        ? `
      <div class="ranking-toolbar">
        <button type="button" class="btn-secondary" id="toggle-hand-sort">
          並び替え: ${isDesc ? "大きい順（長い順）" : "小さい順（短い順）"}
        </button>
        ${
          metric === "handLength" || metric === "middleFinger"
            ? `<button type="button" class="btn-secondary ${state.includeMin !== false ? "btn-on" : ""}" id="toggle-include-min">下限目安（最低値）も含める: ${state.includeMin !== false ? "ON" : "OFF"}</button>`
            : ""
        }
        ${
          metric === "handLength" || metric === "middleFinger"
            ? `<button type="button" class="btn-secondary" id="toggle-compare-panel">${state.compareOpen ? "比較を閉じる" : "自分の手と比較"}</button>`
            : ""
        }
      </div>
    `
        : ""
    }
    ${compareHtml}
    ${metric === "handLength" || metric === "middleFinger" ? `<p class="legend-line"><span class="badge badge-success">実測</span> 公表・計測された数値　<span class="badge badge-accent">報告値/換算値</span> 二次情報・人差し指からの換算　<span class="badge badge-min">下限目安</span> 「大きい」等の証言から保守的に置いた最低値（≥）</p>` : ""}
    ${rankedHtml}
    ${
      (vault.watchlist || []).length
        ? `<div class="section-heading-row"><h2 class="section-heading">調査中リスト</h2><span class="section-caption">一次情報待ち</span></div>
           <div class="card">${(vault.watchlist || [])
             .map(
               (w) => `<div class="log-item"><div class="log-head"><strong>${escapeHtml(w.name)}</strong></div><div class="log-meta">${escapeHtml(w.note)}</div></div>`
             )
             .join("")}</div>`
        : ""
    }
  `;
}

export function renderAptitudeTab({ entries, state, profiles }) {
  const style = state.aptStyle || "sawasawa";
  const zone = state.aptZone || "armpit";
  const ranked = rankCell(entries, style, zone);
  const styleMeta = STYLES.find((s) => s.key === style);
  const zoneMeta = ZONES.find((z) => z.key === zone);
  const top = ranked[0]?.score || 1;

  const matrix = `
    <div class="apt-matrix" role="group" aria-label="スタイル×部位 マトリクス">
      <div class="apt-cell apt-corner"></div>
      ${ZONES.map((z) => `<div class="apt-cell apt-head">${escapeHtml(z.label)}</div>`).join("")}
      ${STYLES.map(
        (st) => `
        <div class="apt-cell apt-head apt-side">${escapeHtml(st.label)}</div>
        ${ZONES.map((z) => {
          const best = rankCell(entries, st.key, z.key)[0];
          const active = st.key === style && z.key === zone;
          return `<button type="button" class="apt-cell apt-pick ${active ? "active" : ""}" data-apt-cell="${st.key}:${z.key}" aria-pressed="${active}">
            <span class="apt-pick-name">${escapeHtml(best ? best.entry.name : "—")}</span>
            <span class="apt-pick-score">${best ? best.score : 0}</span>
          </button>`;
        }).join("")}`
      ).join("")}
    </div>`;

  return `
    <div class="reassurance-strip">手の大きさ・指の長さ・手技の素養・くすぐる実績を合成した、編集部独自の推定スコアです（娯楽目的・断定ではありません）</div>
    <div class="section-heading-row"><h2 class="section-heading">各セルの1位</h2><span class="section-caption">タップで切替</span></div>
    ${matrix}
    <div class="segmented-control" role="tablist" aria-label="スタイル">
      ${STYLES.map((st) => `<button type="button" class="segment-btn ${st.key === style ? "active" : ""}" data-apt-style="${st.key}">${escapeHtml(st.label)}</button>`).join("")}
    </div>
    <div class="segmented-control" role="tablist" aria-label="部位" style="margin-top:8px;">
      ${ZONES.map((z) => `<button type="button" class="segment-btn ${z.key === zone ? "active" : ""}" data-apt-zone="${z.key}">${escapeHtml(z.label)}</button>`).join("")}
    </div>
    <div class="apt-selected">
      <strong>${escapeHtml(styleMeta.label)} × ${escapeHtml(zoneMeta.label)}</strong>
      <span>${escapeHtml(styleMeta.desc)}。${escapeHtml(zoneMeta.note)}。</span>
    </div>
    ${ranked
      .map(({ rank, entry, score }) => {
        const f = entry.features;
        return `
        <article class="card rank-card" data-detail-type="celeb" data-id="${escapeHtml(entry.name)}" tabindex="0" role="button">
          <div class="rank-row">
            <div class="rank-medal ${rank <= 3 ? `rank-${rank}` : ""}">${rank}</div>
            ${avatarHtml(entry.name, profiles, "md")}
            <div class="rank-info">
              <h3 class="celebrity-name">${escapeHtml(entry.name)}</h3>
              <div class="badge-row">
                ${precisionBadge(entry.hand)}
                ${f.hv ? `<span class="badge">手 ${f.hv.kind === "min" ? "≥ " : ""}${f.hv.cm.toFixed(1)} cm</span>` : ""}
                ${f.fv ? `<span class="badge">指 ${f.fv.kind === "min" ? "≥ " : f.fv.kind === "converted" ? "≈ " : ""}${f.fv.cm.toFixed(1)} cm</span>` : ""}
                ${entry.tickleCount ? `<span class="badge badge-accent">実績 ${entry.tickleCount}件${entry.maleWorkCount ? `（男性くすぐり作品 ${entry.maleWorkCount}）` : ""}</span>` : ""}
              </div>
            </div>
            <div class="rank-metric-col">
              <div class="rank-value">${score} pt</div>
            </div>
          </div>
          <div class="scale-bar-wrap" aria-hidden="true"><div class="scale-bar-fill" style="width:${Math.max(6, (score / Math.max(top, 1)) * 100).toFixed(1)}%"></div></div>
          <p class="card-summary" style="margin-top:8px;">${escapeHtml(entry.reasons[style][zone])}</p>
        </article>`;
      })
      .join("")}
    <details class="guide-details card" style="margin-top:12px;">
      <summary>スコアの算出方法</summary>
      <ol>
        <li><strong>手の大きさ</strong>：手長（実測 → 下限目安 → 大きさ区分の順）を16.0〜20.5cmで0〜1に換算。</li>
        <li><strong>指の長さ</strong>：中指（実測）→ 報告値 → 人差し指×1.11の換算 → 下限目安の順。6.8〜9.0cmで0〜1。データがなければ手の大きさ×0.8で推定。</li>
        <li><strong>手技の素養</strong>：ハンドモデル・ピアノ・牌さばき等、出典付きの特技1件につき+0.34（上限1）。</li>
        <li><strong>くすぐる実績</strong>：「くすぐる側」の発言・出演実績1件につき+0.5、男性をくすぐる作品は+0.7（上限1）。</li>
        <li>スタイルごとに重みを変更（さわさわ＝指の長さ重視／こちょこちょ＝実績・指の速さ重視／モミモミ＝手の大きさ重視）。部位で微調整（腋の下＝指の長さ／肋骨＝指の独立性／脇腹＝手の大きさ）。</li>
        <li>新しく調査された人物・数値は、次回アンロック時に自動で再計算されます。</li>
      </ol>
    </details>
  `;
}

export function renderSettingsTab({ vault, settings, customCount }) {
  const logs = (vault.researchLog || []).slice(0, 15);
  return `
    <div class="card settings-group">
      <h2 class="section-heading">表示・セキュリティ設定</h2>
      <div class="setting-row">
        <div>
          <div class="setting-label">外観テーマ</div>
          <div class="setting-desc">iPhoneのダークモード連動または固定</div>
        </div>
        <select id="setting-theme" class="select-control">
          <option value="auto" ${settings.theme === "auto" ? "selected" : ""}>システム連動</option>
          <option value="light" ${settings.theme === "light" ? "selected" : ""}>ライト</option>
          <option value="dark" ${settings.theme === "dark" ? "selected" : ""}>ダーク</option>
        </select>
      </div>
      <div class="setting-row">
        <div>
          <div class="setting-label">自動ロック</div>
          <div class="setting-desc">アプリを閉じた・切り替えた後の再ロック</div>
        </div>
        <select id="setting-autolock" class="select-control">
          <option value="immediate" ${settings.autoLock === "immediate" ? "selected" : ""}>バックグラウンド即時</option>
          <option value="5m" ${settings.autoLock === "5m" ? "selected" : ""}>5分後</option>
          <option value="30m" ${settings.autoLock === "30m" ? "selected" : ""}>30分後</option>
          <option value="manual" ${settings.autoLock === "manual" ? "selected" : ""}>手動のみ</option>
        </select>
      </div>
      <button type="button" class="btn-primary" id="settings-lock-now">今すぐロックする</button>
    </div>

    <div class="card settings-group" style="margin-top:12px;">
      <h2 class="section-heading">マイメモ / 独自データ追加</h2>
      <p class="setting-desc" style="margin:0;">
        この端末のローカルストレージに独自の発見を追加し、一覧やランキングに統合できます（現在のローカル追加: ${customCount}件）。
      </p>
      <div class="form-row-2">
        <button type="button" class="btn-secondary" id="open-add-tickle">＋ くすぐり追加</button>
        <button type="button" class="btn-secondary" id="open-add-hand">＋ 手・指を追加</button>
      </div>
      <button type="button" class="btn-secondary" id="export-custom-json">ローカル追加分をJSON書き出し</button>
    </div>

    <div class="card" style="margin-top:12px;">
      <details class="guide-details">
        <summary>パスワード変更・毎日のAI自動リサーチ有効化手順</summary>
        <ol>
          <li>リポジトリの <strong>Settings → Secrets and variables → Actions</strong> を開きます。</li>
          <li><strong>初期パスワードを変更する場合：</strong> GitHub Actions の <code>Rotate Vault Password</code> ワークフローを実行して新しいパスワードで暗号化し直し、その後 Secret <code>PORTAL_PASSWORD</code> を同じ新しいパスワードへ更新します。</li>
          <li><strong>高精度AIリサーチ（Gemini検索連動）を有効にする場合：</strong> Google AI Studio で無料枠の API キーを発行し、Secret <code>GEMINI_API_KEY</code> に登録します（未設定時は無料の RSS + Wikipedia 自動収集が稼働します）。</li>
          <li><strong>iPhoneホーム画面に追加：</strong> Safari の共有メニューから「ホーム画面に追加」を実行してください。</li>
        </ol>
      </details>
    </div>

    <div class="section-heading-row">
      <h2 class="section-heading">自動リサーチ実行ログ</h2>
      <span class="section-caption">直近 ${logs.length} 件</span>
    </div>
    <div class="card">
      ${
        logs.length
          ? logs
              .map(
                (log) => `
          <div class="log-item">
            <div class="log-head">
              <span>${formatDateJp(log.runAt)}</span>
              <span class="badge ${log.status === "ok" ? "badge-success" : ""}">${escapeHtml(log.status || "ok")}</span>
            </div>
            <div class="log-meta">
              方式: ${escapeHtml(modeLabel(log.mode))} (${escapeHtml(log.modelUsed || "—")})<br>
              新規追加: くすぐる側 +${Number(log.addedTickle || 0)} / 手・指 +${Number(log.addedHands || 0)} / 除外 ${Number(log.filteredOut || 0)}<br>
              ${escapeHtml(log.note || "")}
            </div>
          </div>
        `
              )
              .join("")
          : `<div class="empty-state">ログはまだありません。</div>`
      }
    </div>
  `;
}

function miniMatrixHtml(entry) {
  if (!entry) return "";
  return `
    <div class="mini-matrix" role="table" aria-label="3×3 適性スコア">
      <div class="mm-cell mm-corner"></div>
      ${ZONES.map((z) => `<div class="mm-cell mm-head">${escapeHtml(z.label)}</div>`).join("")}
      ${STYLES.map(
        (st) => `
        <div class="mm-cell mm-head mm-side">${escapeHtml(st.label.replace("系", ""))}</div>
        ${ZONES.map((z) => {
          const sc = entry.scores[st.key][z.key];
          return `<div class="mm-cell mm-score" style="--heat:${Math.min(100, sc)}%">${sc}</div>`;
        }).join("")}`
      ).join("")}
    </div>`;
}

function handPhotoBlock(profile) {
  const photo = profile && safeHttpUrl(profile.handPhotoUrl);
  const links = ((profile && profile.handPhotoLinks) || []).filter((l) => safeHttpUrl(l.url));
  if (!photo && !links.length) {
    return `<div class="hand-photo-block"><div class="hand-photo-title">手元の写真</div><p class="min-basis">手がはっきり写った写真はまだ見つかっていません。見つかり次第、毎日の自動リサーチで追加します。</p></div>`;
  }
  const first = links[0] ? safeHttpUrl(links[0].url) : photo;
  return `
    <div class="hand-photo-block">
      <div class="hand-photo-title">手元の写真・ビジュアル参照</div>
      ${
        photo
          ? `<a class="hand-photo-card" href="${escapeHtml(first)}" target="_blank" rel="noopener noreferrer">
               <img class="hand-photo-img" src="${escapeHtml(photo)}" alt="手元の写真（出典ページのサムネイル）" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
               <span class="hand-photo-cap">出典ページの写真（手元が写っています）↗</span>
             </a>`
          : ""
      }
      <div class="hand-link-list">
        ${links
          .map(
            (l) =>
              `<a class="btn-secondary hand-link" href="${escapeHtml(safeHttpUrl(l.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
          )
          .join("")}
      </div>
    </div>`;
}

function creditLine(profile) {
  if (!profile || !profile.photoUrl) return "";
  const url = safeHttpUrl(profile.photoCreditUrl);
  return `<p class="photo-credit">顔写真: ${
    url
      ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(profile.photoCredit || "Wikipedia")}</a>`
      : escapeHtml(profile.photoCredit || "Wikipedia")
  }（各ライセンスに従い表示）</p>`;
}

export function renderDetailSheet(type, item, ctx = {}) {
  const profile = ctx.profile || null;
  const entry = ctx.entry || null;
  const profiles = profile ? { [baseName(item.celebrity || item.name)]: profile } : {};
  const safeUrl = safeHttpUrl(item.sourceUrl);
  if (type === "celeb" && entry) {
    return `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <div class="sheet-title-row">
          ${avatarHtml(entry.name, profiles, "lg")}
          <div>
            <h2 class="celebrity-name" style="font-size:1.2rem;">${escapeHtml(entry.name)}</h2>
            <div class="badge-row">${precisionBadge(entry.hand)}<span class="badge">総合 ${entry.overall} pt</span><span class="badge">くすぐる実績 ${entry.tickleCount}件</span></div>
          </div>
        </div>
        <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
      </div>
      <div class="sheet-section-title">3×3 適性スコア（スタイル × 部位）</div>
      ${miniMatrixHtml(entry)}
      ${entry.hand ? `<p class="card-summary" style="margin-top:12px;">${escapeHtml(entry.hand.episode)}</p>` : ""}
      ${handPhotoBlock(profile)}
      ${creditLine(profile)}
    `;
  }
  if (type === "tickle") {
    return `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <div class="sheet-title-row">
          ${avatarHtml(item.celebrity, profiles, "lg")}
          <div>
          <h2 class="celebrity-name" style="font-size:1.2rem;">${escapeHtml(item.celebrity)}</h2>
          <div class="badge-row">
            <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
            <span class="badge badge-accent">くすぐる側（能動）</span>
            ${item.genre === "male_target_work" ? `<span class="badge badge-work">男性くすぐり作品</span>` : ""}
            <span class="badge">相手: ${escapeHtml(item.target || "周囲")}</span>
          </div>
          </div>
        </div>
        <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
      </div>
      ${item.quote ? `<blockquote class="quote-block" style="margin-top:16px;">「${escapeHtml(item.quote)}」</blockquote>` : ""}
      <p class="card-summary" style="margin-top:12px;font-size:0.95rem;">${escapeHtml(item.summary)}</p>
      <div class="card-footer-row" style="margin-top:16px;">
        <span>媒体: ${escapeHtml(item.media || "—")} ・ 日付: ${formatShortDate(item.publishedDate || item.discoveredAt)}</span>
      </div>
      <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
        ${
          safeUrl
            ? `<a class="btn-primary" style="text-decoration:none;flex:1;" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">一次出典記事を開く ↗</a>`
            : ""
        }
        ${
          item.isCustom
            ? `<button type="button" class="btn-secondary" data-delete-custom="tickle" data-delete-id="${escapeHtml(item.id)}">このメモを削除</button>`
            : ""
        }
      </div>
      ${entry ? `<div class="sheet-section-title">この人の適性スコア（3×3）</div>${miniMatrixHtml(entry)}` : ""}
      ${profile ? handPhotoBlock(profile) : ""}
      ${creditLine(profile)}
    `;
  }

  return `
    <div class="sheet-handle"></div>
    <div class="sheet-header">
      <div class="sheet-title-row">
        ${avatarHtml(item.celebrity, profiles, "lg")}
        <div>
        <h2 class="celebrity-name" style="font-size:1.2rem;">${escapeHtml(item.celebrity)}</h2>
        <div class="badge-row">
          <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
          <span class="badge badge-accent">${sizeCategoryLabel(item.sizeCategory)}</span>
          ${precisionBadge(item)}
          ${item.heightCm ? `<span class="badge">身長 ${item.heightCm.toFixed(1)} cm</span>` : ""}
        </div>
        </div>
      </div>
      <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
    </div>
    <div class="stats-strip" style="margin-top:14px;">
      <div class="stat-cell">
        <span class="stat-value">${valueText(handValue(item, true))}</span>
        <span class="stat-label">手の大きさ</span>
      </div>
      <div class="stat-cell">
        <span class="stat-value">${valueText(fingerValue(item, true))}</span>
        <span class="stat-label">指の長さ</span>
      </div>
      <div class="stat-cell">
        <span class="stat-value">${
          item.handLengthCm && item.heightCm
            ? `${((item.handLengthCm / item.heightCm) * 100).toFixed(2)}%`
            : "—"
        }</span>
        <span class="stat-label">身長比</span>
      </div>
    </div>
    <p class="card-summary" style="margin-top:14px;font-size:0.95rem;">${escapeHtml(item.episode)}</p>
    ${item.minBasis ? `<p class="min-basis">下限目安の根拠: ${escapeHtml(item.minBasis)}</p>` : ""}
    <div class="card-footer-row" style="margin-top:14px;">
      <span>計測方法: ${escapeHtml(item.measurementMethod || "—")} ・ 更新: ${formatShortDate(item.updatedAt)}</span>
    </div>
    <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      ${
        safeUrl
          ? `<a class="btn-primary" style="text-decoration:none;flex:1;" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">一次出典記事を開く ↗</a>`
          : ""
      }
      ${
        item.isCustom
          ? `<button type="button" class="btn-secondary" data-delete-custom="hands" data-delete-id="${escapeHtml(item.id)}">このメモを削除</button>`
          : ""
      }
    </div>
    ${entry ? `<div class="sheet-section-title">この人の適性スコア（3×3）</div>${miniMatrixHtml(entry)}` : ""}
    ${handPhotoBlock(profile)}
    ${creditLine(profile)}
  `;
}

export function renderAddCustomSheet(kind) {
  if (kind === "tickle") {
    return `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h2 class="celebrity-name">くすぐる側エピソードを追加</h2>
        <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
      </div>
      <form id="custom-entry-form" data-kind="tickle" class="form-grid">
        <label class="form-label">女性芸能人名（必須）
          <input class="form-input" name="celebrity" required placeholder="例: 〇〇" />
        </label>
        <div class="form-row-2">
          <label class="form-label">職業
            <input class="form-input" name="profession" placeholder="女優 / アイドル / 声優" value="女優・アイドル" />
          </label>
          <label class="form-label">くすぐった相手
            <input class="form-input" name="target" required placeholder="例: メンバー / 共演者" />
          </label>
        </div>
        <label class="form-label">発言・セリフ引用
          <input class="form-input" name="quote" placeholder="例: 「こちょこちょして…」" />
        </label>
        <label class="form-label">エピソード要約（必須）
          <textarea class="form-textarea" name="summary" required placeholder="女性がくすぐる側のエピソード内容"></textarea>
        </label>
        <div class="form-row-2">
          <label class="form-label">番組・媒体
            <input class="form-input" name="media" placeholder="ラジオ / TV" />
          </label>
          <label class="form-label">出典URL（任意）
            <input class="form-input" name="sourceUrl" type="url" placeholder="https://..." />
          </label>
        </div>
        <button type="submit" class="btn-primary">この端末に保存する</button>
      </form>
    `;
  }

  return `
    <div class="sheet-handle"></div>
    <div class="sheet-header">
      <h2 class="celebrity-name">手・指データを追加</h2>
      <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
    </div>
    <form id="custom-entry-form" data-kind="hands" class="form-grid">
      <label class="form-label">女性芸能人名（必須）
        <input class="form-input" name="celebrity" required placeholder="例: 〇〇" />
      </label>
      <div class="form-row-2">
        <label class="form-label">職業
          <input class="form-input" name="profession" value="モデル・女優" />
        </label>
        <label class="form-label">身長 (cm)
          <input class="form-input" name="heightCm" type="number" step="0.1" min="135" max="195" placeholder="168.0" />
        </label>
      </div>
      <div class="form-row-2">
        <label class="form-label">手の大きさ (cm)
          <input class="form-input" name="handLengthCm" type="number" step="0.1" min="13" max="23" placeholder="18.5" />
        </label>
        <label class="form-label">中指の長さ (cm)
          <input class="form-input" name="middleFingerCm" type="number" step="0.1" min="5.5" max="11.5" placeholder="8.2" />
        </label>
      </div>
      <label class="form-label">特徴・測定エピソード（必須）
        <textarea class="form-textarea" name="episode" required placeholder="公表値や番組での計測エピソード"></textarea>
      </label>
      <label class="form-label">出典URL（任意）
        <input class="form-input" name="sourceUrl" type="url" placeholder="https://..." />
      </label>
      <button type="submit" class="btn-primary">この端末に保存する</button>
    </form>
  `;
}
