/**
 * Browser Web Crypto API AES-256-GCM + PBKDF2-SHA256 decryption compatible with scripts/vault_crypto.py.
 */

function base64ToBytes(b64) {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class VaultDecryptError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "VaultDecryptError";
    this.code = code;
  }
}

export async function decryptVault(envelope, password) {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new VaultDecryptError(
      "暗号化API（Web Crypto）が利用できません。HTTPS環境またはlocalhostで開いてください。",
      "NO_WEBCRYPTO"
    );
  }
  if (!password || typeof password !== "string") {
    throw new VaultDecryptError("パスワードを入力してください。", "EMPTY_PASSWORD");
  }
  if (!envelope || envelope.v !== 1 || !envelope.salt || !envelope.iv || !envelope.ct) {
    throw new VaultDecryptError("データ形式が不正です。", "MALFORMED_ENVELOPE");
  }

  const iterations = Number(envelope.iterations) || 250000;
  let salt;
  let iv;
  let ct;
  try {
    salt = base64ToBytes(envelope.salt);
    iv = base64ToBytes(envelope.iv);
    ct = base64ToBytes(envelope.ct);
  } catch {
    throw new VaultDecryptError("暗号化データのデコードに失敗しました。", "MALFORMED_ENVELOPE");
  }

  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  const aesKey = await globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  let decryptedBuffer;
  try {
    decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      aesKey,
      ct
    );
  } catch {
    throw new VaultDecryptError("パスコードが一致しないか、データが破損しています。", "INVALID_PASSWORD");
  }

  const jsonText = new TextDecoder().decode(decryptedBuffer);
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid object");
    }
    return parsed;
  } catch {
    throw new VaultDecryptError("復号データの解析に失敗しました。", "INVALID_JSON");
  }
}
