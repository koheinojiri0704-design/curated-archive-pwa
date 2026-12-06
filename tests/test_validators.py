#!/usr/bin/env python3
"""Unit tests for strict active-tickler filtering, hand measurement validation, and deduplication."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from validators import (
    deduplicate_hand_records,
    deduplicate_tickle_episodes,
    validate_hand_record,
    validate_tickle_episode,
)


class TestValidators(unittest.TestCase):
    def test_accepts_active_female_tickler(self) -> None:
        ep = {
            "id": "tk-1",
            "celebrity": "女性タレントA",
            "roleVerified": "active_tickler",
            "target": "後輩メンバー",
            "quote": "緊張してる後輩にはこちょこちょしていた",
            "summary": "ラジオ番組にて後輩と仲良くなるために相手をくすぐっていたエピソードを語った。",
            "sourceUrl": "https://example.com/news/1",
        }
        ok, reason = validate_tickle_episode(ep)
        self.assertTrue(ok, reason)

    def test_rejects_passive_tickled_subject(self) -> None:
        passive_cases = [
            {
                "celebrity": "女優B",
                "roleVerified": "active_tickler",
                "target": "スタッフ",
                "summary": "撮影中に女優Bがくすぐられてしまい、くすぐりに弱い一面を見せた。",
                "sourceUrl": "https://example.com/news/2",
            },
            {
                "celebrity": "声優C",
                "roleVerified": "passive_tickled",
                "target": "共演者",
                "summary": "声優Cが共演者をくすぐった。",
                "sourceUrl": "https://example.com/news/3",
            },
            {
                "celebrity": "アイドルD",
                "roleVerified": "active_tickler",
                "target": "メンバー",
                "summary": "アイドルDはくすぐったがりで脇腹が弱点だと明かした。",
                "sourceUrl": "https://example.com/news/4",
            },
        ]
        for case in passive_cases:
            ok, _ = validate_tickle_episode(case)
            self.assertFalse(ok, f"Should reject passive case: {case}")

    def test_rejects_metaphors_fiction_and_toys(self) -> None:
        rejected = [
            {
                "celebrity": "女優E",
                "roleVerified": "active_tickler",
                "summary": "可愛らしい笑顔で視聴者の心をくすぐる演技を披露した。",
                "sourceUrl": "https://example.com/news/5",
            },
            {
                "celebrity": "タレントF",
                "roleVerified": "active_tickler",
                "summary": "母性本能をくすぐる表情で共演者を虜にした。",
                "sourceUrl": "https://example.com/news/6",
            },
            {
                "celebrity": "キャラG",
                "roleVerified": "active_tickler",
                "summary": "ヒロインが妹をくすぐる創作小説エピソード。",
                "sourceUrl": "https://kakuyomu.jp/works/12345",
            },
            {
                "celebrity": "タレントH",
                "roleVerified": "active_tickler",
                "summary": "くすぐりエルモのお腹をこちょこちょして遊んだ。",
                "sourceUrl": "https://example.com/news/7",
            },
        ]
        for case in rejected:
            ok, reason = validate_tickle_episode(case)
            self.assertFalse(ok, f"Should reject {case} (got {reason})")

    def test_hand_validation_and_product_spec_rejection(self) -> None:
        valid = {
            "id": "hd-1",
            "celebrity": "モデルX",
            "heightCm": 173.5,
            "handLengthCm": 19.3,
            "middleFingerCm": 8.6,
            "episode": "公式ブログにて手首から中指先まで19.3cmと計測した写真を掲載。",
            "sourceUrl": "https://example.com/hand/1",
        }
        ok, reason = validate_hand_record(valid)
        self.assertTrue(ok, reason)
        self.assertTrue(valid["verifiedNumeric"])

        bad_product = {
            "celebrity": "ブランドY",
            "handLengthCm": 20.0,
            "episode": "洗車用手袋のサイズで中指の長さ8.5cm。",
            "sourceUrl": "https://example.com/glove",
        }
        ok2, _ = validate_hand_record(bad_product)
        self.assertFalse(ok2)

        out_of_range = {
            "celebrity": "人物Z",
            "handLengthCm": 35.0,
            "episode": "手の大きさ35cmと記載。",
            "sourceUrl": "https://example.com/range",
        }
        ok3, _ = validate_hand_record(out_of_range)
        self.assertFalse(ok3)

    def test_dedup_and_qualitative_to_numeric_upgrade(self) -> None:
        existing_tickle = [
            {
                "id": "tk-1",
                "celebrity": "タレントA",
                "roleVerified": "active_tickler",
                "summary": "番組で後輩をくすぐったエピソード。",
                "sourceUrl": "https://example.com/a",
            }
        ]
        cands = [
            dict(existing_tickle[0]),
            {
                "id": "tk-2",
                "celebrity": "タレントB",
                "roleVerified": "active_tickler",
                "summary": "ラジオで共演者をこちょこちょして笑わせた。",
                "sourceUrl": "https://example.com/b",
            },
        ]
        merged_t, added_t = deduplicate_tickle_episodes(existing_tickle, cands)
        self.assertEqual(added_t, 1)
        self.assertEqual(len(merged_t), 2)

        existing_hands = [
            {
                "id": "hd-a",
                "celebrity": "モデルM",
                "handLengthCm": None,
                "middleFingerCm": None,
                "verifiedNumeric": False,
                "episode": "手が大きいと話題になった。",
                "sourceUrl": "https://example.com/m1",
            }
        ]
        cand_hands = [
            {
                "id": "hd-a2",
                "celebrity": "モデルM",
                "handLengthCm": 19.5,
                "middleFingerCm": 8.7,
                "episode": "イベントで手長19.5cmと計測された。",
                "sourceUrl": "https://example.com/m2",
                "updatedAt": "2026-12-06",
            }
        ]
        merged_h, added_h = deduplicate_hand_records(existing_hands, cand_hands)
        self.assertEqual(added_h, 1)
        self.assertEqual(len(merged_h), 1)
        self.assertEqual(merged_h[0]["handLengthCm"], 19.5)
        self.assertTrue(merged_h[0]["verifiedNumeric"])


if __name__ == "__main__":
    unittest.main()
