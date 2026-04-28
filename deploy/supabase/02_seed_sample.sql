-- =====================================================
-- 動作確認用サンプルデータ (開発/CI 専用)
-- 本番 DB への投入を物理的に阻止するため、明示的に SEED_ALLOWED=1 を要求する
-- 実行例: psql -v SEED_ALLOWED=1 -f 02_seed_sample.sql
-- =====================================================
\if :{?SEED_ALLOWED}
\else
  \echo '[ERROR] seed sample requires explicit -v SEED_ALLOWED=1 (developer/CI only)'
  \quit 1
\endif

-- 環境名チェック: 本番 DB 名なら拒否（DB名で判定。本番は production_* を慣例とする）
DO $$
BEGIN
  IF current_database() LIKE 'production%' OR current_database() LIKE 'prod_%' THEN
    RAISE EXCEPTION 'seed forbidden in production database: %', current_database();
  END IF;
END$$;

INSERT INTO public.meetings (id, title, started_at, ended_at, participants, visibility) VALUES
  ('00000000-0000-0000-0000-000000000001',
   '週次企画ミーティング 2026-04-27',
   '2026-04-27T14:00:00Z',
   '2026-04-27T15:00:00Z',
   '[
      {"name":"田中","slack_user_id":"U001ABC","github_login":"tanaka","role":"PdM","is_decision_maker":true},
      {"name":"佐藤","slack_user_id":"U002DEF","github_login":"sato","role":"Eng","is_decision_maker":false}
    ]'::jsonb,
   'internal');

INSERT INTO public.transcripts (meeting_id, speaker, content, spoken_at) VALUES
  ('00000000-0000-0000-0000-000000000001', '田中', '会議室予約システムを Q3 でリリースしたい。', '2026-04-27T14:01:00Z'),
  ('00000000-0000-0000-0000-000000000001', '佐藤', '同時予約をどう排他するかが課題ですね。', '2026-04-27T14:02:00Z'),
  ('00000000-0000-0000-0000-000000000001', '田中', 'p99 300ms 以下、可用性 99.9% を目標にしましょう。', '2026-04-27T14:05:00Z');

-- 機微会議サンプル (アクセス拒否確認用)
INSERT INTO public.meetings (id, title, started_at, participants, visibility) VALUES
  ('00000000-0000-0000-0000-000000000099',
   '【機密】役員報酬改定',
   '2026-04-27T16:00:00Z',
   '[]'::jsonb,
   'confidential');
