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

function sizeCategoryLabel(cat) {
  const map = {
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
  };
  return map[mode] || mode || "自動リサーチ";
}

function renderTickleCard(item, isSaved) {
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
        <div>
          <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
          <div class="badge-row">
            <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
            <span class="badge badge-accent">相手: ${escapeHtml(item.target || "共演者・周囲")}</span>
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

export function renderHomeTab({ vault, mergedTickle, mergedHands, installTipDismissed, bookmarks }) {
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
    ${latestTickles.map((item) => renderTickleCard(item, Boolean(bookmarks && bookmarks.has(item.id)))).join("")}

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

export function renderTickleTab({ mergedTickle, state, bookmarks }) {
  const chips = [
    { key: "all", label: "すべて" },
    { key: "ラジオ", label: "ラジオ" },
    { key: "TV・配信", label: "TV・配信" },
    { key: "発言・セリフ", label: "発言・セリフ" },
    { key: "メンバー間", label: "メンバー間" },
    { key: "saved", label: "お気に入り" },
  ];

  const q = (state.tickleSearch || "").trim().toLowerCase();
  const filtered = mergedTickle.filter((item) => {
    if (state.tickleFilter === "saved" && !bookmarks.has(item.id)) return false;
    if (state.tickleFilter !== "all" && state.tickleFilter !== "saved") {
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
    <div class="reassurance-strip">✓ 女性が「くすぐる側」のみ厳選収録</div>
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
        ? filtered.map((item) => renderTickleCard(item, bookmarks.has(item.id))).join("")
        : `<div class="empty-state">該当するエピソードがありません。検索条件を変更してください。</div>`
    }
  `;
}

export function renderHandsTab({ vault, mergedHands, state }) {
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

    const rows = mergedHands
      .filter((h) => typeof h[field] === "number")
      .sort((a, b) => (isDesc ? b[field] - a[field] : a[field] - b[field]));

    const higherCount = rows.filter((r) => r[field] > userVal).length;
    const lowerCount = rows.filter((r) => r[field] < userVal).length;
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
            実測データ ${rows.length} 名中 <strong>${projectedRank} 位相当</strong>
            （日本人女性平均 ${avg.toFixed(1)} cm 比 ${userDelta >= 0 ? "+" : ""}${userDelta.toFixed(1)} cm）
          </div>
        </div>
      `;
    }

    const avgPct = Math.min(96, Math.max(4, ((avg - minScale) / (maxScale - minScale)) * 100));

    rankedHtml = rows.length
      ? rows
          .map((item, idx) => {
            const val = item[field];
            const delta = val - avg;
            const pct = Math.min(100, Math.max(8, ((val - minScale) / (maxScale - minScale)) * 100));
            const rankNum = idx + 1;
            const medalClass = rankNum <= 3 ? `rank-${rankNum}` : "";
            const safeUrl = safeHttpUrl(item.sourceUrl);

            return `
            <article class="card rank-card" data-detail-type="hand" data-id="${escapeHtml(item.id)}" tabindex="0" role="button">
              <div class="rank-row">
                <div class="rank-medal ${medalClass}">${rankNum}</div>
                <div class="rank-info">
                  <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
                  <div class="badge-row">
                    <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
                    ${item.heightCm ? `<span class="badge">身長 ${item.heightCm} cm</span>` : ""}
                    ${item.isCustom ? `<span class="badge badge-success">マイ追加</span>` : ""}
                  </div>
                </div>
                <div class="rank-metric-col">
                  <div class="rank-value">${val.toFixed(1)} cm</div>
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
      : `<div class="empty-state">該当する数値実測データがまだありません。</div>`;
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
              <div>
                <h3 class="celebrity-name">${escapeHtml(item.celebrity)}</h3>
                <div class="badge-row">
                  <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
                  <span class="badge badge-accent">${sizeCategoryLabel(item.sizeCategory)}</span>
                  ${item.handLengthCm ? `<span class="badge">手長 ${item.handLengthCm.toFixed(1)} cm</span>` : ""}
                  ${item.middleFingerCm ? `<span class="badge">中指 ${item.middleFingerCm.toFixed(1)} cm</span>` : ""}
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
            ? `<button type="button" class="btn-secondary" id="toggle-compare-panel">${state.compareOpen ? "比較を閉じる" : "自分の手と比較"}</button>`
            : ""
        }
      </div>
    `
        : ""
    }
    ${compareHtml}
    ${rankedHtml}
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

export function renderDetailSheet(type, item) {
  const safeUrl = safeHttpUrl(item.sourceUrl);
  if (type === "tickle") {
    return `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <div>
          <h2 class="celebrity-name" style="font-size:1.2rem;">${escapeHtml(item.celebrity)}</h2>
          <div class="badge-row">
            <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
            <span class="badge badge-accent">くすぐる側（能動）</span>
            <span class="badge">相手: ${escapeHtml(item.target || "周囲")}</span>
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
    `;
  }

  return `
    <div class="sheet-handle"></div>
    <div class="sheet-header">
      <div>
        <h2 class="celebrity-name" style="font-size:1.2rem;">${escapeHtml(item.celebrity)}</h2>
        <div class="badge-row">
          <span class="badge">${escapeHtml(item.profession || "芸能人")}</span>
          <span class="badge badge-accent">${sizeCategoryLabel(item.sizeCategory)}</span>
          ${item.heightCm ? `<span class="badge">身長 ${item.heightCm.toFixed(1)} cm</span>` : ""}
        </div>
      </div>
      <button type="button" class="sheet-close-btn" id="close-sheet-btn" aria-label="閉じる">✕</button>
    </div>
    <div class="stats-strip" style="margin-top:14px;">
      <div class="stat-cell">
        <span class="stat-value">${item.handLengthCm ? `${item.handLengthCm.toFixed(1)} cm` : "—"}</span>
        <span class="stat-label">手の大きさ</span>
      </div>
      <div class="stat-cell">
        <span class="stat-value">${item.middleFingerCm ? `${item.middleFingerCm.toFixed(1)} cm` : "—"}</span>
        <span class="stat-label">中指の長さ</span>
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
