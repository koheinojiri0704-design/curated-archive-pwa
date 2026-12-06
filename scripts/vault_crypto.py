#!/usr/bin/env python3
"""AES-256-GCM + PBKDF2-SHA256 vault encryption/decryption compatible with Web Crypto API."""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

PBKDF2_ITERATIONS = 250_000
SALT_LEN = 16
IV_LEN = 12
KEY_LEN = 32
SCHEMA_VERSION = 1


def _derive_key(password: str, salt: bytes, iterations: int = PBKDF2_ITERATIONS) -> bytes:
    if not password:
        raise ValueError("Password must not be empty")
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=KEY_LEN,
        salt=salt,
        iterations=iterations,
    )
    return kdf.derive(password.encode("utf-8"))


def encrypt_vault(data: dict[str, Any], password: str, iterations: int = PBKDF2_ITERATIONS) -> dict[str, Any]:
    """Encrypt a JSON-serializable dict into the versioned AES-256-GCM envelope."""
    salt = os.urandom(SALT_LEN)
    iv = os.urandom(IV_LEN)
    key = _derive_key(password, salt, iterations)
    plaintext = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ciphertext = AESGCM(key).encrypt(iv, plaintext, None)
    return {
        "v": SCHEMA_VERSION,
        "alg": "AES-256-GCM",
        "kdf": "PBKDF2-SHA256",
        "iterations": iterations,
        "salt": base64.b64encode(salt).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
        "ct": base64.b64encode(ciphertext).decode("ascii"),
    }


def decrypt_vault(envelope: dict[str, Any], password: str) -> dict[str, Any]:
    """Decrypt a versioned AES-256-GCM envelope and return the parsed dict."""
    if not isinstance(envelope, dict) or envelope.get("v") != SCHEMA_VERSION:
        raise ValueError("Unsupported or malformed vault envelope")
    try:
        iterations = int(envelope["iterations"])
        salt = base64.b64decode(envelope["salt"])
        iv = base64.b64decode(envelope["iv"])
        ct = base64.b64decode(envelope["ct"])
    except (KeyError, ValueError, TypeError) as exc:
        raise ValueError("Malformed vault cryptographic fields") from exc

    key = _derive_key(password, salt, iterations)
    try:
        plaintext = AESGCM(key).decrypt(iv, ct, None)
    except InvalidTag as exc:
        raise ValueError("Invalid password or corrupted vault") from exc

    parsed = json.loads(plaintext.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Decrypted vault payload must be a JSON object")
    return parsed


def build_meta_payload(
    last_updated: str | None = None,
    schema_version: int | None = None,
) -> dict[str, Any]:
    ts = last_updated or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "schemaVersion": int(schema_version) if schema_version is not None else SCHEMA_VERSION,
        "lastUpdated": ts,
        "encrypted": True,
    }


def write_encrypted_vault(
    data: dict[str, Any],
    password: str,
    vault_path: Path,
    meta_path: Path,
) -> None:
    """Encrypt data and atomically write vault.enc.json and non-sensitive meta.json."""
    vault_path = Path(vault_path)
    meta_path = Path(meta_path)
    vault_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.parent.mkdir(parents=True, exist_ok=True)

    envelope = encrypt_vault(data, password)
    vault_path.write_text(json.dumps(envelope, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    last_updated = data.get("lastUpdated")
    raw_sv = data.get("schemaVersion")
    sv = int(raw_sv) if isinstance(raw_sv, (int, float)) else SCHEMA_VERSION
    meta = build_meta_payload(last_updated if isinstance(last_updated, str) else None, schema_version=sv)
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def default_empty_vault() -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "schemaVersion": SCHEMA_VERSION,
        "lastUpdated": now_iso,
        "benchmarks": {
            "handLengthAvgCm": 17.1,
            "middleFingerAvgCm": 7.3,
            "handWidthAvgCm": 7.4,
            "handToHeightRatioAvgPct": 10.8,
            "sourceNote": "産業技術総合研究所 (AIST) 人体寸法データベース 成人女性平均値参考",
        },
        "tickleEpisodes": [],
        "handRecords": [],
        "researchLog": [],
    }


def _cmd_encrypt(args: argparse.Namespace) -> int:
    password = os.environ.get("PORTAL_PASSWORD", "")
    if not password:
        print("Error: PORTAL_PASSWORD environment variable is required", file=sys.stderr)
        return 1
    data = json.loads(Path(args.input).read_text(encoding="utf-8"))
    write_encrypted_vault(data, password, Path(args.vault), Path(args.meta))
    print(f"Encrypted vault written to {args.vault}")
    return 0


def _cmd_decrypt(args: argparse.Namespace) -> int:
    password = os.environ.get("PORTAL_PASSWORD", "")
    if not password:
        print("Error: PORTAL_PASSWORD environment variable is required", file=sys.stderr)
        return 1
    envelope = json.loads(Path(args.vault).read_text(encoding="utf-8"))
    data = decrypt_vault(envelope, password)
    output_text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        Path(args.output).write_text(output_text, encoding="utf-8")
    else:
        print(output_text)
    return 0


def _cmd_rotate(args: argparse.Namespace) -> int:
    old_pw = os.environ.get("OLD_PASSWORD", "")
    new_pw = os.environ.get("NEW_PASSWORD", "")
    if not old_pw or not new_pw:
        print("Error: OLD_PASSWORD and NEW_PASSWORD environment variables are required", file=sys.stderr)
        return 1
    if len(new_pw) < 4:
        print("Error: NEW_PASSWORD must be at least 4 characters", file=sys.stderr)
        return 1
    vault_path = Path(args.vault)
    meta_path = Path(args.meta)
    envelope = json.loads(vault_path.read_text(encoding="utf-8"))
    data = decrypt_vault(envelope, old_pw)
    write_encrypted_vault(data, new_pw, vault_path, meta_path)
    print(f"Rotated vault encryption key for {vault_path}")
    return 0


def _cmd_init_empty(args: argparse.Namespace) -> int:
    password = os.environ.get("PORTAL_PASSWORD", "")
    if not password:
        print("Error: PORTAL_PASSWORD environment variable is required", file=sys.stderr)
        return 1
    write_encrypted_vault(default_empty_vault(), password, Path(args.vault), Path(args.meta))
    print(f"Initialized empty encrypted vault at {args.vault}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Manage encrypted portal vault")
    sub = parser.add_subparsers(dest="command", required=True)

    p_enc = sub.add_parser("encrypt", help="Encrypt plaintext JSON file into vault")
    p_enc.add_argument("--input", required=True)
    p_enc.add_argument("--vault", default="docs/data/vault.enc.json")
    p_enc.add_argument("--meta", default="docs/data/meta.json")
    p_enc.set_defaults(func=_cmd_encrypt)

    p_dec = sub.add_parser("decrypt", help="Decrypt vault to stdout or file")
    p_dec.add_argument("--vault", default="docs/data/vault.enc.json")
    p_dec.add_argument("--output", default="")
    p_dec.set_defaults(func=_cmd_decrypt)

    p_rot = sub.add_parser("rotate", help="Rotate vault password using OLD_PASSWORD and NEW_PASSWORD env vars")
    p_rot.add_argument("--vault", default="docs/data/vault.enc.json")
    p_rot.add_argument("--meta", default="docs/data/meta.json")
    p_rot.set_defaults(func=_cmd_rotate)

    p_init = sub.add_parser("init-empty", help="Create an empty encrypted vault")
    p_init.add_argument("--vault", default="docs/data/vault.enc.json")
    p_init.add_argument("--meta", default="docs/data/meta.json")
    p_init.set_defaults(func=_cmd_init_empty)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
