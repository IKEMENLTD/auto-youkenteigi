-- =====================================================
-- Supabase 初期スキーマ
-- 実行: Supabase Dashboard → SQL Editor で root として実行
-- =====================================================

-- 拡張: gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─────────────────────────────────────────────
-- 1. 文字起こしテーブル (アプリ側がここに INSERT する)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.meetings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL,
  ended_at      TIMESTAMPTZ,
  -- participants: [{ "name":"...", "slack_user_id":"U123", "github_login":"...", "role":"PM", "is_decision_maker":true }, ...]
  participants  JSONB NOT NULL DEFAULT '[]'::jsonb,
  visibility    TEXT NOT NULL DEFAULT 'internal'
                  CHECK (visibility IN ('public','internal','confidential'))
);
CREATE INDEX IF NOT EXISTS idx_meetings_started_at ON public.meetings(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetings_visibility ON public.meetings(visibility);

CREATE TABLE IF NOT EXISTS public.transcripts (
  id          BIGSERIAL PRIMARY KEY,
  meeting_id  UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  speaker     TEXT NOT NULL,
  content     TEXT NOT NULL,
  spoken_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transcripts_meeting ON public.transcripts(meeting_id, spoken_at);

-- ─────────────────────────────────────────────
-- 2. 中継サーバーの状態管理
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.req_processing_status (
  meeting_id        TEXT PRIMARY KEY,
  status            TEXT NOT NULL CHECK (status IN ('processing','success','failed')),
  drive_url         TEXT,
  github_issue_url  TEXT,
  error             TEXT,
  instance_id       TEXT,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_status_status_started ON public.req_processing_status(status, started_at);

-- ─────────────────────────────────────────────
-- 3. ロール作成
--    実行例: psql -v reader_pw="$READER_PW" -v relay_pw="$RELAY_PW" -f 01_init_schema.sql
--    psql 変数バインドを使うことで、placeholder のまま本番に流れる事故を防ぐ。
--    Supabase Dashboard SQL Editor で流す場合は :'reader_pw' 部分を一時的に手で置換する。
-- ─────────────────────────────────────────────
\if :{?reader_pw}
\else
  \echo '[ERROR] :reader_pw is required. Run with: psql -v reader_pw=...'
  \quit 1
\endif
\if :{?relay_pw}
\else
  \echo '[ERROR] :relay_pw is required. Run with: psql -v relay_pw=...'
  \quit 1
\endif

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reader_app') THEN
    EXECUTE format('CREATE ROLE reader_app LOGIN PASSWORD %L', :'reader_pw');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'relay_app') THEN
    EXECUTE format('CREATE ROLE relay_app LOGIN PASSWORD %L', :'relay_pw');
  END IF;
END$$;

-- ─────────────────────────────────────────────
-- 4. reader_app: transcript 読み取り専用 (DATABASE_URL 用)
--    default_transaction_read_only=on で書き込み試行を強制失敗
-- ─────────────────────────────────────────────
ALTER ROLE reader_app SET default_transaction_read_only = on;
GRANT CONNECT ON DATABASE postgres TO reader_app;
GRANT USAGE ON SCHEMA public TO reader_app;
GRANT SELECT ON public.meetings, public.transcripts TO reader_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO reader_app;

-- ─────────────────────────────────────────────
-- 5. relay_app: req_processing_status 専用 (STATUS_DATABASE_URL 用)
--    他テーブルへの権限なし。RW だが対象テーブル1つだけ
-- ─────────────────────────────────────────────
GRANT CONNECT ON DATABASE postgres TO relay_app;
GRANT USAGE ON SCHEMA public TO relay_app;
GRANT SELECT, INSERT, UPDATE ON public.req_processing_status TO relay_app;

-- ─────────────────────────────────────────────
-- 6. RLS は無効 (中継サーバー側で参加者認可しているため)
--    Supabase の anon/authenticated ロールから直接アクセスされる経路を物理的に塞ぐ
-- ─────────────────────────────────────────────
ALTER TABLE public.meetings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcripts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.req_processing_status DISABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.meetings, public.transcripts, public.req_processing_status FROM anon, authenticated;

-- 起動時 sweep の高速化: status='processing' 専用 partial index
CREATE INDEX IF NOT EXISTS idx_status_processing_stale
  ON public.req_processing_status(started_at)
  WHERE status='processing';

-- ─────────────────────────────────────────────
-- 7. 動作確認
-- ─────────────────────────────────────────────
SELECT rolname, rolconfig FROM pg_roles WHERE rolname IN ('reader_app','relay_app');
SELECT grantee, table_name, privilege_type
  FROM information_schema.role_table_grants
  WHERE grantee IN ('reader_app','relay_app')
  ORDER BY grantee, table_name, privilege_type;

-- =====================================================
-- Render に設定する DSN (パスワードと <project-ref> を差し替え)
--   DATABASE_URL=postgresql://reader_app:PASS@db.<project-ref>.supabase.co:5432/postgres?sslmode=require
--   STATUS_DATABASE_URL=postgresql://relay_app:PASS@db.<project-ref>.supabase.co:5432/postgres?sslmode=require
--
-- 重要: ポートは 5432 (direct connection) を使用。
--      6543 (transaction pooler) は prepared statement 不可で node-pg と相性が悪い。
--      session pooler は 6543 + ?pgbouncer=true&pool_mode=session で別経路。
-- =====================================================
