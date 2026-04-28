// テスト共通: import 前に NODE_ENV と必須 env を埋める
process.env.NODE_ENV = "test";
process.env.SLACK_SIGNING_SECRET = process.env.SLACK_SIGNING_SECRET || "0".repeat(40);
process.env.TRANSCRIPT_WEBHOOK_SECRET = process.env.TRANSCRIPT_WEBHOOK_SECRET || "1".repeat(40);
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "sk-ant-test";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://test:test@localhost:5432/test";
process.env.STATUS_DATABASE_URL = process.env.STATUS_DATABASE_URL || process.env.DATABASE_URL;
process.env.DRIVE_ARCHIVE_FOLDER_ID = process.env.DRIVE_ARCHIVE_FOLDER_ID || "1A2B3CdefGHIjklMNOpqrSTUvwxYZ_test_folder_id";
process.env.GITHUB_REQUIREMENTS_REPO = process.env.GITHUB_REQUIREMENTS_REPO || "myorg/req";
process.env.GITHUB_PAT = process.env.GITHUB_PAT || "ghp_test";
process.env.PLUGIN_DIR = process.env.PLUGIN_DIR || ".";
process.env.SLACK_NOTIFY_CHANNEL = process.env.SLACK_NOTIFY_CHANNEL || "#test";
process.env.SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN || "xoxb-test";
// LOG_LEVEL が既に渡されていればそれを尊重 (デバッグ時用)
if (!process.env.LOG_LEVEL) process.env.LOG_LEVEL = "silent";
