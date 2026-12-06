export const STYLES = [
  {
    key: "sawasawa",
    label: "さわさわ系",
    desc: "指先の繊細なタッチと長い指のリーチで軽やかにくすぐるスタイル",
  },
  {
    key: "kocho",
    label: "こちょこちょ系",
    desc: "素早い指運びとくすぐる側の積極性・手技の器用さが活きるスタイル",
  },
  {
    key: "momimomi",
    label: "モミモミ系",
    desc: "大きな手のひらで包み込みながらじわじわ圧をかけてくすぐるスタイル",
  },
];

export const ZONES = [
  {
    key: "armpit",
    label: "腋の下",
    note: "長い指先と細やかなコントロールが活きやすい部位",
  },
  {
    key: "ribs",
    label: "肋骨",
    note: "指1本ずつの独立した動きとリズミカルな手技が活きる部位",
  },
  {
    key: "flank",
    label: "脇腹",
    note: "大きな手のひらによるホールド感と包み込みが効きやすい部位",
  },
];

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

export function baseName(name) {
  return String(name || "").split(/[（(]/)[0].trim();
}

export function handValue(rec, includeMin = true) {
  if (!rec) return null;
  if (typeof rec.handLengthCm === "number" && Number.isFinite(rec.handLengthCm)) {
    return { cm: rec.handLengthCm, kind: "measured", label: "手長の実測値" };
  }
  if (includeMin && typeof rec.estimatedMinHandCm === "number" && Number.isFinite(rec.estimatedMinHandCm)) {
    return { cm: rec.estimatedMinHandCm, kind: "min", label: "手長の下限目安（最低値）" };
  }
  return null;
}

export function fingerValue(rec, includeMin = true) {
  if (!rec) return null;
  if (typeof rec.middleFingerCm === "number" && Number.isFinite(rec.middleFingerCm)) {
    return { cm: rec.middleFingerCm, kind: "measured", label: "中指の実測値" };
  }
  if (typeof rec.reportedFingerCm === "number" && Number.isFinite(rec.reportedFingerCm)) {
    return { cm: rec.reportedFingerCm, kind: "reported", label: "指の長さ（報告値）" };
  }
  if (typeof rec.indexFingerCm === "number" && Number.isFinite(rec.indexFingerCm)) {
    return {
      cm: Number((rec.indexFingerCm * 1.11).toFixed(2)),
      kind: "converted",
      label: `人差し指 ${rec.indexFingerCm.toFixed(1)} cm から中指換算（×1.11）`,
    };
  }
  if (includeMin && typeof rec.estimatedMinFingerCm === "number" && Number.isFinite(rec.estimatedMinFingerCm)) {
    return { cm: rec.estimatedMinFingerCm, kind: "min", label: "中指の下限目安（最低値）" };
  }
  return null;
}

export function precisionOf(rec) {
  if (!rec) return "none";
  if (
    (typeof rec.handLengthCm === "number" && Number.isFinite(rec.handLengthCm)) ||
    (typeof rec.middleFingerCm === "number" && Number.isFinite(rec.middleFingerCm))
  ) {
    return "measured";
  }
  if (
    (typeof rec.indexFingerCm === "number" && Number.isFinite(rec.indexFingerCm)) ||
    (typeof rec.reportedFingerCm === "number" && Number.isFinite(rec.reportedFingerCm))
  ) {
    return "reported";
  }
  if (
    (typeof rec.estimatedMinHandCm === "number" && Number.isFinite(rec.estimatedMinHandCm)) ||
    (typeof rec.estimatedMinFingerCm === "number" && Number.isFinite(rec.estimatedMinFingerCm))
  ) {
    return "min";
  }
  return "qualitative";
}

export function precisionLabel(p) {
  return (
    {
      measured: "実測",
      reported: "報告値",
      min: "下限目安",
      qualitative: "エピソード",
    }[p] || ""
  );
}

const SIZE_FALLBACK_SCORE = {
  large: 0.6,
  long_fingers: 0.48,
  balanced: 0.42,
  average: 0.35,
  small: 0.15,
};

const CELL_FIT_PHRASE = {
  sawasawa: {
    armpit: "指先の繊細なタッチが腋の下に届きやすい適性",
    ribs: "長めの指で肋骨ラインを軽やかになぞる適性",
    flank: "指先のリーチを活かして脇腹を広くなぞる適性",
  },
  kocho: {
    armpit: "的確な指運びで腋の下を集中的にくすぐる適性",
    ribs: "独立した指の動きと手数で肋骨まわりをくすぐる適性",
    flank: "テンポの良い動きで脇腹へ連打を入れやすい適性",
  },
  momimomi: {
    armpit: "手のひらの包み込みと指圧を腋の下に合わせる適性",
    ribs: "手幅と掌のホールド感で肋骨沿いを押さえ込む適性",
    flank: "大きな手のひらで脇腹全体を包み込む適性",
  },
};

function mergeHandCandidate(prev, next) {
  if (!prev) return next;
  const order = { measured: 4, reported: 3, min: 2, qualitative: 1, none: 0 };
  if (order[precisionOf(next)] > order[precisionOf(prev)]) {
    return { ...prev, ...next };
  }
  return prev;
}

function buildReasonText({ hv, fv, hand, traits, tickleCount, maleWorkCount, styleKey, zoneKey }) {
  const facts = [];
  if (hv || fv) {
    const parts = [];
    if (hv) parts.push(`手長${hv.kind === "min" ? "≥" : ""}${hv.cm.toFixed(1)}cm`);
    if (fv) parts.push(`指${fv.kind === "min" ? "≥" : fv.kind === "converted" ? "≈" : ""}${fv.cm.toFixed(1)}cm`);
    facts.push(parts.join("・"));
  } else if (hand?.sizeCategory) {
    const catLabel = {
      large: "手が大きめ",
      long_fingers: "指が長め",
      balanced: "バランス型の指",
      average: "平均付近の手サイズ",
      small: "コンパクトな手",
    }[hand.sizeCategory];
    if (catLabel) facts.push(catLabel);
  }

  if (traits.length) {
    facts.push(`素養（${traits.slice(0, 2).join("・")}）`);
  }
  if (maleWorkCount > 0) {
    facts.push(`男性くすぐり作品${maleWorkCount}件`);
  } else if (tickleCount > 0) {
    facts.push(`くすぐる側実績${tickleCount}件`);
  }

  const prefix = facts.length ? `${facts.join(" / ")}から、` : "公開プロフィールの傾向から、";
  return `${prefix}${CELL_FIT_PHRASE[styleKey][zoneKey]}。`;
}

export function buildAptitude({ handRecords = [], tickleEpisodes = [], profiles = {} } = {}) {
  const byName = new Map();

  const ensurePerson = (rawName) => {
    const name = baseName(rawName);
    if (!name) return null;
    const profile = profiles[name] || {};
    if (profile.isGroup) return null;
    if (!byName.has(name)) {
      byName.set(name, {
        name,
        hand: null,
        tickles: [],
        profile,
      });
    }
    return byName.get(name);
  };

  for (const h of handRecords) {
    const p = ensurePerson(h.celebrity);
    if (!p) continue;
    p.hand = mergeHandCandidate(p.hand, h);
  }

  for (const t of tickleEpisodes) {
    const p = ensurePerson(t.celebrity);
    if (!p) continue;
    p.tickles.push(t);
  }

  const entries = [];
  for (const p of byName.values()) {
    const hv = handValue(p.hand, true);
    const fv = fingerValue(p.hand, true);
    const traits = Array.isArray(p.profile?.traits) ? p.profile.traits : [];
    const tickleCount = p.tickles.length;
    const maleWorkCount = p.tickles.filter((t) => t.genre === "male_target_work").length;
    const generalCount = tickleCount - maleWorkCount;

    const handScore = hv
      ? clamp((hv.cm - 16.0) / (20.5 - 16.0), 0, 1) * (hv.kind === "min" ? 0.92 : 1.0)
      : SIZE_FALLBACK_SCORE[p.hand?.sizeCategory] ?? 0.3;

    const fingerScore = fv
      ? clamp((fv.cm - 6.8) / (9.0 - 6.8), 0, 1) *
        (fv.kind === "measured" ? 1.0 : fv.kind === "min" ? 0.92 : 0.96)
      : clamp(handScore * 0.8, 0, 1);

    const dexterityScore = Math.min(1, traits.length * 0.34);
    const tickleScore = Math.min(1, generalCount * 0.5 + maleWorkCount * 0.7);

    const baseByStyle = {
      sawasawa: 0.15 * handScore + 0.45 * fingerScore + 0.25 * dexterityScore + 0.15 * tickleScore,
      kocho: 0.12 * handScore + 0.28 * fingerScore + 0.2 * dexterityScore + 0.4 * tickleScore,
      momimomi: 0.5 * handScore + 0.18 * fingerScore + 0.17 * dexterityScore + 0.15 * tickleScore,
    };

    const adjByZone = {
      armpit: (fingerScore - 0.45) * 0.14 + (dexterityScore - 0.3) * 0.08,
      ribs: (dexterityScore - 0.3) * 0.14 + (fingerScore - 0.45) * 0.08 + (tickleScore - 0.3) * 0.06,
      flank: (handScore - 0.45) * 0.14 + (tickleScore - 0.3) * 0.08,
    };

    const scores = {};
    const reasons = {};
    let total = 0;

    for (const s of STYLES) {
      scores[s.key] = {};
      reasons[s.key] = {};
      for (const z of ZONES) {
        const raw = clamp(baseByStyle[s.key] + adjByZone[z.key], 0, 1);
        const val = Math.round(raw * 100);
        scores[s.key][z.key] = val;
        total += val;
        reasons[s.key][z.key] = buildReasonText({
          hv,
          fv,
          hand: p.hand,
          traits,
          tickleCount,
          maleWorkCount,
          styleKey: s.key,
          zoneKey: z.key,
        });
      }
    }

    entries.push({
      name: p.name,
      hand: p.hand,
      profile: p.profile,
      tickleCount,
      maleWorkCount,
      features: { hv, fv, handScore, fingerScore, dexterityScore, tickleScore },
      scores,
      reasons,
      overall: Math.round(total / (STYLES.length * ZONES.length)),
    });
  }

  entries.sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name, "ja"));
  return entries;
}

export function rankCell(entries, styleKey, zoneKey) {
  return [...(entries || [])]
    .sort((a, b) => {
      const sa = a.scores?.[styleKey]?.[zoneKey] ?? 0;
      const sb = b.scores?.[styleKey]?.[zoneKey] ?? 0;
      return sb - sa || b.overall - a.overall || a.name.localeCompare(b.name, "ja");
    })
    .map((entry, idx) => ({
      rank: idx + 1,
      entry,
      score: entry.scores?.[styleKey]?.[zoneKey] ?? 0,
    }));
}

export function rankOverall(entries) {
  return [...(entries || [])].sort(
    (a, b) => b.overall - a.overall || a.name.localeCompare(b.name, "ja")
  );
}
