# transcript-to-requirements プラグイン v0.3.0

社内DBの会議文字起こしから ISO/IEC/IEEE 29148 準拠の要件定義書(SRS)を自動生成し、Google Drive に保存・GitHub Issue 化する Claude Code プラグイン + 中継サーバー。

## 全体アーキテクチャ

```
[自社DB(Postgres, RO role)] ◄── transcript-db MCP (このプラグイン同梱)
        ▲
        │
[文字起こしシステム] ──Webhook(HMAC+TS)──┐
                                            ├──► [中継サーバー (queue+authz)] ──claude -p──► [プラグイン]
[Slack /req-from-meeting]  ─署名検証────┘         │                                          │
                                                    │                                          ├─► transcript-db MCP (DB読み取り)
                                                    │                                          ├─► Google Drive MCP (Doc create/update)
                                                    │                                          └─► GitHub MCP (Issue create/update)
                                                    │
                                                    └─► Slack に完了通知 (error_idのみ)
```

## ディレクトリ構成（公式 Plugin 仕様準拠）

```
req-plugin/
├── .claude-plugin/
│   └── plugin.json                       # マニフェスト + transcript-db MCP登録 (公式仕様: 必ずこの位置)
├── skills/
│   └── transcript-to-requirements/
│       └── SKILL.md                      # 要件抽出ロジック / 16章テンプレ / 検証ループ
├── commands/
│   └── req-from-meeting.md               # /req-from-meeting <UUID>  ($ARGUMENTS)
├── mcp-transcript-db/                    # 自社DBに繋ぐMCPサーバー
│   ├── index.js
│   └── package.json
├── mcp.json                              # Drive/GitHub MCP定義 (--strict-mcp-config 用)
├── server.js                             # 中継サーバー (queue/authz/idempotency)
├── package.json
└── claude-settings.example.json          # 参考設定例
```

> 配布物がフラット配置の場合、`.claude-plugin/plugin.json` への移動は **必須**（リポ直下の plugin.json は Claude Code から読まれない）。

## セキュリティ・信頼性の主要設計

このサーバーは公開エンドポイントを2系統持つため、以下を強制します:

### 認証/署名
- Slack: 署名検証 + タイムスタンプ ±5分 + nonceストアでリプレイ防御
- Webhook: HMAC + `X-Timestamp` 必須 + nonceストア

### 認可
- `meetings.visibility = 'confidential'` の会議は実行拒否
- Slack 経路: `meetings.participants[].slack_user_id` に呼び出し user_id が含まれる場合のみ実行
- 環境変数 `AUTHZ_REQUIRE_PARTICIPANT=false` で（テスト用に）緩めることも可能だが本番非推奨

### 入力検証
- `meeting_id` は UUID strict (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`)
- `response_url` のホストを `ALLOWED_RESPONSE_HOSTS` (default: hooks.slack.com) で検証
- スキル戻り値の `drive_url` / `github_issue_url` をホワイトリスト検証

### 出力安全性
- スタックトレース・stderr は **Slackに出さない**。`error_id` のみ返し詳細はサーバーログ
- MCP layer (`index.js`) で個人情報マスキング（メール/電話/クレカ/マイナンバー）

### プロセス管理
- `p-queue` で同時実行 `MAX_CONCURRENT_JOBS` (default 2) に制限
- meeting_id 単位の重複起動ガード（`req_processing_status` テーブル + in-process Set）
- detached spawn + `tree-kill` で claude プロセスツリー（MCP孫プロセス含む）を確実に kill
- タイムアウトは 25 分（Slack `response_url` 30分有効期限より短く）

### 冪等性
- `req_processing_status` テーブルで会議ごとに状態管理（processing / success / failed）
- 既に success の会議への再実行は拒否（admin による明示再生成のみ可）
- Drive: `appProperties.meeting_id` で既存検索 → 更新
- GitHub: `source/meeting-{id}` ラベルで既存 Epic 検索 → 本文更新 + コメント

### CLI フラグ（重要な変更）
- 旧 `--bare` を **削除**（bareモードは plugins/MCP の auto-discovery を止めてしまうため）
- 代わりに `--strict-mcp-config --mcp-config ./mcp.json --setting-sources project --permission-mode default` を使用
- `--allowedTools` は **ワイルドカード禁止**。MCPツール単位で列挙

## セットアップ

### 1. MCPサーバーの依存をインストール
```bash
npm install   # ルート(server.js + 中継サーバー依存)
cd mcp-transcript-db && npm install
```

### 2. 自社DBスキーマ
`mcp-transcript-db/index.js` の SQL を実スキーマに合わせる。サンプル想定:
- `meetings(id uuid, title text, started_at, ended_at, participants jsonb, visibility text)`
- `transcripts(meeting_id uuid, speaker text, content text, spoken_at timestamptz)`

`participants` は `[{name, slack_user_id, github_login, role, is_decision_maker}, ...]` を推奨。
`visibility` は `'public' | 'internal' | 'confidential'`。

### 3. 外部MCPサーバー（Drive/GitHub）
`mcp.json` を環境に合わせて編集。`@modelcontextprotocol/server-gdrive` は Archived、`@modelcontextprotocol/server-github` は Deprecated のため、現行は:
- Drive: `@isaacphi/mcp-gdrive` 等のコミュニティ後継
- GitHub: `https://api.githubcopilot.com/mcp/` の HTTP リモート MCP（Bearer に Fine-grained PAT）

GitHub PAT は **Fine-grained** で `Issues: Read & Write`, `Contents: Read` を **対象リポのみ** に絞る。Classic `repo` スコープは禁止。
Drive のサービスアカウントは保存先フォルダだけに共有する。

### 4. 環境変数

中継サーバー起動時に必要:
```bash
# Claude
export ANTHROPIC_API_KEY=sk-ant-...

# DB (transcript / meetings 参照用、必ず読み取り専用ロール。本番では NODE_ENV=production で fail-closed)
export DATABASE_URL=postgresql://reader:pass@host/db

# DB (req_processing_status 用、書き込み可能ロール。本番では DSN 必ず分離)
export STATUS_DATABASE_URL=postgresql://relay:pass@host/db   # 未指定なら DATABASE_URL を再利用 (非本番のみ推奨)

# 本番(NODE_ENV=production)では verify-full または require が必須。
# 未指定 or "disable" だと server.js は起動を fail-closed で拒否する。
# export PGSSLMODE=verify-full

# Drive
export DRIVE_ARCHIVE_FOLDER_ID=1abc...
export GDRIVE_CREDS_DIR=/path/to/gdrive_creds
export GDRIVE_CLIENT_ID=...
export GDRIVE_CLIENT_SECRET=...

# GitHub (Fine-grained PAT のみ。Issues:write + Contents:read を上記repo限定)
export GITHUB_REQUIREMENTS_REPO=myorg/requirements
export GITHUB_PAT=github_pat_...

# Slack
export SLACK_SIGNING_SECRET=...                # >=32文字
export SLACK_BOT_TOKEN=xoxb-...
export SLACK_NOTIFY_CHANNEL=#meetings

# Webhook
export TRANSCRIPT_WEBHOOK_SECRET=$(openssl rand -hex 32)

# Plugin
export PLUGIN_DIR=/absolute/path/to/req-plugin   # この直下に .claude-plugin/ と mcp.json が無いと動きません
export SKILL_NAMESPACE=transcript-to-requirements # plugin.json の name と一致させる

# 任意
export PORT=3000
export MAX_CONCURRENT_JOBS=2                   # in-process キュー、multi-instance では replicas で乗算される点に注意
export CLAUDE_TIMEOUT_MS=1500000               # 25min (Slack response_url 30min 有効期限より短く)
export STALE_PROCESSING_AFTER_MS=2100000       # 35min: これより古い "processing" は stale 扱いで再 claim 可能
export ALLOWED_RESPONSE_HOSTS=hooks.slack.com
export AUTHZ_REQUIRE_PARTICIPANT=true          # 本番は true 必須
export LOG_LEVEL=info
export NODE_ENV=production                     # RO ロール検証を fail-closed にする

# 観測性
# ⚠ 本番 (NODE_ENV=production) では METRICS_BEARER_TOKEN は必須。未設定なら起動を fail-closed で拒否します。
export METRICS_BEARER_TOKEN=$(openssl rand -hex 32)
# Sentry はオプショナル
export SENTRY_DSN=https://xxx@sentry.io/123
export SENTRY_TRACES_SAMPLE_RATE=0.05          # 0..1 (本番は 0.05〜0.1 推奨)
# Render では RENDER_GIT_COMMIT が自動注入される。ローカル/その他環境では GIT_SHA でも可
export GIT_SHA=$(git rev-parse --short HEAD)
```

## 観測性 (Observability)

| エンドポイント | 内容 | 認証 |
|---|---|---|
| `/healthz` | Liveness (常に 200 ok) | なし |
| `/readyz`  | Readiness (DB 両系統 SELECT 1 + queue 状況) | なし |
| `/metrics` | Prometheus 形式 (queue サイズ・ジョブ成功率・p99・認可拒否数・リプレイ拒否数) | `METRICS_BEARER_TOKEN` 設定時のみ Bearer 必須 |

主要メトリクス:
- `claude_jobs_total{status=success|failed}` - ジョブ成功/失敗数
- `claude_job_duration_seconds` - ヒストグラム (10/30/60/120/300/600/1200/1800s バケット)
- `claude_queue_size` - キュー待ち + 実行中ジョブ数
- `claude_inflight` - in-process Set サイズ (multi-instance 時の参考値)
- `authz_rejects_total{reason, path}` - 認可拒否数（reason: meeting_not_found/confidential/not_a_participant 等）
- `replay_rejects_total{path}` - 署名/タイムスタンプ拒否数
- `http_requests_total{method, route, status}` - HTTP 標準メトリクス

SLO サンプル (Grafana / PromQL):
- ジョブ成功率: `rate(claude_jobs_total{status="success"}[5m]) / rate(claude_jobs_total[5m])`
- p99 ジョブ時間: `histogram_quantile(0.99, rate(claude_job_duration_seconds_bucket[1h]))`
- リプレイ攻撃検知: `rate(replay_rejects_total[5m]) > 0.1`

### SLO 定義 (推奨初期値)
| 項目 | 目標 | 月次バジェット |
|---|---|---|
| 可用性 (`/readyz` 200) | 99.5% | 3.6h ダウン許容 |
| ジョブ p95 所要時間 | < 20 分 | - |
| ジョブ p99 所要時間 | < 28 分 | - |
| ジョブ成功率 | > 90% | 失敗 1回/10件 |

### Alert ルール例
```promql
# 連続失敗率が 30% 超えで 10分継続
- alert: HighJobFailureRate
  expr: |
    rate(claude_jobs_total{status="failed"}[10m])
      / rate(claude_jobs_total[10m]) > 0.3
  for: 10m
  severity: warning

# リプレイ攻撃疑い (5分で10件超)
- alert: ReplayAttackSuspect
  expr: rate(replay_rejects_total[5m]) * 300 > 10
  severity: critical

# キュー詰まり (待ち5件以上が10分継続)
- alert: QueueBacklog
  expr: claude_queue_size > 5
  for: 10m
  severity: warning

# /readyz 失敗
- alert: NotReady
  expr: probe_success{job="readyz"} == 0
  for: 3m
  severity: critical
```

### Log aggregation
Render Logs は 7 日保持。長期保管が必要なら Render Log Stream Drain で Better Stack / Datadog / Logtail へ転送（Pino の JSON ログが直接パース可能）。

## Runbook: シークレット rotation

| トリガー | 対応 |
|---|---|
| Slack Bot Token 漏洩 | Slack App Dashboard → Reinstall App → 新 `xoxb-` を発行 → Render env `SLACK_BOT_TOKEN` 更新 → サービス再起動 |
| Slack Signing Secret 漏洩 | Slack App → Basic Information → Regenerate → `SLACK_SIGNING_SECRET` 更新 |
| GitHub PAT 漏洩 | GitHub → Settings → Developer settings → Fine-grained tokens → 該当トークンを Revoke → 新規発行 (Issues:write, Contents:read on 対象 repo のみ) → `GITHUB_PAT` 更新 |
| Webhook secret 漏洩 | `openssl rand -hex 32` で再生成 → 文字起こしシステム側と Render env `TRANSCRIPT_WEBHOOK_SECRET` を**同時に**更新 |
| Supabase ロールパスワード | Supabase Dashboard → Database → Roles → reader_app/relay_app の Reset Password → `DATABASE_URL` / `STATUS_DATABASE_URL` 更新 |
| Render Deploy Hook URL | Render Dashboard → Settings → Deploy Hook → Regenerate → `secrets.RENDER_DEPLOY_HOOK_URL` (GitHub) 更新 |

四半期に 1 回の定期 rotation を推奨。ローテーション時は `kid` 並列受理がないため必ず**短い停止窓**を取ること。

### 5. 起動

```bash
npm start
```

`req_processing_status` テーブルは `STATUS_DATABASE_URL` 側に自動作成されます。
`relay` ロールで CREATE TABLE 権限がない場合は admin で事前作成:

```sql
CREATE TABLE req_processing_status (
  meeting_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  drive_url TEXT,
  github_issue_url TEXT,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE ON req_processing_status TO relay;
```

> **DBロール設計の必須要件**
> - `reader` (DATABASE_URL): `default_transaction_read_only = on` で `meetings` `transcripts` を SELECT のみ
> - `relay`  (STATUS_DATABASE_URL): `req_processing_status` への INSERT/UPDATE 専用。他テーブルへの権限なし
> - 本番で同一 DSN を使うと `transaction_read_only=on` により INSERT が落ちます。必ず分離すること。

### 6. Slack App 設定
- Slash Command 作成: `/req-from-meeting`
  - Request URL: `https://your-server.example.com/slack/commands`
- Bot Token Scopes: `chat:write`, `commands`

### 7. 文字起こしシステム側の設定
会議終了時に以下を POST:

```
POST https://your-server.example.com/webhook/transcript-ready
Content-Type: application/json
X-Timestamp: 1719820800
X-Signature: <HMAC-SHA256("${X-Timestamp}.${body}", TRANSCRIPT_WEBHOOK_SECRET) のhex>

{
  "meeting_id": "uuid-...",
  "title": "週次企画ミーティング",
  "ended_at": "2026-04-27T15:00:00Z"
}
```

> `X-Timestamp` は **必須**（リプレイ防御）。±5分以内のものだけ受理。

## 2つの起動経路

### 自動 (Webhook)
会議終了 → 文字起こしシステムが Webhook → 中継サーバーが認可・冪等性チェック → キュー投入 → `claude -p` 起動 → Slack 通知

### 手動 (Slack)
`/req-from-meeting <UUID>` → Slack user_id で参加者照合 → キュー投入 → 同チャンネルに結果ポスト

両経路とも `runClaude(meetingId)` を共通利用。

## GitHub Issue の粒度

詳細は `SKILL.md` の `## GitHub Issue 化の粒度ルール` を参照（3階層: Epic / Feature / Clarification）。

## 検証ループ

スキル側で生成後に以下を必ず実行（最大3回）:
- A: 出典 spoken_at/speaker の実在チェック
- B: 引用文字列の transcript substring match チェック
- C: 曖昧語ブラックリスト grep
- D: 自己レビュー（論点漏れ・捏造疑い・伏字漏れ）

非収束時は `status: "partial"` + `errors: ["validation_unconverged"]`。

## 機微情報マスキング

- MCP layer (`index.js`): 一次マスキング（メール/電話/クレカ/マイナンバー）
- スキル layer (`SKILL.md`): 顧客名匿名化、金額丸め、二次正規表現チェック
- マイナンバー/クレカ検出時は処理停止

## ローカルで動作確認

```bash
# プラグイン単体で対話的に試す
claude --plugin-dir ./  --strict-mcp-config --mcp-config ./mcp.json
# 起動後: /req-from-meeting <既存の会議UUID>

# 中継サーバー経由のシミュレーション
TS=$(date +%s)
BODY='{"meeting_id":"00000000-0000-0000-0000-000000000001","title":"テスト会議"}'
SIG=$(echo -n "${TS}.${BODY}" | openssl dgst -sha256 -hmac "$TRANSCRIPT_WEBHOOK_SECRET" | cut -d' ' -f2)
curl -X POST http://localhost:3000/webhook/transcript-ready \
  -H "Content-Type: application/json" \
  -H "X-Timestamp: $TS" \
  -H "X-Signature: $SIG" \
  -d "$BODY"
```

## デプロイ先

サーバー + Claude Code CLI + Node が動く環境:
- Cloud Run / Fly.io / Railway: Dockerfile で `claude` CLI と Drive/GitHub MCP を **事前インストール**（`npx -y` のコールドスタートを避ける）。`PLUGIN_DIR=/app/req-plugin` で固定。
  - **重要**: 現状の `p-queue` と `nonceStore` は in-process。Cloud Run でレプリカ化する場合、**`--max-instances=1` または `--concurrency=1 + --max-instances=1` の両方を必須**。レプリカを増やしたいなら BullMQ + Redis に外出しする必要あり（同時実行制御とリプレイ防御がレプリカを跨いで効かないため）
- GKE / EC2 / GCE: 常駐サーバーとして 1 インスタンス
- Lambda 等のサーバーレス: 不向き（claude バイナリの常駐・長時間実行のため）

ヘルスチェックは `/healthz`（liveness）と `/readyz`（DB両系統 SELECT 1, queueサイズ）を分離。

## 拡張アイデア

- 影響範囲が大きそうな会議だけ Webhook 発火（参加者数・会議長で判定）
- 要件定義の差分管理（前回 Drive Doc を読み込み diff として Issue 化）
- `output_language` パラメータで多言語対応（SKILL に `## 言語ポリシー` あり）
