// 中継サーバー: Slack コマンド + 文字起こしシステムからの Webhook を両方受ける
//
// 起動: node server.js
//
// 必須env:
//   SLACK_SIGNING_SECRET       - Slack署名検証用（>=32文字）
//   TRANSCRIPT_WEBHOOK_SECRET  - 文字起こしWebhook検証用（>=32文字）
//   ANTHROPIC_API_KEY          - Claude Code用
//   DATABASE_URL               - 文字起こしDB
//   DRIVE_ARCHIVE_FOLDER_ID    - 保存先 Drive フォルダID
//   GITHUB_REQUIREMENTS_REPO   - 例: "myorg/requirements"
//   GITHUB_PAT                 - Fine-grained PAT (Issues:write, Contents:read on 上記repo)
//   PLUGIN_DIR                 - プラグイン .claude-plugin/ を含むディレクトリ
//   SLACK_NOTIFY_CHANNEL       - Webhook起動時の通知先チャンネル
//   SLACK_BOT_TOKEN            - Slack投稿用
// 任意env:
//   PORT (default 3000)
//   MAX_CONCURRENT_JOBS (default 2)
//   CLAUDE_TIMEOUT_MS (default 25min - response_url有効期限30minより短く)
//   ALLOWED_RESPONSE_HOSTS (default "hooks.slack.com")
//   AUTHZ_REQUIRE_PARTICIPANT (default "true" 推奨)
//   LOG_LEVEL (default "info")

import express from "express";
import { spawn } from "child_process";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "node:url";
import { LRUCache } from "lru-cache";
import PQueue from "p-queue";
import treeKill from "tree-kill";
import pino from "pino";
import pinoHttp from "pino-http";
import { Ajv } from "ajv";
import pg from "pg";
import * as promClient from "prom-client";
import * as Sentry from "@sentry/node";

const IS_TEST = process.env.NODE_ENV === "test";
const IS_PRODUCTION = process.env.NODE_ENV === "production";

// ────────────────────────────────────────
// 起動時アサーション: 必須env欠落で即exit (テスト時はスキップ)
// ────────────────────────────────────────
const REQUIRED_ENV = [
  "SLACK_SIGNING_SECRET",
  "TRANSCRIPT_WEBHOOK_SECRET",
  "ANTHROPIC_API_KEY",
  "DATABASE_URL",
  "DRIVE_ARCHIVE_FOLDER_ID",
  "GITHUB_REQUIREMENTS_REPO",
  "GITHUB_PAT",
  "PLUGIN_DIR",
  "SLACK_NOTIFY_CHANNEL",
  "SLACK_BOT_TOKEN",
];

if (!IS_TEST) {
  const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k] || process.env[k].length === 0);
  if (missingEnv.length > 0) {
    console.error(`[FATAL] missing env: ${missingEnv.join(", ")}`);
    process.exit(1);
  }
  for (const k of ["SLACK_SIGNING_SECRET", "TRANSCRIPT_WEBHOOK_SECRET"]) {
    if (process.env[k].length < 32) {
      console.error(`[FATAL] ${k} must be >= 32 chars`);
      process.exit(1);
    }
  }
  if (IS_PRODUCTION && (!process.env.PGSSLMODE || process.env.PGSSLMODE === "disable")) {
    console.error("[FATAL] PGSSLMODE must be set to 'verify-full' (or 'require') in production");
    process.exit(1);
  }
  if (IS_PRODUCTION && !process.env.METRICS_BEARER_TOKEN) {
    console.error("[FATAL] METRICS_BEARER_TOKEN required in production (/metrics 公開を防ぐため)");
    process.exit(1);
  }
  // 認可関連の env は本番で false 設定を fail-closed (タイポ "True"/"1"/"yes" 等は拒否)
  for (const key of ["AUTHZ_REQUIRE_PARTICIPANT", "WEBHOOK_AUTHZ_REQUIRE_REQUESTER"]) {
    const v = process.env[key];
    if (v !== undefined && v !== "true" && v !== "false") {
      console.error(`[FATAL] ${key} must be exactly "true" or "false" (got: ${JSON.stringify(v)})`);
      process.exit(1);
    }
    if (IS_PRODUCTION && v === "false") {
      console.error(`[FATAL] ${key}=false is forbidden in production (認可バイパス防止)`);
      process.exit(1);
    }
  }
}

const log = pino({ level: process.env.LOG_LEVEL || (IS_TEST ? "silent" : "info") });

// ────────────────────────────────────────
// Sentry (オプショナル)
// ────────────────────────────────────────
if (process.env.SENTRY_DSN && !IS_TEST) {
  try {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || "development",
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
      release: process.env.RENDER_GIT_COMMIT || process.env.GIT_SHA || "unknown",
      sendDefaultPii: false,
      // PII フィルタ: HTTP body / query / header と breadcrumb の機微情報を除去
      beforeSend(event) {
        if (event.request) {
          delete event.request.data;
          delete event.request.cookies;
          delete event.request.query_string;
        }
        if (event.breadcrumbs) {
          event.breadcrumbs = event.breadcrumbs.filter(b =>
            b.category !== "http" && b.category !== "fetch"
          );
        }
        return event;
      },
      beforeBreadcrumb(b) {
        if (b.category === "http" || b.category === "fetch") return null;
        return b;
      },
    });
    log.info("sentry initialized");
  } catch (e) {
    console.error("[WARN] sentry init failed:", e?.message);
  }
}
const captureException = (e, ctx) => {
  if (process.env.SENTRY_DSN && !IS_TEST) {
    try { Sentry.captureException(e, { extra: ctx }); } catch {}
  }
};

// ────────────────────────────────────────
// Prometheus メトリクス
// ────────────────────────────────────────
const metricsRegistry = new promClient.Registry();
promClient.collectDefaultMetrics({ register: metricsRegistry });

const httpReqs = new promClient.Counter({
  name: "http_requests_total",
  help: "HTTP リクエスト総数",
  labelNames: ["method", "route", "status"],
  registers: [metricsRegistry],
});
const claudeJobs = new promClient.Counter({
  name: "claude_jobs_total",
  help: "claude 実行ジョブ数",
  labelNames: ["status"], // success | failed
  registers: [metricsRegistry],
});
const claudeJobDuration = new promClient.Histogram({
  name: "claude_job_duration_seconds",
  help: "claude 1ジョブ所要時間",
  buckets: [10, 30, 60, 120, 300, 600, 1200, 1800],
  registers: [metricsRegistry],
});
const authzRejects = new promClient.Counter({
  name: "authz_rejects_total",
  help: "認可拒否数",
  labelNames: ["reason", "path"],
  registers: [metricsRegistry],
});
const replayRejects = new promClient.Counter({
  name: "replay_rejects_total",
  help: "署名/タイムスタンプ拒否数",
  labelNames: ["path"],
  registers: [metricsRegistry],
});
const queueGauge = new promClient.Gauge({
  name: "claude_queue_size",
  help: "キュー内ジョブ数 (size + pending)",
  collect() { try { this.set((queue?.size || 0) + (queue?.pending || 0)); } catch {} },
  registers: [metricsRegistry],
});
const inflightGauge = new promClient.Gauge({
  name: "claude_inflight",
  help: "in-flight ジョブ数 (in-process Set)",
  collect() { try { this.set(inflight?.size || 0); } catch {} },
  registers: [metricsRegistry],
});
export { metricsRegistry };

const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_JOBS || 2);
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 25 * 60 * 1000);
const ALLOWED_RESPONSE_HOSTS = (process.env.ALLOWED_RESPONSE_HOSTS || "hooks.slack.com")
  .split(",").map(s => s.trim());
const AUTHZ_REQUIRE_PARTICIPANT = (process.env.AUTHZ_REQUIRE_PARTICIPANT || "true") === "true";
const STALE_PROCESSING_AFTER_MS = Number(process.env.STALE_PROCESSING_AFTER_MS || 35 * 60 * 1000);
const PLUGIN_DIR_RESOLVED = path.resolve(process.env.PLUGIN_DIR || ".");
const MCP_CONFIG_PATH = path.join(PLUGIN_DIR_RESOLVED, "mcp.json");
const SKILL_NAMESPACE = process.env.SKILL_NAMESPACE || "transcript-to-requirements";
const INSTANCE_ID = process.env.HOSTNAME || `pid-${process.pid}`;

// ────────────────────────────────────────
// Postgres: 接続を 2 系統に分離
//   pool       : transcript-db / meetings 参照用（RO ロール）
//   statusPool : req_processing_status 用（RW ロール）
// テスト時は createPools() を呼ばず、test/setup から手動注入する。
// ────────────────────────────────────────
function poolSslOpts() {
  if (process.env.PGSSLMODE === "verify-full") return { rejectUnauthorized: true };
  if (process.env.PGSSLMODE === "disable") return false;
  return { rejectUnauthorized: false };
}

let pool;
let statusPool;

export function setPoolsForTest({ pool: p, statusPool: sp }) {
  if (!IS_TEST) throw new Error("setPoolsForTest is test-only API");
  pool = p;
  statusPool = sp;
}

// テスト時のみ shutdown フラグを操作（drain 503 シナリオ用）
export function setShuttingDownForTest(v) {
  if (!IS_TEST) throw new Error("setShuttingDownForTest is test-only API");
  shuttingDown = !!v;
}

// テスト時の状態リセット (シナリオ独立性のため)
// 進行中ジョブを drain してから state を初期化する。シナリオ間の Promise 漏れを防ぐ。
export async function resetStateForTest({ keepMetrics = false, drainTimeoutMs = 3000 } = {}) {
  if (!IS_TEST) throw new Error("resetStateForTest is test-only API");
  // 進行中ジョブの drain (タイムアウト保険付き)
  try {
    await Promise.race([
      queue.onIdle(),
      new Promise(r => setTimeout(r, drainTimeoutMs)),
    ]);
    queue.clear();
  } catch {}
  inflight.clear();
  nonceStore.clear();
  shuttingDown = false;
  if (!keepMetrics) {
    try { metricsRegistry.resetMetrics(); } catch {}
  }
}

function createPools() {
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: poolSslOpts(),
    max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000,
  });
  statusPool = new pg.Pool({
    connectionString: process.env.STATUS_DATABASE_URL || process.env.DATABASE_URL,
    ssl: poolSslOpts(),
    max: 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000,
  });
}

async function assertReadOnly() {
  try {
    const r = await pool.query("SHOW transaction_read_only");
    if (r.rows[0]?.transaction_read_only !== "on") {
      const msg = "DATABASE_URL is NOT a read-only role. Use a read-only role for transcript access.";
      if (IS_PRODUCTION) { log.error(msg); process.exit(1); }
      else { log.warn(msg + " (warn-only in non-production)"); }
    }
  } catch (e) {
    log.error({ err: e.message }, "DB connectivity check failed");
    if (IS_PRODUCTION) process.exit(1);
  }
}

async function ensureStatusSchema() {
  await statusPool.query(`
    CREATE TABLE IF NOT EXISTS req_processing_status (
      meeting_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      drive_url TEXT,
      github_issue_url TEXT,
      error TEXT,
      instance_id TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at TIMESTAMPTZ
    )
  `).catch(e => {
    log.error({ err: e.message }, "status table init failed");
    if (IS_PRODUCTION) process.exit(1);
  });
  await statusPool.query(
    `ALTER TABLE req_processing_status ADD COLUMN IF NOT EXISTS instance_id TEXT`
  ).catch(e => log.warn({ err: e.message }, "instance_id column add failed (ok if no permission)"));
  // 監査ログ用 (誰が要件定義生成を依頼したか)
  await statusPool.query(
    `ALTER TABLE req_processing_status ADD COLUMN IF NOT EXISTS requester_slack_user_id TEXT`
  ).catch(e => log.warn({ err: e.message }, "requester column add failed (ok if no permission)"));
  // 起動時 sweep
  await statusPool.query(
    `UPDATE req_processing_status SET status='failed', error='stuck_at_startup', finished_at=now()
       WHERE status='processing'
         AND instance_id = $2
         AND started_at < now() - ($1::int || ' milliseconds')::interval`,
    [STALE_PROCESSING_AFTER_MS, INSTANCE_ID]
  ).catch(e => log.warn({ err: e.message }, "startup stale sweep failed"));
}

// ────────────────────────────────────────
// 認可: Slack user / 機微会議の参加者判定
// ────────────────────────────────────────
async function authorizeMeetingAccess(meetingId, slackUserId) {
  if (!AUTHZ_REQUIRE_PARTICIPANT) return { ok: true };
  try {
    const r = await pool.query(
      `SELECT visibility, participants FROM meetings WHERE id = $1`,
      [meetingId]
    );
    if (r.rows.length === 0) return { ok: false, reason: "meeting_not_found" };
    const m = r.rows[0];
    if (m.visibility === "confidential") return { ok: false, reason: "confidential" };
    if (slackUserId) {
      const participants = Array.isArray(m.participants) ? m.participants : (m.participants?.list || []);
      // 厳格化: p.id フォールバックを削除 (内部 ID と Slack ID 衝突による偽装を防ぐ)
      const isParticipant = participants.some(p => p.slack_user_id === slackUserId);
      if (!isParticipant) return { ok: false, reason: "not_a_participant" };
    }
    return { ok: true };
  } catch (e) {
    log.error({ err: e.message, meetingId }, "authz query failed");
    return { ok: false, reason: "authz_error" };
  }
}

// ────────────────────────────────────────
// 冪等性: 二重起動ガード
// ────────────────────────────────────────
const inflight = new Set();

async function tryClaim(meetingId, force = false, requesterSlackUserId = null) {
  if (inflight.has(meetingId)) return { claimed: false, reason: "already_running" };
  // 古い processing は stale 扱いで再 claim 可能にする
  const staleMs = STALE_PROCESSING_AFTER_MS;
  if (!force) {
    const r = await statusPool.query(
      `SELECT status, drive_url, github_issue_url, started_at,
              (started_at < now() - ($2::int || ' milliseconds')::interval) AS is_stale
         FROM req_processing_status WHERE meeting_id = $1`,
      [meetingId, staleMs]
    ).catch((e) => { log.error({ err: e.message }, "tryClaim SELECT failed"); return null; });
    if (r === null) return { claimed: false, reason: "db_error" }; // fail-closed
    const row = r.rows[0];
    if (row?.status === "success") {
      return { claimed: false, reason: "already_succeeded", existing: row };
    }
    if (row?.status === "processing" && !row.is_stale) {
      return { claimed: false, reason: "already_processing" };
    }
    // is_stale または failed の場合は再 claim
  }
  inflight.add(meetingId);
  const insert = await statusPool.query(
    `INSERT INTO req_processing_status(meeting_id, status, instance_id, requester_slack_user_id)
     VALUES ($1, 'processing', $2, $3)
     ON CONFLICT (meeting_id) DO UPDATE
       SET status='processing', instance_id=$2, requester_slack_user_id=$3,
           started_at=now(), finished_at=NULL, error=NULL`,
    [meetingId, INSTANCE_ID, requesterSlackUserId]
  ).catch((e) => { log.error({ err: e.message }, "claim insert failed"); return null; });
  if (insert === null) {
    inflight.delete(meetingId);
    return { claimed: false, reason: "db_error" };
  }
  return { claimed: true };
}

async function release(meetingId, status, fields = {}) {
  inflight.delete(meetingId);
  await statusPool.query(
    `UPDATE req_processing_status
       SET status=$2, drive_url=$3, github_issue_url=$4, error=$5, finished_at=now()
       WHERE meeting_id=$1`,
    [meetingId, status, fields.drive_url || null, fields.github_issue_url || null, fields.error || null]
  ).catch(e => log.warn({ err: e.message }, "release update failed"));
}

// ────────────────────────────────────────
// Replay防御: nonceストア (5分TTL)
// 起動 epoch 以前の timestamp を持つ署名は拒否 (再起動 → in-memory nonce 消去 →
// 5分以内の旧署名再受理を防ぐ。完全な対策は Redis 共有 nonce が必要)
// ────────────────────────────────────────
const PROCESS_START_TS_SEC = Math.floor(Date.now() / 1000);
const nonceStore = new LRUCache({ max: 10_000, ttl: 5 * 60 * 1000 });

// ────────────────────────────────────────
// 同時実行キュー (queue 飽和時 DoS 防止のため maxQueued を強制)
// ────────────────────────────────────────
const MAX_QUEUED = Number(process.env.MAX_QUEUED_JOBS || 50);
const queue = new PQueue({ concurrency: MAX_CONCURRENT });
function isQueueSaturated() { return (queue.size + queue.pending) >= MAX_QUEUED; }

// ────────────────────────────────────────
// JSON Schema: スキル戻り値強制
// ────────────────────────────────────────
const ajv = new Ajv({ allErrors: true });
const resultSchema = {
  type: "object",
  required: ["status", "meeting_id", "action"],
  additionalProperties: true,
  properties: {
    status: { enum: ["success", "partial", "failed"] },
    action: { enum: ["created", "updated"] },
    meeting_id: { type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" },
    drive_url: { type: "string" },   // 詳細検証は isValidDriveUrl() で別途 (host 完全一致)
    drive_parent_folder_id: { type: "string", maxLength: 80 }, // isValidDriveParent() で env と一致を確認
    github_issue_url: { type: "string" },
    summary: {
      type: "object",
      properties: {
        functional_requirements: { type: "number" },
        non_functional_requirements: { type: "number" },
        open_questions: { type: "number" },
        child_issues_created: { type: "number" },
      },
    },
    errors: { type: "array", items: { type: "string", maxLength: 64, pattern: "^[a-z0-9_]+$" } },
  },
};
const validateResult = ajv.compile(resultSchema);

// GitHub Issue URL の厳密検証 (prefix-match の "myorg/req" vs "myorg/req-evil" 問題を防ぐ)
export function isValidGithubIssueUrl(url, repo = process.env.GITHUB_REQUIREMENTS_REPO) {
  if (typeof url !== "string" || !repo) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:" || u.host !== "github.com") return false;
  const expectedPath = `/${repo}/issues/`;
  if (!u.pathname.startsWith(expectedPath)) return false;
  const tail = u.pathname.slice(expectedPath.length);
  if (!/^[0-9]+$/.test(tail)) return false;
  if (u.search) return false;       // クエリ禁止
  // fragment は許可 (#issuecomment-XXX)
  return true;
}

// Drive URL の host 完全一致検証
// 旧 prefix 正規表現 ^https://(docs|drive)\.google\.com/ は
// `docs.google.com.evil.com` を許してしまう (sub-host hijack)
export function isValidDriveUrl(url) {
  if (typeof url !== "string") return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:") return false;
  return u.host === "docs.google.com" || u.host === "drive.google.com";
}

// Drive parent folder ID が env と一致するか検証
// host 完全一致だけでは「攻撃者が自分の Drive に置いたファイル URL を返させる」攻撃を防げない
// → スキル戻り値に drive_parent_folder_id を必須化し、DRIVE_ARCHIVE_FOLDER_ID と完全一致のみ許可
export function isValidDriveParent(folderId, expected = process.env.DRIVE_ARCHIVE_FOLDER_ID) {
  if (typeof folderId !== "string" || !expected) return false;
  // Google Drive folder ID 形式: 28-44 文字の base64-url-safe
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(folderId)) return false;
  return folderId === expected;
}

// ────────────────────────────────────────
// Express セットアップ
// ────────────────────────────────────────
export const app = express();
app.use(pinoHttp({ logger: log }));
app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true, verify: (req, _res, buf) => { req.rawBody = buf; } }));

// shutdown drain 中は新規ジョブ受付を 503 で拒否（drain を加速）
let shuttingDown = false;
app.use((req, res, next) => {
  if (shuttingDown && (req.path === "/slack/commands" || req.path === "/webhook/transcript-ready")) {
    return res.status(503).json({ ok: false, reason: "shutting_down" });
  }
  next();
});

// HTTP メトリクス（cardinality 爆発防止のため req.path フォールバックは削除）
const KNOWN_ROUTES = new Set([
  "/healthz", "/readyz", "/metrics",
  "/slack/commands", "/webhook/transcript-ready",
]);
app.use((req, res, next) => {
  res.on("finish", () => {
    let route = req.route?.path;
    if (!route) route = KNOWN_ROUTES.has(req.path) ? req.path : "unknown";
    httpReqs.labels(req.method, route, String(res.statusCode)).inc();
  });
  next();
});

// ────────────────────────────────────────
// 入力検証 (テストから直接呼ぶため export)
// ────────────────────────────────────────
// UUID は小文字限定。大文字混在で受理すると Ajv schema (小文字 pattern) と矛盾するため。
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function isValidUuid(s) { return typeof s === "string" && UUID_RE.test(s); }

export function isAllowedHost(url, hosts = ALLOWED_RESPONSE_HOSTS) {
  // hostname を使う (port を除外。hooks.slack.com:443 を hooks.slack.com として扱う)
  try { return hosts.includes(new URL(url).hostname); } catch { return false; }
}

export function safeTimingEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch { return false; }
}

// ────────────────────────────────────────
// claude プロセス起動 (キュー経由)
// テスト時は setRunClaudeForTest() でスタブ差し替え可能
// ────────────────────────────────────────
let runClaudeImpl;
export function setRunClaudeForTest(fn) {
  if (!IS_TEST) throw new Error("setRunClaudeForTest is test-only API");
  runClaudeImpl = fn;
}
export function runClaude(meetingId) { return (runClaudeImpl || _runClaudeReal)(meetingId); }

function _runClaudeReal(meetingId) {
  return new Promise((resolve) => {
    let resolved = false;
    const safeResolve = (v) => { if (!resolved) { resolved = true; resolve(v); } };

    // 子プロセスに渡す env は最小限に絞る（PAT等の不要な暴露を避ける）
    const childEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME || process.env.USERPROFILE,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      DATABASE_URL: process.env.DATABASE_URL, // transcript-db MCP用 (RO)
      DRIVE_ARCHIVE_FOLDER_ID: process.env.DRIVE_ARCHIVE_FOLDER_ID,
      GITHUB_REQUIREMENTS_REPO: process.env.GITHUB_REQUIREMENTS_REPO,
      GITHUB_PAT: process.env.GITHUB_PAT,
      GDRIVE_CREDS_DIR: process.env.GDRIVE_CREDS_DIR,
      GDRIVE_CLIENT_ID: process.env.GDRIVE_CLIENT_ID,
      GDRIVE_CLIENT_SECRET: process.env.GDRIVE_CLIENT_SECRET,
      PGSSLMODE: process.env.PGSSLMODE,
      LANG: process.env.LANG,
    };

    const claude = spawn("claude", [
      "-p", `/${SKILL_NAMESPACE}:req-from-meeting ${meetingId}`,
      "--plugin-dir", PLUGIN_DIR_RESOLVED,
      "--strict-mcp-config",
      "--mcp-config", MCP_CONFIG_PATH,
      "--setting-sources", "project",
      "--permission-mode", "default",
      // Read/Write は allowedTools から外す。絶対パスで .env を読まれるリスク (レッドチーム指摘)。
      // 文字起こし・要件定義書の入出力はすべて MCP 経由で行う。
      "--allowedTools",
      "mcp__transcript-db__get_transcript",
      "mcp__transcript-db__list_recent_meetings",
      "mcp__google-drive__create_file",
      "mcp__google-drive__update_file",
      "mcp__google-drive__search_files",
      "mcp__github__create_issue",
      "mcp__github__update_issue",
      "mcp__github__add_issue_comment",
      "mcp__github__list_issues",
      "--output-format", "json",
      "--max-turns", "30",
    ], {
      env: childEnv,
      cwd: PLUGIN_DIR_RESOLVED,
      detached: true,        // プロセスグループ作成
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "", stderr = "";
    // stdout/stderr に上限を設けて OOM を防ぐ (claude プロセスの暴走対策)
    const STDOUT_MAX = Number(process.env.CLAUDE_STDOUT_MAX_BYTES || 4 * 1024 * 1024); // 4MB
    const STDERR_MAX = 64 * 1024; // 64KB
    let stdoutOversized = false;
    claude.stdout.on("data", d => {
      if (stdout.length + d.length > STDOUT_MAX) {
        if (!stdoutOversized) {
          stdoutOversized = true;
          log.warn({ meetingId, pid: claude.pid }, "claude stdout exceeded cap, killing");
          treeKill(claude.pid, "SIGKILL", () => {});
        }
        return;
      }
      stdout += d;
    });
    claude.stderr.on("data", d => {
      if (stderr.length >= STDERR_MAX) return;
      stderr += d.toString().slice(0, STDERR_MAX - stderr.length);
    });

    const timeout = setTimeout(() => {
      log.warn({ meetingId, pid: claude.pid }, "claude timeout - tree-kill");
      treeKill(claude.pid, "SIGTERM", (err) => {
        if (err) log.error({ err: err.message }, "tree-kill SIGTERM failed");
        setTimeout(() => treeKill(claude.pid, "SIGKILL", () => {}), 5_000);
      });
    }, TIMEOUT_MS);

    claude.on("error", (err) => {
      clearTimeout(timeout);
      log.error({ err: err.message, meetingId }, "spawn error");
      safeResolve({ ok: false, error: "spawn_failed" });
    });

    claude.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        log.error({ code, meetingId, stderr: stderr.slice(0, 2000) }, "claude exit non-zero");
        return safeResolve({ ok: false, error: `exit_${code}` });
      }
      try {
        const wrapper = JSON.parse(stdout);
        const data = parseInnerResult(wrapper.result);
        if (!data) return safeResolve({ ok: false, error: "empty_result" });
        if (!validateResult(data)) {
          log.warn({ errs: validateResult.errors }, "schema validation failed");
          return safeResolve({ ok: false, error: "schema_invalid" });
        }
        if (data.drive_url && !isValidDriveUrl(data.drive_url)) {
          return safeResolve({ ok: false, error: "drive_url_untrusted" });
        }
        // drive_url が ある場合、parent folder ID が env と一致することを確認
        // (host 偽装は防げても「攻撃者の本物 Drive ファイル URL」は防げないため)
        if (data.drive_url && !isValidDriveParent(data.drive_parent_folder_id)) {
          return safeResolve({ ok: false, error: "drive_parent_untrusted" });
        }
        if (data.github_issue_url && !isValidGithubIssueUrl(data.github_issue_url)) {
          return safeResolve({ ok: false, error: "github_url_untrusted" });
        }
        safeResolve({ ok: true, data });
      } catch (e) {
        log.error({ err: e.message }, "result parse failed");
        safeResolve({ ok: false, error: "parse_failed" });
      }
    });
  });
}

// プロトタイプ汚染防止 reviver
export function safeJsonReviver(key, value) {
  if (key === "__proto__" || key === "constructor" || key === "prototype") return undefined;
  return value;
}

// 戻り値が string でも object でも、フェンス付きでも抽出 (<result>タグ優先)
export function parseInnerResult(raw) {
  if (!raw) return null;
  if (typeof raw === "object") {
    // object 直渡しでも __proto__ を除去
    return JSON.parse(JSON.stringify(raw), safeJsonReviver);
  }
  let s = String(raw).trim();
  // <result>...</result> タグ優先
  const tag = s.match(/<result>\s*([\s\S]*?)\s*<\/result>/i);
  if (tag) s = tag[1].trim();
  // ```json ... ``` フェンス除去
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s, safeJsonReviver); } catch {}
  // 最後の {...} ブロック抽出
  const lastBrace = s.lastIndexOf("}");
  const firstBrace = s.indexOf("{");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try { return JSON.parse(s.slice(firstBrace, lastBrace + 1), safeJsonReviver); } catch {}
  }
  return null;
}

// ────────────────────────────────────────
// Slack整形（外部URLは事前検証済み前提だが念押し）
// ────────────────────────────────────────
export function formatResult(data) {
  if (!data) return "結果が取れませんでした";
  const s = data.summary || {};
  const driveSafe = isValidDriveUrl(data.drive_url) ? data.drive_url : "(失敗)";
  const ghSafe = isValidGithubIssueUrl(data.github_issue_url) ? data.github_issue_url : "(失敗)";
  const lines = [
    `要件定義を ${data.action === "updated" ? "更新" : "作成"} しました (会議: \`${data.meeting_id}\`)`,
    `Drive: ${driveSafe}`,
    `GitHub: ${ghSafe}`,
    `機能要件 ${s.functional_requirements ?? "?"}件 / 非機能 ${s.non_functional_requirements ?? "?"}件 / 未確定 ${s.open_questions ?? "?"}件`,
  ];
  if (data.status === "partial") lines.push(`部分エラー (詳細はサーバーログ参照)`);
  return lines.join("\n");
}

async function postToSlack(channel, text) {
  return fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.SLACK_BOT_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ channel, text }),
  });
}

// ────────────────────────────────────────
// Slack Slash Command
// ────────────────────────────────────────
export function verifySlack(req) {
  const tsRaw = req.headers["x-slack-request-timestamp"];
  const sig = req.headers["x-slack-signature"];
  if (!tsRaw || !sig) return false;
  if (!req.rawBody) return false;  // text/plain など parser が走らないケース防御
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 60 * 5) return false;
  if (ts < PROCESS_START_TS_SEC) return false; // 起動 epoch 以前 = 別インスタンスでキャプチャ済みリプレイ
  const nonceKey = `slack:${tsRaw}:${sig}`;
  if (nonceStore.has(nonceKey)) return false;
  const base = `v0:${tsRaw}:${req.rawBody.toString()}`;
  const mine = "v0=" + crypto
    .createHmac("sha256", process.env.SLACK_SIGNING_SECRET)
    .update(base).digest("hex");
  if (!safeTimingEqual(mine, sig)) return false;
  nonceStore.set(nonceKey, true);
  return true;
}

app.post("/slack/commands", async (req, res) => {
  if (!verifySlack(req)) {
    replayRejects.labels("/slack/commands").inc();
    return res.status(401).end();
  }

  const meetingId = (req.body.text || "").trim();
  const responseUrl = req.body.response_url;
  const slackUserId = req.body.user_id;

  if (!isAllowedHost(responseUrl)) {
    log.warn({ responseUrl }, "untrusted response_url host");
    return res.status(400).json({ text: "invalid response_url" });
  }
  if (!isValidUuid(meetingId)) {
    return res.json({ text: "使い方: `/req-from-meeting <UUID>`（小文字hex 8-4-4-4-12形式）" });
  }

  const authz = await authorizeMeetingAccess(meetingId, slackUserId);
  if (!authz.ok) {
    log.warn({ meetingId, slackUserId, reason: authz.reason }, "slack authz reject");
    authzRejects.labels(authz.reason || "unknown", "/slack/commands").inc();
    // 外部に reason を出さない（IDOR で会議の存在/機密フラグを漏らさない）
    return res.json({ text: "権限がありません。管理者に確認してください。" });
  }

  if (isQueueSaturated()) {
    log.warn({ meetingId, queueSize: queue.size + queue.pending }, "slack queue saturated");
    return res.json({ text: "現在処理が混雑しています。少し待ってから再実行してください。" });
  }

  const claim = await tryClaim(meetingId, false, slackUserId);
  if (!claim.claimed) {
    log.info({ meetingId, reason: claim.reason }, "slack claim rejected");
    if (claim.reason === "already_succeeded") {
      const existingDrive = isValidDriveUrl(claim.existing.drive_url || "") ? claim.existing.drive_url : "";
      const existingGh = isValidGithubIssueUrl(claim.existing.github_issue_url || "") ? claim.existing.github_issue_url : "";
      return res.json({
        response_type: "in_channel",
        text: `既に生成済み: ${existingDrive} / ${existingGh}（再生成は admin に依頼）`
      });
    }
    return res.json({ text: "処理中または完了済みです。少し待ってから再実行してください。" });
  }

  res.json({ response_type: "in_channel", text: `要件定義を生成中… (会議: \`${meetingId}\`, slot: ${queue.size + queue.pending}本待ち)` });

  queue.add(async () => {
    const endTimer = claudeJobDuration.startTimer();
    const result = await runClaude(meetingId);
    endTimer();
    const errorId = crypto.randomUUID();
    if (result.ok) {
      claudeJobs.labels("success").inc();
      await release(meetingId, "success", { drive_url: result.data.drive_url, github_issue_url: result.data.github_issue_url });
    } else {
      claudeJobs.labels("failed").inc();
      await release(meetingId, "failed", { error: result.error });
      log.error({ errorId, meetingId, error: result.error }, "job failed");
      captureException(new Error(`claude job failed: ${result.error}`), { meetingId, errorId, source: "slack" });
    }
    const message = result.ok
      ? formatResult(result.data)
      : `失敗 (会議: \`${meetingId}\`, error_id: ${errorId}) - 詳細はサーバーログ参照`;
    await fetch(responseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message, response_type: "in_channel" }),
    }).catch(e => log.warn({ err: e.message }, "response_url POST failed"));
  });
});

// ────────────────────────────────────────
// Webhook (X-Timestamp必須でリプレイ防御)
// ────────────────────────────────────────
export function verifyWebhook(req) {
  const sig = req.headers["x-signature"];
  const tsRaw = req.headers["x-timestamp"];
  if (!sig || !tsRaw) return false;
  if (!req.rawBody) return false;
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 60 * 5) return false;
  if (ts < PROCESS_START_TS_SEC) return false;
  const nonceKey = `wh:${tsRaw}:${sig}`;
  if (nonceStore.has(nonceKey)) return false;
  const base = `${tsRaw}.${req.rawBody.toString()}`;
  const mine = crypto
    .createHmac("sha256", process.env.TRANSCRIPT_WEBHOOK_SECRET)
    .update(base).digest("hex");
  if (!safeTimingEqual(mine, sig)) return false;
  nonceStore.set(nonceKey, true);
  return true;
}

app.post("/webhook/transcript-ready", async (req, res) => {
  if (!verifyWebhook(req)) {
    replayRejects.labels("/webhook/transcript-ready").inc();
    return res.status(401).end();
  }

  const { meeting_id, title, requester_slack_user_id } = req.body;
  if (!isValidUuid(meeting_id)) return res.status(400).json({ error: "meeting_id_invalid" });

  // Webhook 経路でも参加者検証を強制 (secret 漏洩で internal 全会議流出を防ぐ)
  // requester_slack_user_id が必須。文字起こしシステム側で会議オーナーの slack_user_id を payload に含めること。
  // 旧運用との互換のため WEBHOOK_AUTHZ_REQUIRE_REQUESTER=false で一時的に skip 可だが、本番は true 必須。
  const requireRequester = (process.env.WEBHOOK_AUTHZ_REQUIRE_REQUESTER || "true") === "true";
  if (requireRequester && !requester_slack_user_id) {
    log.warn({ meeting_id }, "webhook missing requester_slack_user_id");
    authzRejects.labels("missing_requester", "/webhook/transcript-ready").inc();
    return res.status(400).json({ error: "requester_required" });
  }
  const authz = await authorizeMeetingAccess(meeting_id, requester_slack_user_id || null);
  if (!authz.ok) {
    log.warn({ meeting_id, reason: authz.reason }, "webhook authz reject");
    authzRejects.labels(authz.reason || "unknown", "/webhook/transcript-ready").inc();
    return res.status(403).json({ error: "forbidden" }); // 詳細は出さない
  }

  if (isQueueSaturated()) {
    log.warn({ meeting_id, queueSize: queue.size + queue.pending }, "webhook queue saturated");
    return res.status(429).json({ error: "queue_saturated" });
  }

  const claim = await tryClaim(meeting_id, false, requester_slack_user_id);
  if (!claim.claimed) {
    log.info({ meeting_id, reason: claim.reason }, "webhook claim rejected");
    return res.status(202).json({ accepted: false }); // reason は外部に出さない
  }

  res.status(202).json({ accepted: true });

  await postToSlack(
    process.env.SLACK_NOTIFY_CHANNEL,
    `会議「${title || meeting_id}」の要件定義を自動生成中…`
  );

  queue.add(async () => {
    const endTimer = claudeJobDuration.startTimer();
    const result = await runClaude(meeting_id);
    endTimer();
    const errorId = crypto.randomUUID();
    if (result.ok) {
      claudeJobs.labels("success").inc();
      await release(meeting_id, "success", { drive_url: result.data.drive_url, github_issue_url: result.data.github_issue_url });
    } else {
      claudeJobs.labels("failed").inc();
      await release(meeting_id, "failed", { error: result.error });
      log.error({ errorId, meeting_id, error: result.error }, "webhook job failed");
      captureException(new Error(`claude job failed: ${result.error}`), { meeting_id, errorId, source: "webhook" });
    }
    const message = result.ok
      ? formatResult(result.data)
      : `自動生成失敗 (会議: \`${meeting_id}\`, error_id: ${errorId})`;
    await postToSlack(process.env.SLACK_NOTIFY_CHANNEL, message);
  });
});

// ────────────────────────────────────────
// Health checks
// ────────────────────────────────────────
app.get("/healthz", (_req, res) => res.json({ ok: true })); // liveness

// Prometheus メトリクス。METRICS_BEARER_TOKEN が設定されていれば Bearer 必須
app.get("/metrics", async (req, res) => {
  const required = process.env.METRICS_BEARER_TOKEN;
  if (required) {
    const got = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!safeTimingEqual(got, required)) return res.status(401).end();
  }
  try {
    res.set("Content-Type", metricsRegistry.contentType);
    res.end(await metricsRegistry.metrics());
  } catch (e) {
    log.error({ err: e.message }, "metrics export failed");
    res.status(500).end();
  }
});

app.get("/readyz", async (_req, res) => {
  try {
    await Promise.all([pool.query("SELECT 1"), statusPool.query("SELECT 1")]);
    res.json({ ok: true, queue: { size: queue.size, pending: queue.pending } });
  } catch (e) {
    log.warn({ err: e.message }, "readyz failed");
    res.status(503).json({ ok: false }); // 詳細を外部に出さない
  }
});

// ────────────────────────────────────────
// Graceful shutdown
// ────────────────────────────────────────
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal, queueSize: queue.size, pending: queue.pending }, "shutting down");
  // Cloud Run の preStop/grace は最大 10 分まで設定可。8 分上限で drain。
  const drainTimeout = new Promise(resolve => setTimeout(resolve, 8 * 60 * 1000));
  await Promise.race([queue.onIdle(), drainTimeout]);
  await Promise.allSettled([pool?.end(), statusPool?.end()]);
  process.exit(0);
}

// Sentry Express error handler (全ルート登録後に1回だけ呼ぶ)
// init() の中で呼ぶことで、import 時には未定義ルートを誤捕捉しない
function attachSentryErrorHandler() {
  if (!process.env.SENTRY_DSN || IS_TEST) return;
  try {
    if (typeof Sentry.setupExpressErrorHandler === "function") {
      Sentry.setupExpressErrorHandler(app);
    }
  } catch (e) {
    log.warn({ err: e?.message }, "sentry express error handler attach failed");
  }
}

// ────────────────────────────────────────
// 起動シーケンス (テスト時は init() を呼ばない)
// ────────────────────────────────────────
export async function init({ skipDb = false } = {}) {
  if (!skipDb) {
    if (!pool) createPools();
    await assertReadOnly();
    await ensureStatusSchema();
  }
  attachSentryErrorHandler();
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  const port = Number(process.env.PORT || 3000);
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      log.info({ port }, "listening");
      resolve(server);
    });
  });
}

// 直接起動された場合のみ init を実行（明示 START_SERVER=1 でも可）
function isDirectlyExecuted() {
  if (process.env.START_SERVER === "1") return true;
  if (!process.argv[1]) return false;
  try {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
  } catch { return false; }
}
if (!IS_TEST && isDirectlyExecuted()) {
  await init();
}
