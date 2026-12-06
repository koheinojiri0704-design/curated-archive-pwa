#!/usr/bin/env python3
"""v2 feature tests: male-target works, lower-bound estimates, profiles, and zero-plaintext audit."""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from validators import (
    is_usable_photo_url,
    merge_profiles,
    sanitize_profile,
    validate_hand_record,
    validate_tickle_episode,
)


class TestMaleTargetWorks(unittest.TestCase):
    base = {
        "celebrity": "女優テスト",
        "roleVerified": "active_tickler",
        "genre": "male_target_work",
        "targetGender": "male",
        "target": "男性（M男）",
        "quote": "くすぐりフェチ 〜初めてのM男くすぐり〜",
        "summary": "男性をくすぐる側として出演した作品の出演記録（題名のみ）。",
        "sourceUrl": "https://ja.wikipedia.org/wiki/Test",
    }

    def test_accepts_male_target_work(self) -> None:
        ok, reason = validate_tickle_episode(dict(self.base))
        self.assertTrue(ok, reason)

    def test_rejects_work_without_male_evidence(self) -> None:
        item = dict(self.base, quote="くすぐり企画", summary="バラエティでくすぐり企画に参加した。", target="共演者")
        ok, _ = validate_tickle_episode(item)
        self.assertFalse(ok)

    def test_rejects_passive_work(self) -> None:
        item = dict(self.base, summary="女優がくすぐられる側として出演した作品。", quote="くすぐられてしまう")
        ok, _ = validate_tickle_episode(item)
        self.assertFalse(ok)


class TestLowerBounds(unittest.TestCase):
    def test_min_estimate_requires_basis(self) -> None:
        rec = {"celebrity": "テスト", "estimatedMinHandCm": 17.8, "sourceUrl": "https://example.com/a"}
        ok, _ = validate_hand_record(rec)
        self.assertFalse(ok)
        rec["minBasis"] = "本人が「手が大きい」と発言"
        rec["episode"] = "本人が手が大きいと発言"
        ok, reason = validate_hand_record(rec)
        self.assertTrue(ok, reason)
        self.assertEqual(rec.get("precision"), "min_estimate")

    def test_min_dropped_when_measured_exists(self) -> None:
        rec = {
            "celebrity": "テスト",
            "handLengthCm": 19.0,
            "verifiedNumeric": True,
            "estimatedMinHandCm": 17.8,
            "minBasis": "発言",
            "sourceUrl": "https://example.com/a",
            "episode": "公式プロフィールでの実測値（手長19.0cm）",
        }
        ok, reason = validate_hand_record(rec)
        self.assertTrue(ok, reason)
        self.assertNotIn("estimatedMinHandCm", {k for k, v in rec.items() if v})
        self.assertEqual(rec.get("precision"), "measured")

    def test_implausible_values_rejected(self) -> None:
        rec = {"celebrity": "テスト", "estimatedMinHandCm": 40, "minBasis": "x", "sourceUrl": "https://example.com/a"}
        ok, _ = validate_hand_record(rec)
        self.assertFalse(ok)


class TestProfiles(unittest.TestCase):
    def test_photo_hosts(self) -> None:
        self.assertTrue(is_usable_photo_url("https://upload.wikimedia.org/wikipedia/commons/a/a1/X.jpg"))
        self.assertTrue(is_usable_photo_url("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/X.jpg/330px-X.jpg"))
        self.assertFalse(is_usable_photo_url("https://example.com/x.jpg"))
        self.assertFalse(is_usable_photo_url("http://upload.wikimedia.org/x.jpg"))
        self.assertFalse(is_usable_photo_url("https://upload.wikimedia.org/wikipedia/commons/a/a1/Logo.svg"))

    def test_merge_never_overwrites(self) -> None:
        existing = {"A": {"photoUrl": "https://upload.wikimedia.org/a.jpg", "photoCredit": "orig"}}
        cand = {
            "A": {"photoUrl": "https://upload.wikimedia.org/b.jpg", "handPhotoLinks": [{"label": "x", "url": "https://example.com/p"}]},
            "B": {"photoUrl": "https://evil.example/p.jpg"},
        }
        merged, changed = merge_profiles(existing, cand)
        self.assertEqual(merged["A"]["photoUrl"], "https://upload.wikimedia.org/a.jpg")
        self.assertEqual(len(merged["A"]["handPhotoLinks"]), 1)
        self.assertNotIn("photoUrl", merged.get("B", {}))
        self.assertGreaterEqual(changed, 1)
        self.assertEqual(sanitize_profile({"photoUrl": "https://evil.example/p.jpg"}), {})


class TestZeroPlaintext(unittest.TestCase):
    def test_no_plaintext_vault_artifacts_in_repo(self) -> None:
        """No unencrypted seed/database files or non-Wikipedia celebrity info should exist outside encrypted vault."""
        forbidden_names = {"v1.plain.json", "v2.plain.json", "database.json", ".env"}
        for path in REPO_ROOT.rglob("*"):
            if not path.is_file() or ".git" in path.parts or "__pycache__" in path.parts:
                continue
            self.assertNotIn(path.name, forbidden_names, f"forbidden plaintext file in repo: {path}")
            self.assertFalse(path.name.endswith(".plain.json"), f"plaintext json found in repo: {path}")

    def test_vault_is_ciphertext_only(self) -> None:
        env = json.loads((REPO_ROOT / "docs" / "data" / "vault.enc.json").read_text(encoding="utf-8"))
        self.assertEqual(env["alg"], "AES-256-GCM")
        self.assertFalse(re.search(r"[ぁ-んァ-ン一-龥]", json.dumps(env, ensure_ascii=False)))


if __name__ == "__main__":
    unittest.main()
