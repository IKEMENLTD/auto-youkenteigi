// server.js の純粋関数群テスト (DB を触らない)
import "../helpers/setup-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidUuid,
  isAllowedHost,
  safeTimingEqual,
  isValidGithubIssueUrl,
  isValidDriveUrl,
  isValidDriveParent,
  parseInnerResult,
  safeJsonReviver,
  formatResult,
  verifySlack,
  verifyWebhook,
} from "../../server.js";
import { slackSignature, webhookSignature } from "../helpers/sign.js";

// ──────────────────────────────────────
// 入力検証
// ──────────────────────────────────────
test("isValidUuid: 小文字 UUID 受理 / 大文字拒否", () => {
  assert.equal(isValidUuid("00000000-0000-0000-0000-000000000001"), true);
  assert.equal(isValidUuid("00000000-0000-0000-0000-00000000000A"), false);
  assert.equal(isValidUuid("not-uuid"), false);
});

test("isAllowedHost: hooks.slack.com を許可", () => {
  assert.equal(isAllowedHost("https://hooks.slack.com/abc"), true);
  assert.equal(isAllowedHost("https://attacker.example/abc"), false);
  assert.equal(isAllowedHost("not-a-url"), false);
});

test("safeTimingEqual: 長さ違いを安全に false", () => {
  assert.equal(safeTimingEqual("abc", "ab"), false);
  assert.equal(safeTimingEqual("abc", "abc"), true);
  assert.equal(safeTimingEqual(undefined, "abc"), false);
});

test("isValidGithubIssueUrl: prefix-match の罠を防ぐ", () => {
  // GITHUB_REQUIREMENTS_REPO=myorg/req
  assert.equal(isValidGithubIssueUrl("https://github.com/myorg/req/issues/123"), true);
  assert.equal(isValidGithubIssueUrl("https://github.com/myorg/req/issues/123#c1"), true);
  // 紛れ排除
  assert.equal(isValidGithubIssueUrl("https://github.com/myorg/req-evil/issues/1"), false);
  assert.equal(isValidGithubIssueUrl("https://github.com/myorg/req/pull/123"), false);
  assert.equal(isValidGithubIssueUrl("https://github.com/other/req/issues/1"), false);
  // クエリ禁止
  assert.equal(isValidGithubIssueUrl("https://github.com/myorg/req/issues/123?next=evil"), false);
  // host を装ったドメイン (※ host 完全一致なので通らない)
  assert.equal(isValidGithubIssueUrl("https://github.com.evil.com/myorg/req/issues/123"), false);
});

test("isValidDriveParent: env と完全一致のみ受理", () => {
  const env = "test-folder";  // setup-env.js が DRIVE_ARCHIVE_FOLDER_ID=test-folder を設定するが、実体は短いので別IDで検証
  // 既知の正規 ID 相当
  assert.equal(isValidDriveParent("1A2B3CdefGHIjklMNOpqrSTUvwxYZ", "1A2B3CdefGHIjklMNOpqrSTUvwxYZ"), true);
  // 不一致
  assert.equal(isValidDriveParent("attacker_folder_id_xxxxxxxx", "1A2B3CdefGHIjklMNOpqrSTUvwxYZ"), false);
  // 形式違反 (短い)
  assert.equal(isValidDriveParent("short", "short"), false);
  // 形式違反 (記号)
  assert.equal(isValidDriveParent("../../etc/passwd_ABCDEFGHIJKL", "../../etc/passwd_ABCDEFGHIJKL"), false);
  assert.equal(isValidDriveParent(undefined, "x"), false);
});

test("isAllowedHost: hostname 比較 (port は無視)", () => {
  // hooks.slack.com:443 でも通る
  assert.equal(isAllowedHost("https://hooks.slack.com:443/x"), true);
  assert.equal(isAllowedHost("https://attacker.example:443/x"), false);
});

test("isValidDriveUrl: host 完全一致 (sub-host hijack を弾く)", () => {
  assert.equal(isValidDriveUrl("https://docs.google.com/document/d/abc"), true);
  assert.equal(isValidDriveUrl("https://drive.google.com/file/d/xyz"), true);
  // sub-host hijack (旧正規表現で通っていた)
  assert.equal(isValidDriveUrl("https://docs.google.com.evil.com/document/d/abc"), false);
  assert.equal(isValidDriveUrl("https://drive.google.com.evil.com/file/d/xyz"), false);
  // http
  assert.equal(isValidDriveUrl("http://docs.google.com/document/d/abc"), false);
  // 別 host
  assert.equal(isValidDriveUrl("https://evil.com/?docs.google.com"), false);
  assert.equal(isValidDriveUrl("not a url"), false);
  assert.equal(isValidDriveUrl(undefined), false);
});

// ──────────────────────────────────────
// JSON parse / 汚染防止
// ──────────────────────────────────────
test("safeJsonReviver: __proto__/constructor/prototype を除去", () => {
  const malicious = '{"a":1,"__proto__":{"polluted":true},"constructor":{},"prototype":{}}';
  const obj = JSON.parse(malicious, safeJsonReviver);
  assert.equal(obj.a, 1);
  assert.equal({}.polluted, undefined); // 汚染されていない
});

test("parseInnerResult: <result> タグ抽出", () => {
  const wrapped = `説明文\n<result>\n{"status":"success","meeting_id":"x"}\n</result>\nおまけ`;
  assert.deepEqual(parseInnerResult(wrapped), { status: "success", meeting_id: "x" });
});

test("parseInnerResult: ```json フェンス除去", () => {
  const fenced = "```json\n{\"a\":1}\n```";
  assert.deepEqual(parseInnerResult(fenced), { a: 1 });
});

test("parseInnerResult: object 直渡しでも __proto__ を除去", () => {
  const inObj = JSON.parse('{"a":1,"__proto__":{"x":1}}');
  const out = parseInnerResult(inObj);
  assert.equal(out.a, 1);
  assert.equal(out.x, undefined);
});

test("parseInnerResult: 完全に壊れた入力で null", () => {
  assert.equal(parseInnerResult("not json at all"), null);
  assert.equal(parseInnerResult(""), null);
  assert.equal(parseInnerResult(null), null);
});

test("parseInnerResult: 末尾 {} 抽出 fallback", () => {
  const noisy = "前置き something {\"a\":1} 後置き";
  assert.deepEqual(parseInnerResult(noisy), { a: 1 });
});

// ──────────────────────────────────────
// formatResult
// ──────────────────────────────────────
test("formatResult: created/updated を action から切り分け", () => {
  const data = {
    status: "success",
    action: "updated",
    meeting_id: "00000000-0000-0000-0000-000000000001",
    drive_url: "https://docs.google.com/document/d/abc",
    github_issue_url: "https://github.com/myorg/req/issues/12",
    summary: { functional_requirements: 5, non_functional_requirements: 2, open_questions: 1 },
  };
  const out = formatResult(data);
  assert.match(out, /更新/);
  assert.match(out, /Drive: https:\/\/docs\.google\.com/);
  assert.match(out, /GitHub: https:\/\/github\.com\/myorg\/req\/issues\/12/);
});

test("formatResult: 不正な GitHub URL は (失敗) 表示", () => {
  const data = {
    status: "success",
    action: "created",
    meeting_id: "00000000-0000-0000-0000-000000000001",
    drive_url: "https://docs.google.com/abc",
    github_issue_url: "https://github.com/myorg/req-evil/issues/1",
  };
  const out = formatResult(data);
  assert.match(out, /GitHub: \(失敗\)/);
});

// ──────────────────────────────────────
// 署名検証 (verifySlack / verifyWebhook)
// ──────────────────────────────────────
function makeReq({ headers, body }) {
  return {
    headers,
    rawBody: Buffer.from(body),
  };
}

test("verifySlack: 正規署名を受理", () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "token=xxx&text=00000000-0000-0000-0000-000000000001";
  const sig = slackSignature(body, ts);
  assert.equal(verifySlack(makeReq({
    headers: { "x-slack-request-timestamp": ts, "x-slack-signature": sig },
    body,
  })), true);
});

test("verifySlack: NaN タイムスタンプ攻撃を弾く", () => {
  const body = "x=1";
  assert.equal(verifySlack(makeReq({
    headers: { "x-slack-request-timestamp": "not-a-number", "x-slack-signature": "v0=deadbeef" },
    body,
  })), false);
});

test("verifySlack: 6 分前は古すぎて拒否", () => {
  const ts = String(Math.floor(Date.now() / 1000) - 6 * 60);
  const body = "x=1";
  const sig = slackSignature(body, ts);
  assert.equal(verifySlack(makeReq({
    headers: { "x-slack-request-timestamp": ts, "x-slack-signature": sig },
    body,
  })), false);
});

test("verifySlack: 同じ署名の再送 (リプレイ) を 2 回目で拒否", () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = "replay=test";
  const sig = slackSignature(body, ts);
  const req = makeReq({
    headers: { "x-slack-request-timestamp": ts, "x-slack-signature": sig },
    body,
  });
  assert.equal(verifySlack(req), true);
  assert.equal(verifySlack(req), false); // 2回目: nonce hit
});

test("verifyWebhook: 正規署名を受理", () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = '{"meeting_id":"x"}';
  const sig = webhookSignature(body, ts);
  assert.equal(verifyWebhook(makeReq({
    headers: { "x-timestamp": ts, "x-signature": sig },
    body,
  })), true);
});

test("verifyWebhook: X-Timestamp 欠落で拒否 (リプレイ防御)", () => {
  const body = '{"meeting_id":"x"}';
  const sig = webhookSignature(body, "1719820800");
  assert.equal(verifyWebhook(makeReq({
    headers: { "x-signature": sig }, // x-timestamp なし
    body,
  })), false);
});

test("verifyWebhook: 署名改ざんで拒否", () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = '{"meeting_id":"x"}';
  assert.equal(verifyWebhook(makeReq({
    headers: { "x-timestamp": ts, "x-signature": "deadbeef" },
    body,
  })), false);
});
