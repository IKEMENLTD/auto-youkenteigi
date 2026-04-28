# Render × Supabase デプロイ手順

## 1. Supabase 側

1. Pro プロジェクトを **Tokyo (ap-northeast-1)** で作成
2. ロール用パスワードを 2 つ生成（例: `openssl rand -hex 32`）して環境変数に
3. CLI から psql 変数バインドで実行（推奨）:
   ```bash
   psql "$SUPABASE_ADMIN_DSN" \
     -v reader_pw="$READER_PW" \
     -v relay_pw="$RELAY_PW" \
     -f supabase/01_init_schema.sql
   ```
   Supabase Dashboard SQL Editor で流す場合は `:'reader_pw'` / `:'relay_pw'` を一時的に手で置換し、流し終わったら閉じる。
4. 動作確認用 seed は **明示的に許可フラグを付けないと流れない**:
   ```bash
   psql "$SUPABASE_ADMIN_DSN" -v SEED_ALLOWED=1 -f supabase/02_seed_sample.sql
   ```
   DB 名が `production*` で始まると自動で `RAISE EXCEPTION` で拒否される。
4. Settings → Database → Connection string で **Direct connection (port 5432)** を取得
5. 2つの DSN を組み立て:
   - `DATABASE_URL=postgresql://reader_app:<pass>@db.<ref>.supabase.co:5432/postgres?sslmode=require`
   - `STATUS_DATABASE_URL=postgresql://relay_app:<pass>@db.<ref>.supabase.co:5432/postgres?sslmode=require`

## 2. Render 側

1. New → Blueprint → リポジトリ選択 → `deploy/render.yaml` を読み込み
2. Singapore リージョン / Standard plan で起動
3. Environment タブで `sync: false` の env 全部に値を設定
4. `/var/data/gdrive/` に Drive credentials JSON を配置
   - Render Shell から `cat > /var/data/gdrive/credentials.json` で書き込み、または Secret Files で `/etc/secrets/credentials.json` に置いて起動時に cp
5. Health check が `/healthz` 200 になることを確認

## 3. Slack App

1. Slash Command: `/req-from-meeting`
   - Request URL: `https://<render-app>.onrender.com/slack/commands`
2. Bot Token Scopes: `chat:write`, `commands`
3. Signing Secret を `SLACK_SIGNING_SECRET` に
4. Bot Token を `SLACK_BOT_TOKEN` に

## 4. 文字起こしシステム → Webhook

```
POST https://<render-app>.onrender.com/webhook/transcript-ready
X-Timestamp: <epoch秒>
X-Signature: HMAC-SHA256("${X-Timestamp}.${body}", TRANSCRIPT_WEBHOOK_SECRET)
```

## 5. 既知の運用制約

| 項目 | 制約 | 対策 |
|---|---|---|
| Render SIGTERM | 30秒で SIGKILL | 25分ジョブ実行中の再デプロイは in-flight が殺される。`STALE_PROCESSING_AFTER_MS=2100000` (35分) を超えた `processing` は次回起動時に `failed(stuck_at_startup)` で sweep → Slack に再実行依頼を出す運用 |
| nonceストア | in-memory | `numInstances: 1` 固定。レプリカ化したいなら BullMQ + Upstash Redis に外出しが必要 |
| メモリ | Standard 2GB | claude + 3 MCP 同時起動で約 1-1.5GB 使用。`MAX_CONCURRENT_JOBS=2` 以上にすると OOM リスク |
| Drive MCP credentials | persistent disk | バックアップは Render に頼らず別途取得 (Render disk は単一インスタンス前提のため) |

## 6. 動作確認

```bash
# health check
curl https://<render-app>.onrender.com/healthz
# {"ok":true}

# readiness (DB 両方への接続)
curl https://<render-app>.onrender.com/readyz
# {"ok":true,"queue":{"size":0,"pending":0}}

# Slack で /req-from-meeting 00000000-0000-0000-0000-000000000001
# → Drive Doc + GitHub Issue が生成される

# 機密会議で拒否確認
# /req-from-meeting 00000000-0000-0000-0000-000000000099
# → "権限がありません。管理者に確認してください。"
```
