import "../helpers/setup-env.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { slackSignature, webhookSignature } from "../helpers/sign.js";
import { makeFakePool } from "../helpers/fake-pg.js";

let app;
let setPoolsForTest;
let setRunClaudeForTest;
let runClaudeStub;
let lastClaudeCall = null;
let claudeResponse = null;

before(async () => {
  const mod = await import("../../server.js");
  app = mod.app;
  setPoolsForTest = mod.setPoolsForTest;
  setRunClaudeForTest = mod.setRunClaudeForTest;

  // pool / statusPool をスタブ化
  const sharedPool = makeFakePool({
    readonly: true,
    meetings: new Map([
      ["00000000-0000-0000-0000-000000000001", {
        visibility: "internal",
        participants: [{ name: "田中", slack_user_id: "U001ABC" }],
      }],
      ["00000000-0000-0000-0000-000000000003", {
        visibility: "internal",
        participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
      }],
      ["00000000-0000-0000-0000-000000000004", {
        visibility: "internal",
        participants: [{ name: "佐藤", slack_user_id: "U002DEF" }],
      }],
      ["00000000-0000-0000-0000-000000000099", {
        visibility: "confidential",
        participants: [],
      }],
    ]),
  });
  setPoolsForTest({ pool: sharedPool, statusPool: sharedPool });

  // runClaude スタブ
  runClaudeStub = async (meetingId) => {
    lastClaudeCall = meetingId;
    return claudeResponse || {
      ok: true,
      data: {
        status: "success",
        action: "created",
        meeting_id: meetingId,
        drive_url: `https://docs.google.com/document/d/${meetingId}`,
        github_issue_url: `https://github.com/${process.env.GITHUB_REQUIREMENTS_REPO}/issues/1`,
        summary: { functional_requirements: 3, non_functional_requirements: 1, open_questions: 1 },
      },
    };
  };
  setRunClaudeForTest(runClaudeStub);
});

// ──────────────────────────────────────
// /healthz / /readyz
// ──────────────────────────────────────
test("/healthz: 200 ok", async () => {
  const res = await request(app).get("/healthz");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
});

test("/readyz: DB SELECT 1 通れば 200", async () => {
  const res = await request(app).get("/readyz");
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.ok(res.body.queue);
});

test("/metrics: Prometheus 形式を返す", async () => {
  const res = await request(app).get("/metrics");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /text\/plain/);
  // 自前メトリクスの存在確認
  assert.match(res.text, /claude_queue_size/);
  assert.match(res.text, /claude_inflight/);
  assert.match(res.text, /http_requests_total/);
});

// ──────────────────────────────────────
// Slack /slack/commands
// ──────────────────────────────────────
test("/slack/commands: 署名なしは 401", async () => {
  const res = await request(app)
    .post("/slack/commands")
    .send("text=00000000-0000-0000-0000-000000000001");
  assert.equal(res.status, 401);
});

test("/slack/commands: 不正 UUID は使い方を返す", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "text=not-a-uuid&user_id=U001ABC&response_url=https%3A%2F%2Fhooks.slack.com%2Fx";
  const sig = slackSignature(body, ts);
  const res = await request(app)
    .post("/slack/commands")
    .set("x-slack-request-timestamp", ts)
    .set("x-slack-signature", sig)
    .set("content-type", "application/x-www-form-urlencoded")
    .send(body);
  assert.equal(res.status, 200);
  assert.match(res.body.text, /使い方/);
});

test("/slack/commands: 機密会議は権限エラー (reason は外部に出さない)", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "text=00000000-0000-0000-0000-000000000099&user_id=U001ABC&response_url=https%3A%2F%2Fhooks.slack.com%2Fx";
  const sig = slackSignature(body, ts);
  const res = await request(app)
    .post("/slack/commands")
    .set("x-slack-request-timestamp", ts)
    .set("x-slack-signature", sig)
    .set("content-type", "application/x-www-form-urlencoded")
    .send(body);
  assert.equal(res.status, 200);
  assert.match(res.body.text, /権限がありません/);
  assert.doesNotMatch(res.body.text, /confidential|not_a_participant|meeting_not_found/);
});

test("/slack/commands: response_url の host が異常なら 400", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "text=00000000-0000-0000-0000-000000000001&user_id=U001ABC&response_url=https%3A%2F%2Fattacker.example%2Fx";
  const sig = slackSignature(body, ts);
  const res = await request(app)
    .post("/slack/commands")
    .set("x-slack-request-timestamp", ts)
    .set("x-slack-signature", sig)
    .set("content-type", "application/x-www-form-urlencoded")
    .send(body);
  assert.equal(res.status, 400);
});

test("/slack/commands: 参加者非該当は権限エラー", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "text=00000000-0000-0000-0000-000000000001&user_id=U999XYZ&response_url=https%3A%2F%2Fhooks.slack.com%2Fy";
  const sig = slackSignature(body, ts);
  const res = await request(app)
    .post("/slack/commands")
    .set("x-slack-request-timestamp", ts)
    .set("x-slack-signature", sig)
    .set("content-type", "application/x-www-form-urlencoded")
    .send(body);
  assert.equal(res.status, 200);
  assert.match(res.body.text, /権限がありません/);
});

test("/slack/commands: 参加者が叩くと即ack + 非同期 claude 起動", async () => {
  lastClaudeCall = null;
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "text=00000000-0000-0000-0000-000000000001&user_id=U001ABC&response_url=https%3A%2F%2Fhooks.slack.com%2Fz";
  const sig = slackSignature(body, ts);
  const res = await request(app)
    .post("/slack/commands")
    .set("x-slack-request-timestamp", ts)
    .set("x-slack-signature", sig)
    .set("content-type", "application/x-www-form-urlencoded")
    .send(body);
  assert.equal(res.status, 200);
  assert.match(res.body.text, /生成中/);
  // 非同期で runClaude が呼ばれるのを待つ
  await new Promise(r => setTimeout(r, 50));
  assert.equal(lastClaudeCall, "00000000-0000-0000-0000-000000000001");
});

// ──────────────────────────────────────
// /webhook/transcript-ready
// ──────────────────────────────────────
test("/webhook/transcript-ready: X-Timestamp 欠落で 401", async () => {
  const res = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-signature", "deadbeef")
    .set("content-type", "application/json")
    .send({ meeting_id: "00000000-0000-0000-0000-000000000002", title: "t" });
  assert.equal(res.status, 401);
});

test("/webhook/transcript-ready: requester_slack_user_id 欠落で 400", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000099", title: "no requester" });
  const sig = webhookSignature(body, ts);
  const res = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-timestamp", ts).set("x-signature", sig)
    .set("content-type", "application/json").send(body);
  assert.equal(res.status, 400);
  assert.equal(res.body.error, "requester_required");
});

test("/webhook/transcript-ready: 機密会議は 403 forbidden (詳細出さない)", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000099", title: "secret", requester_slack_user_id: "U001ABC" });
  const sig = webhookSignature(body, ts);
  const res = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-timestamp", ts)
    .set("x-signature", sig)
    .set("content-type", "application/json")
    .send(body);
  assert.equal(res.status, 403);
  assert.equal(res.body.error, "forbidden");
});

test("/webhook/transcript-ready: 正規なら 202 accepted", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000003", title: "ok", requester_slack_user_id: "U002DEF" });
  const sig = webhookSignature(body, ts);
  const res = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-timestamp", ts)
    .set("x-signature", sig)
    .set("content-type", "application/json")
    .send(body);
  assert.equal(res.status, 202);
  assert.equal(res.body.accepted, true);
});

test("/webhook/transcript-ready: 同一署名のリプレイは 401", async () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ meeting_id: "00000000-0000-0000-0000-000000000004", title: "replay", requester_slack_user_id: "U002DEF" });
  const sig = webhookSignature(body, ts);
  // 1回目
  const r1 = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-timestamp", ts).set("x-signature", sig)
    .set("content-type", "application/json").send(body);
  assert.equal(r1.status, 202);
  // 2回目: nonce hit
  const r2 = await request(app)
    .post("/webhook/transcript-ready")
    .set("x-timestamp", ts).set("x-signature", sig)
    .set("content-type", "application/json").send(body);
  assert.equal(r2.status, 401);
});
