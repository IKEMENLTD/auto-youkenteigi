#!/usr/bin/env node
// e2e シミュレーションランナー
//
// 実 server.js を test モードで起動し、
//   - pool / statusPool を fake-pg に差し替え
//   - runClaude を擬似実装に差し替え (Drive/GitHub MCP 不要)
//   - 9 シナリオを順次実行 (Slack 不正/正常/リプレイ、Webhook 正常/リプレイ、shutdown drain 等)
//
// 実行: npm run simulate
// 終了コード: 0=全PASS / 1=失敗あり
//
// 「シミュレーションファースト」フィードバック準拠 ─ 完成宣言前にこれを通す

import "../test/helpers/setup-env.js";
import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { slackSignature, webhookSignature } from "../test/helpers/sign.js";
import { makeFakePool } from "../test/helpers/fake-pg.js";
import {
  app, setPoolsForTest, setRunClaudeForTest,
  setShuttingDownForTest, resetStateForTest,
} from "../server.js";

// ───── 出力色付け ─────
const c = {
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red:   (s) => `\x1b[31m${s}\x1b[0m`,
  cyan:  (s) => `\x1b[36m${s}\x1b[0m`,
  gray:  (s) => `\x1b[90m${s}\x1b[0m`,
  bold:  (s) => `\x1b[1m${s}\x1b[0m`,
};

// ───── fake claude (mode: success / fail / partial / slow) ─────
let claudeCalls = [];
let claudeMode = "success"; // ワンショットで切替
let claudeDelayMs = 100;
async function fakeClaude(meetingId) {
  claudeCalls.push(meetingId);
  await sleep(claudeDelayMs);
  const mode = claudeMode;
  claudeMode = "success"; // ワンショット消費

  if (mode === "fail") {
    return { ok: false, error: "schema_invalid" };
  }
  if (mode === "slow") {
    // タイムアウトシナリオ用: TIMEOUT_MS 超えるよう外側で env 上書きする想定
    await sleep(claudeDelayMs * 10);
    return { ok: false, error: "exit_-1" }; // 実本番では tree-kill 経由でこれ相当が返る
  }

  const base = {
    status: "success",
    action: "created",
    meeting_id: meetingId,
    drive_url: `https://docs.google.com/document/d/sim-${meetingId.slice(0, 8)}`,
    drive_parent_folder_id: process.env.DRIVE_ARCHIVE_FOLDER_ID,  // 監査: 正規 folder id を返す
    github_issue_url: `https://github.com/${process.env.GITHUB_REQUIREMENTS_REPO}/issues/42`,
    summary: { functional_requirements: 8, non_functional_requirements: 3, open_questions: 2, child_issues_created: 2 },
  };

  if (mode === "partial") {
    return {
      ok: true,
      data: { ...base, status: "partial", github_issue_url: undefined, errors: ["github_create_failed"] },
    };
  }
  return { ok: true, data: base };
}


// ───── fake DB ─────
const fakePool = makeFakePool({
  readonly: true,
  meetings: new Map([
    ["00000000-0000-0000-0000-000000000001", {
      visibility: "internal",
      participants: [{ name: "田中", slack_user_id: "U001ABC" }],
    }],
    ["00000000-0000-0000-0000-000000000002", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000003", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000005", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000006", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000007", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000008", {
      visibility: "internal",
      participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
    }],
    ["00000000-0000-0000-0000-000000000099", {
      visibility: "confidential",
      participants: [],
    }],
  ]),
});

setPoolsForTest({ pool: fakePool, statusPool: fakePool });
setRunClaudeForTest(fakeClaude);

// ───── シナリオ実行ヘルパ ─────
let passed = 0, failed = 0;
const failures = [];

async function scenario(name, fn) {
  process.stdout.write(`  ${c.gray("•")} ${name} ... `);
  try {
    await fn();
    console.log(c.green("PASS"));
    passed++;
  } catch (e) {
    console.log(c.red("FAIL"));
    console.log(c.red(`    └─ ${e.message}`));
    failed++;
    failures.push({ name, error: e.message });
  }
}

function assertEq(actual, expected, label = "") {
  if (actual !== expected) {
    throw new Error(`${label} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}
function assertMatch(text, re, label = "") {
  if (!re.test(text)) throw new Error(`${label} ${text} does not match ${re}`);
}
function assertNotMatch(text, re, label = "") {
  if (re.test(text)) throw new Error(`${label} ${text} unexpectedly matches ${re}`);
}

const slackBody = ({ text, user_id = "U001ABC", response_url = "https://hooks.slack.com/x" }) =>
  `text=${encodeURIComponent(text)}&user_id=${user_id}&response_url=${encodeURIComponent(response_url)}`;

const slackHeaders = (body, ts = String(Math.floor(Date.now() / 1000))) => ({
  "x-slack-request-timestamp": ts,
  "x-slack-signature": slackSignature(body, ts),
  "content-type": "application/x-www-form-urlencoded",
});

const webhookHeaders = (body, ts = String(Math.floor(Date.now() / 1000))) => ({
  "x-timestamp": ts,
  "x-signature": webhookSignature(body, ts),
  "content-type": "application/json",
});

// ───── メイン ─────
console.log(c.bold(c.cyan("\n  e2e シミュレーション (claude/MCP は fake)\n")));

console.log(c.bold("Phase 1: ヘルスチェック系"));
await scenario("/healthz: 200 ok", async () => {
  const r = await request(app).get("/healthz");
  assertEq(r.status, 200);
  assertEq(r.body.ok, true);
});
await scenario("/readyz: DB両系統 ok", async () => {
  const r = await request(app).get("/readyz");
  assertEq(r.status, 200);
  assertEq(r.body.ok, true);
});
await scenario("/metrics: Prometheus 形式", async () => {
  const r = await request(app).get("/metrics");
  assertEq(r.status, 200);
  assertMatch(r.text, /claude_queue_size/);
  assertMatch(r.text, /authz_rejects_total/);
});

console.log(c.bold("\nPhase 2: Slack /slack/commands ガードレール"));
await scenario("Slack 署名なし → 401", async () => {
  const r = await request(app).post("/slack/commands").send("text=foo");
  assertEq(r.status, 401);
});
await scenario("Slack 不正UUID → 使い方を返す", async () => {
  const body = slackBody({ text: "not-a-uuid" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  assertMatch(r.body.text, /使い方/);
});
await scenario("Slack 機密会議 → 権限エラー (reason 漏洩なし)", async () => {
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000099" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  assertMatch(r.body.text, /権限がありません/);
  assertNotMatch(res(r), /confidential|not_a_participant|meeting_not_found/);
});
await scenario("Slack response_url 改ざん → 400", async () => {
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000001", response_url: "https://attacker.example/x" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 400);
});
await scenario("Slack 非参加者 → 権限エラー", async () => {
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000001", user_id: "U999XYZ" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  assertMatch(r.body.text, /権限がありません/);
});

console.log(c.bold("\nPhase 3: Slack 正規呼び出し → claude 起動 → 結果"));
await scenario("Slack 参加者 → 即ack + claude 非同期起動", async () => {
  claudeCalls = [];
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000001" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  assertMatch(r.body.text, /生成中/);
  await sleep(200);
  assertEq(claudeCalls[0], "00000000-0000-0000-0000-000000000001");
});

console.log(c.bold("\nPhase 4: Webhook"));

await scenario("Webhook requester_slack_user_id 欠落 → 400 (新規必須化)", async () => {
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000099", title: "no requester" });
  const r = await request(app).post("/webhook/transcript-ready").set(webhookHeaders(body)).send(body);
  assertEq(r.status, 400);
  assertEq(r.body.error, "requester_required");
});
await scenario("Webhook X-Timestamp 欠落 → 401", async () => {
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000002", title: "t", requester_slack_user_id: "U002DEF" });
  const r = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-signature", "deadbeef")
    .set("content-type", "application/json")
    .send(body);
  assertEq(r.status, 401);
});
await scenario("Webhook 機密会議 → 403 forbidden (詳細なし)", async () => {
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000099", title: "secret", requester_slack_user_id: "U001ABC" });
  const r = await request(app).post("/webhook/transcript-ready").set(webhookHeaders(body)).send(body);
  assertEq(r.status, 403);
  assertEq(r.body.error, "forbidden");
  assertNotMatch(JSON.stringify(r.body), /confidential|not_a_participant/);
});
await scenario("Webhook 正常 → 202 accepted", async () => {
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000002", title: "ok", requester_slack_user_id: "U002DEF" });
  const r = await request(app).post("/webhook/transcript-ready").set(webhookHeaders(body)).send(body);
  assertEq(r.status, 202);
  assertEq(r.body.accepted, true);
});

console.log(c.bold("\nPhase 5: リプレイ防御"));
await resetStateForTest({ keepMetrics: true });
await scenario("Slack 同一署名2回目 → 401 (nonce hit)", async () => {
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000001" });
  const headers = slackHeaders(body);
  const r1 = await request(app).post("/slack/commands").set(headers).send(body);
  assertEq(r1.status, 200);
  const r2 = await request(app).post("/slack/commands").set(headers).send(body);
  assertEq(r2.status, 401);
});
await scenario("Webhook 同一署名2回目 → 401 (nonce hit)", async () => {
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000003", title: "replay", requester_slack_user_id: "U002DEF" });
  const headers = webhookHeaders(body);
  const r1 = await request(app).post("/webhook/transcript-ready").set(headers).send(body);
  if (r1.status !== 202) throw new Error(`r1.status=${r1.status} unexpected`);
  const r2 = await request(app).post("/webhook/transcript-ready").set(headers).send(body);
  assertEq(r2.status, 401);
});

console.log(c.bold("\nPhase 6: 失敗時の挙動 (エラーIDのみ Slack に出す)"));
await scenario("Slack 経路で claude が失敗 → error_id のみ返す", async () => {
  claudeMode = "fail";
  const body = slackBody({
    text: "00000000-0000-0000-0000-000000000005",
    user_id: "U002DEF",
    response_url: "https://hooks.slack.com/fail",
  });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200); // 即 ack
  await sleep(300);
  const m = await request(app).get("/metrics");
  assertMatch(m.text, /claude_jobs_total\{status="failed"\}\s+[1-9]/);
});

console.log(c.bold("\nPhase 7: メトリクス積算確認"));
await scenario("メトリクスに replay_rejects と authz_rejects が積算されている", async () => {
  const r = await request(app).get("/metrics");
  assertMatch(r.text, /replay_rejects_total\{path="\/slack\/commands"\}\s+[1-9]/);
  assertMatch(r.text, /authz_rejects_total\{reason="(confidential|not_a_participant)"/);
});

console.log(c.bold("\nPhase 8: 失敗時 fail-closed 系 (DB エラー / 不存在 / Bearer 認証)"));
// 前 Phase の async ジョブを drain してから次 Phase に入る (claudeCalls 漏れ防止)
await resetStateForTest({ keepMetrics: true });

await scenario("Slack: 存在しない会議UUID → 権限エラー (meeting_not_found 漏洩なし)", async () => {
  const body = slackBody({
    text: "00000000-0000-0000-0000-000000000abc",
    user_id: "U001ABC",
    response_url: "https://hooks.slack.com/notfound",
  });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  assertMatch(r.body.text, /権限がありません/);
  assertNotMatch(JSON.stringify(r.body), /meeting_not_found/);
  // metrics 確認: authz_rejects_total{reason="meeting_not_found"} が積算
  const m = await request(app).get("/metrics");
  assertMatch(m.text, /authz_rejects_total\{reason="meeting_not_found"/);
});

await scenario("DB SELECT エラー時 → tryClaim fail-closed (claude 起動せず)", async () => {
  await resetStateForTest({ keepMetrics: true });
  const callsBefore = claudeCalls.length;
  fakePool.setThrow({ sql: /SELECT status, drive_url, github_issue_url, started_at/, error: "pg-down-test" });
  try {
    const body = slackBody({
      text: "00000000-0000-0000-0000-000000000003",
      user_id: "U002DEF",
      response_url: "https://hooks.slack.com/dbfail",
    });
    const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
    assertEq(r.status, 200);
    await resetStateForTest({ keepMetrics: true });
    assertEq(claudeCalls.length, callsBefore, "claude must not be called when DB SELECT fails");
  } finally {
    fakePool.setThrow(null); // assertion 失敗時も必ず解除 (Phase 11/12 への波及防止)
  }
});

console.log(c.bold("\nPhase 9: shutdown drain 中の挙動"));

await scenario("drain 中: /healthz は 200 維持", async () => {
  setShuttingDownForTest(true);
  const r = await request(app).get("/healthz");
  assertEq(r.status, 200);
  setShuttingDownForTest(false);
});

await scenario("drain 中: /metrics も 200 維持 (Cloud Run scrape 継続)", async () => {
  setShuttingDownForTest(true);
  const r = await request(app).get("/metrics");
  assertEq(r.status, 200);
  setShuttingDownForTest(false);
});

await scenario("drain 中: Slack /slack/commands → 503 shutting_down", async () => {
  setShuttingDownForTest(true);
  const body = slackBody({ text: "00000000-0000-0000-0000-000000000001" });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 503);
  assertEq(r.body.reason, "shutting_down");
  setShuttingDownForTest(false);
});

await scenario("drain 中: Webhook → 503 shutting_down", async () => {
  setShuttingDownForTest(true);
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000003", title: "drain", requester_slack_user_id: "U002DEF" });
  const r = await request(app).post("/webhook/transcript-ready").set(webhookHeaders(body)).send(body);
  assertEq(r.status, 503);
  setShuttingDownForTest(false);
});

console.log(c.bold("\nPhase 10: /metrics Bearer 認証"));

await scenario("METRICS_BEARER_TOKEN セット → 不正 Bearer は 401", async () => {
  const original = process.env.METRICS_BEARER_TOKEN;
  process.env.METRICS_BEARER_TOKEN = "x".repeat(40);
  try {
    const r1 = await request(app).get("/metrics"); // Authorization なし
    assertEq(r1.status, 401);
    const r2 = await request(app).get("/metrics").set("Authorization", "Bearer wrong");
    assertEq(r2.status, 401);
    const r3 = await request(app).get("/metrics").set("Authorization", `Bearer ${"x".repeat(40)}`);
    assertEq(r3.status, 200);
  } finally {
    if (original) process.env.METRICS_BEARER_TOKEN = original;
    else delete process.env.METRICS_BEARER_TOKEN;
  }
});

console.log(c.bold("\nPhase 11: partial 失敗経路 (Drive 成功 / GitHub 失敗)"));

await scenario("Slack: claude が partial を返す → 'partial' 表示", async () => {
  // metrics をリセットして partial 集計をクリア
  await resetStateForTest();
  claudeMode = "partial";
  const body = slackBody({
    text: "00000000-0000-0000-0000-000000000006",
    user_id: "U002DEF",
    response_url: "https://hooks.slack.com/partial",
  });
  const callsBefore = claudeCalls.length;
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  await sleep(250);
  if (claudeCalls.length === callsBefore) throw new Error(`claude not called. body=${JSON.stringify(r.body)}`);
  // partial は status="partial" だが result.ok は true → success カウンタへ
  // (現実装の挙動を assert)
  const m = await request(app).get("/metrics");
  assertMatch(m.text, /claude_jobs_total\{status="success"\}\s+[1-9]/);
});

console.log(c.bold("\nPhase 12a: Drive parent folder ID 偽装攻撃"));

await scenario("攻撃: drive_parent_untrusted を返した状態を模擬 → failed metric", async () => {
  // スタブが runClaude 全体を差し替えるため、サーバー側の isValidDriveParent 検証は通らない。
  // 代わりに「server が検証で reject した結果」を模擬する形でスタブが {ok:false} を返す。
  // 実際の drive_parent 検証ロジックは server-pure.test.mjs の isValidDriveParent ユニットテストで担保。
  await resetStateForTest();
  setRunClaudeForTest(async () => ({ ok: false, error: "drive_parent_untrusted" }));
  const body = slackBody({
    text: "00000000-0000-0000-0000-000000000008",
    user_id: "U002DEF",
    response_url: "https://hooks.slack.com/parent-attack",
  });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  await resetStateForTest({ keepMetrics: true });
  const m = await request(app).get("/metrics");
  assertMatch(m.text, /claude_jobs_total\{status="failed"\}\s+[1-9]/);
  setRunClaudeForTest(fakeClaude);
});

console.log(c.bold("\nPhase 12: Claude タイムアウト経路 (短縮シミュレート)"));

await scenario("Slack: claude が遅延 → タイムアウト相当の失敗で集計", async () => {
  await resetStateForTest();
  // slow モード: 1.1秒スリープ後に exit_-1 相当を返す (実本番の tree-kill 経路を模擬)
  claudeMode = "slow";
  claudeDelayMs = 100; // 内部でさらに 10倍 => 1秒
  const body = slackBody({
    text: "00000000-0000-0000-0000-000000000007",
    user_id: "U002DEF",
    response_url: "https://hooks.slack.com/timeout",
  });
  const r = await request(app).post("/slack/commands").set(slackHeaders(body)).send(body);
  assertEq(r.status, 200);
  await sleep(1500);
  const m = await request(app).get("/metrics");
  assertMatch(m.text, /claude_jobs_total\{status="failed"\}\s+[1-9]/);
  claudeDelayMs = 100;
});

// ───── サマリ ─────
console.log("\n" + c.bold("─".repeat(60)));
const total = passed + failed;
if (failed === 0) {
  console.log(c.green(c.bold(`✓ 全 ${total} シナリオ PASS`)));
  process.exit(0);
} else {
  console.log(c.red(c.bold(`✗ ${failed}/${total} FAIL`)));
  for (const f of failures) console.log(c.red(`  - ${f.name}: ${f.error}`));
  process.exit(1);
}

// helper
function res(r) { return r.body?.text || JSON.stringify(r.body); }
