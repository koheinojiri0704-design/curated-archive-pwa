import { decryptVault } from "./crypto.js";
import { baseName, buildAptitude } from "./ranking.js";
import {
  formatDateJp,
  renderAptitudeTab,
  renderAddCustomSheet,
  renderDetailSheet,
  renderHandsTab,
  renderHomeTab,
  renderSettingsTab,
  renderTickleTab,
} from "./ui.js";

const STORAGE_SETTINGS = "archive_settings_v1";
const STORAGE_BOOKMARKS = "archive_bookmarks_v1";
const STORAGE_CUSTOM = "archive_custom_entries_v1";
const STORAGE_INSTALL_DISMISSED = "archive_install_tip_dismissed";

const TAB_TITLES = {
  home: "ホーム",
  tickle: "くすぐり",
  hands: "手・指ランキング",
  aptitude: "適性ランク",
  settings: "設定・ログ",
};

const appState = {
  unlocked: false,
  vault: null,
  encryptedEnvelope: null,
  activeTab: "home",
  tickleFilter: "all",
  tickleSearch: "",
  handMetric: "handLength",
  handSortOrder: "desc",
  qualFilter: "all",
  aptStyle: "sawasawa",
  aptZone: "armpit",
  includeMin: true,
  compareOpen: false,
  userHandCm: 17.1,
  userFingerCm: 7.3,
  hiddenAt: null,
  settings: loadSettings(),
  bookmarks: loadBookmarks(),
  custom: loadCustomEntries(),
  installTipDismissed: localStorage.getItem(STORAGE_INSTALL_DISMISSED) === "1",
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        theme: parsed.theme || "auto",
        autoLock: parsed.autoLock || "immediate",
      };
    }
  } catch {
    // ignore storage parse failure
  }
  return { theme: "auto", autoLock: "immediate" };
}

function saveSettings() {
  localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(appState.settings));
}

function loadBookmarks() {
  try {
    const raw = localStorage.getItem(STORAGE_BOOKMARKS);
    if (raw) return new Set(JSON.parse(raw));
  } catch {
    // ignore
  }
  return new Set();
}

function saveBookmarks() {
  localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify([...appState.bookmarks]));
}

function loadCustomEntries() {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        tickle: Array.isArray(parsed.tickle) ? parsed.tickle : [],
        hands: Array.isArray(parsed.hands) ? parsed.hands : [],
      };
    }
  } catch {
    // ignore
  }
  return { tickle: [], hands: [] };
}

function saveCustomEntries() {
  localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(appState.custom));
}

function applyTheme() {
  const theme = appState.settings.theme || "auto";
  const html = document.documentElement;
  if (theme === "light" || theme === "dark") {
    html.setAttribute("data-theme", theme);
  } else {
    html.removeAttribute("data-theme");
  }

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const effectiveDark = theme === "dark" || (theme === "auto" && prefersDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", effectiveDark ? "#111113" : "#F7F6F3");
  }
}

function getMergedTickle() {
  const base = appState.vault?.tickleEpisodes || [];
  return [...appState.custom.tickle, ...base];
}

function getMergedHands() {
  const base = appState.vault?.handRecords || [];
  return [...appState.custom.hands, ...base];
}

function lockVault() {
  appState.unlocked = false;
  appState.vault = null;
  appState.hiddenAt = null;
  const tabContent = document.getElementById("tab-content");
  if (tabContent) tabContent.innerHTML = "";
  closeSheet();
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("lock-screen").classList.remove("hidden");
  const pwInput = document.getElementById("unlock-password");
  if (pwInput) {
    pwInput.value = "";
    pwInput.type = "password";
  }
  const errEl = document.getElementById("lock-error");
  if (errEl) errEl.textContent = "";
}

function openSheet(html) {
  const backdrop = document.getElementById("sheet-backdrop");
  const panel = document.getElementById("sheet-panel");
  panel.innerHTML = html;
  backdrop.classList.remove("hidden");
}

function closeSheet() {
  const backdrop = document.getElementById("sheet-backdrop");
  const panel = document.getElementById("sheet-panel");
  if (backdrop) backdrop.classList.add("hidden");
  if (panel) panel.innerHTML = "";
}

function renderActiveTab() {
  if (!appState.unlocked || !appState.vault) return;

  const titleEl = document.getElementById("top-bar-title");
  if (titleEl) titleEl.textContent = TAB_TITLES[appState.activeTab] || "Private Archive";

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === appState.activeTab);
  });

  const container = document.getElementById("tab-content");
  const mergedTickle = getMergedTickle();
  const mergedHands = getMergedHands();
  const profiles = appState.vault.profiles || {};
  const aptEntries = buildAptitude({
    handRecords: mergedHands,
    tickleEpisodes: mergedTickle,
    profiles,
  });

  if (appState.activeTab === "home") {
    container.innerHTML = renderHomeTab({
      vault: appState.vault,
      mergedTickle,
      mergedHands,
      installTipDismissed: appState.installTipDismissed,
      bookmarks: appState.bookmarks,
      profiles,
      aptEntries,
    });
  } else if (appState.activeTab === "tickle") {
    container.innerHTML = renderTickleTab({
      mergedTickle,
      state: appState,
      bookmarks: appState.bookmarks,
      profiles,
    });
  } else if (appState.activeTab === "hands") {
    container.innerHTML = renderHandsTab({
      vault: appState.vault,
      mergedHands,
      state: appState,
      profiles,
    });
  } else if (appState.activeTab === "aptitude") {
    container.innerHTML = renderAptitudeTab({ entries: aptEntries, state: appState, profiles });
  } else if (appState.activeTab === "settings") {
    container.innerHTML = renderSettingsTab({
      vault: appState.vault,
      settings: appState.settings,
      customCount: appState.custom.tickle.length + appState.custom.hands.length,
    });
  }
}

async function loadEncryptedEnvelope() {
  for (const opts of [{ cache: "no-store" }, {}]) {
    try {
      const resp = await fetch("./data/vault.enc.json", opts);
      if (resp.ok) {
        const env = await resp.json();
        appState.encryptedEnvelope = env;
        return env;
      }
    } catch {
      // try next fetch option or cached envelope
    }
  }
  if (appState.encryptedEnvelope) {
    return appState.encryptedEnvelope;
  }
  throw new Error("暗号化データの取得に失敗しました。通信環境をご確認ください。");
}

async function fetchMeta() {
  const metaEl = document.getElementById("lock-meta");
  try {
    const res = await fetch("./data/meta.json", { cache: "no-store" });
    if (res.ok) {
      const meta = await res.json();
      if (metaEl && meta.lastUpdated) {
        metaEl.textContent = `最終アーカイブ同期: ${formatDateJp(meta.lastUpdated)}`;
      }
    }
  } catch {
    if (metaEl) metaEl.textContent = "オフラインキャッシュ待機中";
  }
  // Preload encrypted ciphertext (zero plaintext) so wrong-password retries and re-locks never fail
  loadEncryptedEnvelope().catch(() => {});
}

async function handleUnlockSubmit(event) {
  event.preventDefault();
  const input = document.getElementById("unlock-password");
  const btn = document.getElementById("unlock-submit-btn");
  const errEl = document.getElementById("lock-error");
  const card = document.getElementById("lock-card");
  const password = input.value;

  if (!password) {
    errEl.textContent = "パスコードを入力してください。";
    return;
  }

  btn.disabled = true;
  btn.textContent = "復号しています…";
  errEl.textContent = "";

  try {
    const envelope = await loadEncryptedEnvelope();
    const decrypted = await decryptVault(envelope, password);
    appState.vault = decrypted;
    appState.unlocked = true;
    appState.activeTab = "home";
    document.getElementById("lock-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    renderActiveTab();
  } catch (err) {
    errEl.textContent = err?.message || "ロック解除に失敗しました。";
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  } finally {
    btn.disabled = false;
    btn.textContent = "ロック解除";
  }
}

function wireEvents() {
  document.getElementById("unlock-form").addEventListener("submit", handleUnlockSubmit);

  document.getElementById("toggle-pw-visibility").addEventListener("click", () => {
    const input = document.getElementById("unlock-password");
    const btn = document.getElementById("toggle-pw-visibility");
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    btn.textContent = isHidden ? "隠す" : "表示";
  });

  document.getElementById("keypad-toggle-btn").addEventListener("click", () => {
    const pad = document.getElementById("numeric-keypad");
    pad.classList.toggle("hidden");
  });

  document.getElementById("numeric-keypad").addEventListener("click", (e) => {
    const keyBtn = e.target.closest("[data-key]");
    if (!keyBtn) return;
    const input = document.getElementById("unlock-password");
    const val = keyBtn.dataset.key;
    if (val === "back") {
      input.value = input.value.slice(0, -1);
    } else if (val === "clear") {
      input.value = "";
    } else {
      input.value += val;
    }
  });

  document.getElementById("lock-now-btn").addEventListener("click", lockVault);

  document.querySelector(".bottom-tabbar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (!btn) return;
    appState.activeTab = btn.dataset.tab;
    renderActiveTab();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  const mainEl = document.getElementById("tab-content");

  mainEl.addEventListener("click", (e) => {
    if (e.target.closest("[data-stop-card]")) return;

    const bookmarkBtn = e.target.closest("[data-bookmark-id]");
    if (bookmarkBtn) {
      e.stopPropagation();
      const id = bookmarkBtn.dataset.bookmarkId;
      if (appState.bookmarks.has(id)) appState.bookmarks.delete(id);
      else appState.bookmarks.add(id);
      saveBookmarks();
      renderActiveTab();
      return;
    }

    const jumpBtn = e.target.closest("[data-jump-tab]");
    if (jumpBtn) {
      appState.activeTab = jumpBtn.dataset.jumpTab;
      renderActiveTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (e.target.id === "dismiss-install-tip") {
      appState.installTipDismissed = true;
      localStorage.setItem(STORAGE_INSTALL_DISMISSED, "1");
      renderActiveTab();
      return;
    }

    const tFilterBtn = e.target.closest("[data-tickle-filter]");
    if (tFilterBtn) {
      appState.tickleFilter = tFilterBtn.dataset.tickleFilter;
      renderActiveTab();
      return;
    }

    const hMetricBtn = e.target.closest("[data-hand-metric]");
    if (hMetricBtn) {
      appState.handMetric = hMetricBtn.dataset.handMetric;
      renderActiveTab();
      return;
    }

    const qualBtn = e.target.closest("[data-qual-filter]");
    if (qualBtn) {
      appState.qualFilter = qualBtn.dataset.qualFilter;
      renderActiveTab();
      return;
    }

    const aptStyleBtn = e.target.closest("[data-apt-style]");
    if (aptStyleBtn) {
      appState.aptStyle = aptStyleBtn.dataset.aptStyle;
      renderActiveTab();
      return;
    }

    const aptZoneBtn = e.target.closest("[data-apt-zone]");
    if (aptZoneBtn) {
      appState.aptZone = aptZoneBtn.dataset.aptZone;
      renderActiveTab();
      return;
    }

    const aptCellBtn = e.target.closest("[data-apt-cell]");
    if (aptCellBtn) {
      const [style, zone] = String(aptCellBtn.dataset.aptCell).split(":");
      appState.aptStyle = style;
      appState.aptZone = zone;
      renderActiveTab();
      return;
    }

    if (e.target.closest("#toggle-include-min")) {
      appState.includeMin = !appState.includeMin;
      renderActiveTab();
      return;
    }

    if (e.target.id === "toggle-hand-sort") {
      appState.handSortOrder = appState.handSortOrder === "desc" ? "asc" : "desc";
      renderActiveTab();
      return;
    }

    if (e.target.id === "toggle-compare-panel") {
      appState.compareOpen = !appState.compareOpen;
      renderActiveTab();
      return;
    }

    if (e.target.id === "settings-lock-now") {
      lockVault();
      return;
    }

    if (e.target.id === "open-add-tickle") {
      openSheet(renderAddCustomSheet("tickle"));
      return;
    }

    if (e.target.id === "open-add-hand") {
      openSheet(renderAddCustomSheet("hands"));
      return;
    }

    if (e.target.id === "export-custom-json") {
      const blob = new Blob([JSON.stringify(appState.custom, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "archive-custom-entries.json";
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const card = e.target.closest("[data-detail-type]");
    if (card) {
      const type = card.dataset.detailType;
      const id = card.dataset.id;
      const profiles = appState.vault?.profiles || {};
      const aptEntries = buildAptitude({
        handRecords: getMergedHands(),
        tickleEpisodes: getMergedTickle(),
        profiles,
      });
      if (type === "celeb") {
        const entry = aptEntries.find((en) => en.name === id);
        if (entry) openSheet(renderDetailSheet("celeb", entry, { profile: entry.profile, entry }));
        return;
      }
      const list = type === "tickle" ? getMergedTickle() : getMergedHands();
      const found = list.find((item) => item.id === id);
      if (found) {
        const name = baseName(found.celebrity);
        const entry = aptEntries.find((en) => en.name === name) || null;
        openSheet(renderDetailSheet(type, found, { profile: profiles[name] || null, entry }));
      }
    }
  });

  mainEl.addEventListener("input", (e) => {
    if (e.target.id === "tickle-search") {
      const cursorPos = e.target.selectionStart;
      appState.tickleSearch = e.target.value;
      renderActiveTab();
      const newInput = document.getElementById("tickle-search");
      if (newInput) {
        newInput.focus();
        newInput.setSelectionRange(cursorPos, cursorPos);
      }
      return;
    }

    if (e.target.id === "compare-slider") {
      const val = Number(e.target.value);
      const isHand = appState.handMetric === "handLength";
      if (isHand) appState.userHandCm = val;
      else appState.userFingerCm = val;

      const field = isHand ? "handLengthCm" : "middleFingerCm";
      const benchmarks = appState.vault?.benchmarks || {};
      const avg = isHand
        ? Number(benchmarks.handLengthAvgCm) || 17.1
        : Number(benchmarks.middleFingerAvgCm) || 7.3;
      const rows = getMergedHands().filter((h) => typeof h[field] === "number");
      const isDesc = appState.handSortOrder !== "asc";
      const higherCount = rows.filter((r) => r[field] > val).length;
      const lowerCount = rows.filter((r) => r[field] < val).length;
      const projectedRank = isDesc ? higherCount + 1 : lowerCount + 1;
      const userDelta = val - avg;

      const valLabel = document.getElementById("compare-val-label");
      const resultEl = document.getElementById("compare-result-text");
      if (valLabel) valLabel.textContent = `${val.toFixed(1)} cm`;
      if (resultEl) {
        resultEl.innerHTML = `実測データ ${rows.length} 名中 <strong>${projectedRank} 位相当</strong> （日本人女性平均 ${avg.toFixed(1)} cm 比 ${userDelta >= 0 ? "+" : ""}${userDelta.toFixed(1)} cm）`;
      }
    }
  });

  mainEl.addEventListener("change", (e) => {
    if (e.target.id === "setting-theme") {
      appState.settings.theme = e.target.value;
      saveSettings();
      applyTheme();
      return;
    }
    if (e.target.id === "setting-autolock") {
      appState.settings.autoLock = e.target.value;
      saveSettings();
    }
  });

  const sheetBackdrop = document.getElementById("sheet-backdrop");
  sheetBackdrop.addEventListener("click", (e) => {
    if (e.target === sheetBackdrop || e.target.id === "close-sheet-btn") {
      closeSheet();
      return;
    }
    const delBtn = e.target.closest("[data-delete-custom]");
    if (delBtn) {
      const kind = delBtn.dataset.deleteCustom;
      const id = delBtn.dataset.deleteId;
      appState.custom[kind] = (appState.custom[kind] || []).filter((x) => x.id !== id);
      saveCustomEntries();
      closeSheet();
      renderActiveTab();
    }
  });

  sheetBackdrop.addEventListener("submit", (e) => {
    if (e.target.id !== "custom-entry-form") return;
    e.preventDefault();
    const form = e.target;
    const kind = form.dataset.kind;
    const fd = new FormData(form);
    const today = new Date().toISOString().slice(0, 10);

    if (kind === "tickle") {
      appState.custom.tickle.unshift({
        id: `custom-tk-${Date.now()}`,
        celebrity: String(fd.get("celebrity") || "").trim(),
        profession: String(fd.get("profession") || "芸能人").trim(),
        roleVerified: "active_tickler",
        target: String(fd.get("target") || "").trim(),
        quote: String(fd.get("quote") || "").trim(),
        summary: String(fd.get("summary") || "").trim(),
        media: String(fd.get("media") || "マイメモ").trim(),
        publishedDate: today,
        discoveredAt: today,
        sourceUrl: String(fd.get("sourceUrl") || "").trim(),
        tags: ["マイ追加"],
        isCustom: true,
      });
    } else {
      const hRaw = fd.get("heightCm");
      const hlRaw = fd.get("handLengthCm");
      const mfRaw = fd.get("middleFingerCm");
      const heightCm = hRaw ? Number(hRaw) : null;
      const handLengthCm = hlRaw ? Number(hlRaw) : null;
      const middleFingerCm = mfRaw ? Number(mfRaw) : null;
      appState.custom.hands.unshift({
        id: `custom-hd-${Date.now()}`,
        celebrity: String(fd.get("celebrity") || "").trim(),
        profession: String(fd.get("profession") || "芸能人").trim(),
        heightCm,
        handLengthCm,
        middleFingerCm,
        handWidthCm: null,
        verifiedNumeric: Boolean(handLengthCm || middleFingerCm),
        sizeCategory: handLengthCm && handLengthCm >= 18.0 ? "large" : "balanced",
        measurementMethod: "マイ追加メモ",
        episode: String(fd.get("episode") || "").trim(),
        sourceUrl: String(fd.get("sourceUrl") || "").trim(),
        updatedAt: today,
        isCustom: true,
      });
    }

    saveCustomEntries();
    closeSheet();
    appState.activeTab = kind === "tickle" ? "tickle" : "hands";
    renderActiveTab();
  });

  document.addEventListener("visibilitychange", () => {
    if (!appState.unlocked) return;
    const mode = appState.settings.autoLock;
    if (document.visibilityState === "hidden") {
      if (mode === "immediate") {
        lockVault();
      } else {
        appState.hiddenAt = Date.now();
      }
    } else if (document.visibilityState === "visible" && appState.hiddenAt) {
      const elapsedMs = Date.now() - appState.hiddenAt;
      appState.hiddenAt = null;
      if (mode === "5m" && elapsedMs >= 5 * 60 * 1000) lockVault();
      if (mode === "30m" && elapsedMs >= 30 * 60 * 1000) lockVault();
    }
  });

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

  // Graceful image fallbacks (portraits -> monogram, hand photos -> hidden)
  document.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.classList.contains("avatar-img")) {
        const span = document.createElement("span");
        span.className = "avatar-mono";
        span.setAttribute("aria-hidden", "true");
        span.textContent = img.dataset.avatarInitial || "•";
        img.replaceWith(span);
      } else if (img.classList.contains("hand-photo-img")) {
        const card = img.closest(".hand-photo-card");
        if (card) card.classList.add("hidden");
        else img.classList.add("hidden");
      }
    },
    true,
  );
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // ignore registration issues on non-supported environments
    });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  applyTheme();
  wireEvents();
  fetchMeta();
  registerServiceWorker();
});
