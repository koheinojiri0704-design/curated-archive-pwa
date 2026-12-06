#!/usr/bin/env python3
"""Cross-runtime compatibility tests between Python vault_crypto and Browser Web Crypto (Node.js)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from validators import validate_hand_record, validate_tickle_episode
from vault_crypto import decrypt_vault, encrypt_vault


class TestCryptoCompatibility(unittest.TestCase):
    def test_python_roundtrip_and_wrong_password(self) -> None:
        payload = {
            "schemaVersion": 1,
            "lastUpdated": "2026-12-06T00:00:00Z",
            "tickleEpisodes": [{"celebrity": "テスト人物A", "quote": "日本語UTF-8チェック"}],
            "handRecords": [{"celebrity": "テスト人物B", "handLengthCm": 18.4}],
        }
        pw = "sample-secret-pass-999"
        env = encrypt_vault(payload, pw, iterations=10_000)
        self.assertEqual(env["v"], 1)
        self.assertEqual(env["alg"], "AES-256-GCM")
        self.assertEqual(decrypt_vault(env, pw), payload)

        with self.assertRaises(ValueError):
            decrypt_vault(env, "wrong-passcode")

    def test_python_to_webcrypto_js_decryption(self) -> None:
        payload = {
            "schemaVersion": 1,
            "lastUpdated": "2026-12-06T12:34:56Z",
            "tickleEpisodes": [
                {"id": "t1", "celebrity": "テスト女優", "summary": "Web Cryptoとの相互復号テスト"}
            ],
            "handRecords": [
                {"id": "h1", "celebrity": "テストモデル", "handLengthCm": 19.2, "middleFingerCm": 8.4}
            ],
        }
        pw = "cross-runtime-8877"
        envelope = encrypt_vault(payload, pw)
        crypto_js_url = (REPO_ROOT / "docs" / "js" / "crypto.js").as_uri()

        with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as tmp:
            json.dump(envelope, tmp, ensure_ascii=False)
            tmp_path = tmp.name

        try:
            node_script = f"""
import fs from 'node:fs';
import {{ decryptVault }} from '{crypto_js_url}';
const env = JSON.parse(fs.readFileSync({json.dumps(tmp_path)}, 'utf8'));
const decrypted = await decryptVault(env, {json.dumps(pw)});
if (decrypted.handRecords[0].handLengthCm !== 19.2) {{
  throw new Error('Mismatch in handLengthCm');
}}
if (decrypted.tickleEpisodes[0].summary !== 'Web Cryptoとの相互復号テスト') {{
  throw new Error('Mismatch in UTF-8 text');
}}
let badFailed = false;
try {{
  await decryptVault(env, 'bad-password');
}} catch (err) {{
  if (err.code === 'INVALID_PASSWORD') badFailed = true;
}}
if (!badFailed) {{
  throw new Error('Wrong password did not raise INVALID_PASSWORD');
}}
console.log('NODE_WEBCRYPTO_OK');
"""
            res = subprocess.run(
                ["node", "--input-type=module", "-e", node_script],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertIn("NODE_WEBCRYPTO_OK", res.stdout)
        finally:
            Path(tmp_path).unlink(missing_ok=True)

    def test_encrypted_vault_structure_and_no_plaintext_leak(self) -> None:
        vault_path = REPO_ROOT / "docs" / "data" / "vault.enc.json"
        meta_path = REPO_ROOT / "docs" / "data" / "meta.json"
        self.assertTrue(vault_path.exists(), "docs/data/vault.enc.json must exist")
        self.assertTrue(meta_path.exists(), "docs/data/meta.json must exist")

        env = json.loads(vault_path.read_text(encoding="utf-8"))
        self.assertEqual(env.get("v"), 1)
        self.assertEqual(env.get("alg"), "AES-256-GCM")
        self.assertIn("ct", env)

        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        self.assertTrue(meta.get("encrypted"))
        self.assertIn("lastUpdated", meta)

        pw = os.environ.get("TEST_VAULT_PASSWORD", "")
        if not pw:
            self.skipTest("Set TEST_VAULT_PASSWORD to audit decrypted seed contents and repo leakage")

        vault = decrypt_vault(env, pw)
        self.assertGreaterEqual(len(vault.get("tickleEpisodes", [])), 7)
        self.assertGreaterEqual(len(vault.get("handRecords", [])), 10)

        for ep in vault["tickleEpisodes"]:
            ok, reason = validate_tickle_episode(ep)
            self.assertTrue(ok, f"Seed tickle invalid: {ep.get('celebrity')} ({reason})")

        for hr in vault["handRecords"]:
            ok, reason = validate_hand_record(hr)
            self.assertTrue(ok, f"Seed hand invalid: {hr.get('celebrity')} ({reason})")

        sensitive_tokens = [pw]
        for ep in vault["tickleEpisodes"]:
            sensitive_tokens.append(ep["celebrity"].split("（")[0])
            sensitive_tokens.append(ep["sourceUrl"])
        for hr in vault["handRecords"]:
            sensitive_tokens.append(hr["celebrity"].split("（")[0])
            sensitive_tokens.append(hr["sourceUrl"])

        for file_path in REPO_ROOT.rglob("*"):
            if not file_path.is_file():
                continue
            if ".git" in file_path.parts or "__pycache__" in file_path.parts:
                continue
            if file_path == vault_path:
                continue
            if file_path.suffix.lower() in {".png", ".jpg", ".jpeg", ".ico"}:
                continue
            content = file_path.read_text(encoding="utf-8", errors="ignore")
            for tok in sensitive_tokens:
                self.assertNotIn(
                    tok,
                    content,
                    f"Plaintext leak detected in {file_path.relative_to(REPO_ROOT)}: {tok}",
                )


if __name__ == "__main__":
    unittest.main()
