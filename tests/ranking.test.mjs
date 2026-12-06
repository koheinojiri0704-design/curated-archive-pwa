import test from "node:test";
import assert from "node:assert/strict";
import { buildAptitude, rankCell, rankOverall, STYLES, ZONES, fingerValue } from "../docs/js/ranking.js";

const hands = [
  { id: "a", celebrity: "テスト一（女優）", handLengthCm: 19.4, middleFingerCm: 8.2, verifiedNumeric: true },
  { id: "b", celebrity: "テスト二", estimatedMinHandCm: 17.8, minBasis: "本人発言", precision: "min_estimate" },
  { id: "c", celebrity: "テスト三", indexFingerCm: 7.8, handLengthCm: 17.0 },
];
const tickle = [
  { id: "t1", celebrity: "テスト二", roleVerified: "active_tickler", genre: "male_target_work" },
  { id: "t2", celebrity: "テスト二（歌手）", roleVerified: "active_tickler", genre: "general" },
];
const profiles = { "テスト一": { traits: [] }, "グループX": { isGroup: true } };

test("scores are bounded, deterministic, complete 3x3", () => {
  const a = buildAptitude({ handRecords: hands, tickleEpisodes: tickle, profiles });
  const b = buildAptitude({ handRecords: hands, tickleEpisodes: tickle, profiles });
  assert.deepEqual(a.map((e) => e.name), b.map((e) => e.name));
  for (const e of a) {
    for (const s of STYLES) for (const z of ZONES) {
      const v = e.scores[s.key][z.key];
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, `${e.name} ${s.key} ${z.key}`);
    }
  }
});

test("base name merging and ranking order", () => {
  const entries = buildAptitude({ handRecords: hands, tickleEpisodes: tickle, profiles });
  assert.equal(entries.filter((e) => e.name === "テスト二").length, 1);
  const ranked = rankCell(entries, "momimomi", "flank");
  ranked.forEach((r, i) => {
    assert.equal(r.rank, i + 1);
    if (i) assert.ok(ranked[i - 1].score >= r.score);
  });
  assert.ok(rankOverall(entries).length >= 3);
});

test("groups are excluded and measured beats min estimate", () => {
  const entries = buildAptitude({
    handRecords: [...hands, { id: "g", celebrity: "グループX", handLengthCm: 21, verifiedNumeric: true }],
    tickleEpisodes: tickle,
    profiles,
  });
  assert.ok(!entries.some((e) => e.name === "グループX"));
  const fv = fingerValue({ middleFingerCm: 8.0, estimatedMinFingerCm: 7.0 }, true);
  assert.equal(fv.kind, "measured");
  const conv = fingerValue({ indexFingerCm: 7.8 }, true);
  assert.equal(conv.kind, "converted");
  assert.ok(Math.abs(conv.cm - 7.8 * 1.11) < 0.06);
});
