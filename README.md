# Private Archive PWA

iPhoneのホーム画面に追加でき、ブラウザ上のクライアント側復号（AES-256-GCM + PBKDF2-SHA256）によって保護された個人用モバイルアーカイブです。

## 主な特徴

- **ゼロ平文リポジトリ設計**: Gitリポジトリ内に平文の収録データやパスワードは一切含まれません。`docs/data/vault.enc.json` のみが暗号化済みで保存され、ロック解除時のみブラウザのメモリ上で復号されます。
- **iPhoneホーム画面アプリ (PWA) 対応**: Safariの「ホーム画面に追加」によりフルスクリーンアプリとして起動でき、パスコード／パスワードによるロック画面を備えています（バックグラウンド即時ロック等の自動ロック設定対応）。
- **厳格な自動キュレーション**:
  - **くすぐる側のみ厳選**: 女性が「くすぐる側（仕掛ける側）」のエピソード・発言のみを抽出し、くすぐられる側・比喩表現・創作・玩具等は自動フィルタで除外します。
  - **手・指サイズランキング**: 公表・計測された手の大きさ（cm）・中指の長さ（cm）・身長比（%）を日本人女性平均（産総研データ参考値）と比較してランキング表示します。
- **自動スケジュール更新は停止中（手動実行へ切替可能）**: 定期自動リサーチ（cron）は停止しています。リポジトリの Actions からワークフローを再有効化すれば手動トリガー（`workflow_dispatch`）でリサーチを実行できます。

---

## 1. iPhoneのホーム画面に追加する方法

1. 公開された GitHub Pages の URL を iPhone の **Safari** で開きます。
2. 画面下部の共有ボタン（四角から上矢印が出ているアイコン）をタップします。
3. **「ホーム画面に追加」** を選び、追加をタップします。
4. ホーム画面のアプリアイコンから起動し、設定されたパスコードを入力してロック解除します。

---

## 2. パスコード／パスワードの変更方法

セキュリティのため、初期パスコードからご自身の好きなパスコード／パスワードへ変更することを推奨します。

1. GitHubリポジトリの **Actions → Rotate Vault Password** を開きます。
2. **Run workflow** をクリックし、`new_password` に新しいパスワードを入力して実行します。
3. 完了後、GitHubリポジトリの **Settings → Secrets and variables → Actions** を開き、`PORTAL_PASSWORD` の値を同じ新しいパスワードに更新します。

> **注意:** `PORTAL_PASSWORD` Secret を更新し忘れると、次回の毎日自動リサーチワークフローが復号エラーで失敗します。必ず両方更新してください。

---

## 3. 高精度AIリサーチ（Gemini API）の有効化手順

`GEMINI_API_KEY` を設定しない場合でも、ワークフローを手動実行する際は Google News Japan RSS・日本語Wikipedia API・専門フィードを使った無料の自動収集フォールバックが動作します（定期自動実行は現在停止中です）。さらに精度の高い検索連動リサーチを有効にする場合は以下を設定してください。

1. [Google AI Studio](https://aistudio.google.com/) で無料の Gemini API キーを作成します。
2. GitHubリポジトリの **Settings → Secrets and variables → Actions → New repository secret** を開きます。
3. Name に `GEMINI_API_KEY`、Secret に取得したキーを登録します。
4. （任意）使用するモデルを固定したい場合は Variables に `GEMINI_MODEL` を登録します（未設定時は利用可能な最新の安定版 `flash` モデルを自動検出します）。

---

## 4. ローカル検証コマンド

```bash
# 依存パッケージ
pip install cryptography

# 暗号化互換性・バリデータテスト
python3 -m unittest discover -s tests -v

# リサーチパイプラインのドライラン確認
PORTAL_PASSWORD="your-password" DRY_RUN=1 python3 scripts/daily_research.py

# ローカルPWAサーバー起動（Web Crypto利用のため localhost を使用）
python3 -m http.server 8765 --directory docs
```
