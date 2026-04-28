import "../helpers/setup-env.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isLuhnValid,
  CARD_BIN_RE,
  maskSensitive,
  detectFatalSensitive,
  isValidUuid,
} from "../../mcp-transcript-db/lib/sensitive.js";

// Visa の有名なテストカード番号
const VISA_TEST = "4111111111111111";
const MC_TEST   = "5555555555554444";
const AMEX_TEST = "378282246310005";

test("isLuhnValid: 既知のテストカードを通す", () => {
  assert.equal(isLuhnValid(VISA_TEST), true);
  assert.equal(isLuhnValid(MC_TEST), true);
  assert.equal(isLuhnValid(AMEX_TEST), true);
});

test("isLuhnValid: ランダム数字を弾く", () => {
  assert.equal(isLuhnValid("1234567890123456"), false);
  assert.equal(isLuhnValid("0000000000000000"), false); // sum=0 で reject
});

test("CARD_BIN_RE: 主要ブランド先頭にマッチ", () => {
  assert.match(VISA_TEST, CARD_BIN_RE);
  assert.match(MC_TEST,   CARD_BIN_RE);
  assert.match(AMEX_TEST, CARD_BIN_RE);
  assert.doesNotMatch("9999999999999999", CARD_BIN_RE);
});

test("maskSensitive: メール (Unicode) をマスク", () => {
  assert.equal(maskSensitive("連絡: foo@example.com です"), "連絡: [redacted-email] です");
  assert.equal(maskSensitive("田中@example.jp"), "[redacted-email]");
});

test("maskSensitive: 携帯番号 (ハイフン無し11桁) をマスク", () => {
  assert.equal(maskSensitive("電話 09012345678"), "電話 [redacted-phone]");
});

test("maskSensitive: 国内電話 (ハイフン有り) をマスク", () => {
  assert.equal(maskSensitive("03-1234-5678 まで"), "[redacted-phone] まで");
});

test("maskSensitive: クレカ (Luhn+BIN) をマスク、それ以外は素通し", () => {
  assert.match(maskSensitive(`カード: ${VISA_TEST}`), /\[redacted-card\]/);
  // 非Luhn / 非BIN は素通し
  assert.equal(maskSensitive("バーコード 9999999999999999"), "バーコード 9999999999999999");
});

test("detectFatalSensitive: 単独12桁 (タイムスタンプ等) は誤検出しない (DoS 回避)", () => {
  assert.equal(detectFatalSensitive("注文ID 123456789012 を確認"), null);
  assert.equal(detectFatalSensitive("Unix epoch 1719820800123"), null);
});

test("detectFatalSensitive: マイナンバー 4-4-4 区切りで停止", () => {
  assert.equal(detectFatalSensitive("番号 1234-5678-9012"), "my_number_detected");
  assert.equal(detectFatalSensitive("番号 1234 5678 9012"), "my_number_detected");
});

test("detectFatalSensitive: 近接ラベル + 12桁 で停止", () => {
  assert.equal(detectFatalSensitive("マイナンバー: 123456789012"), "my_number_detected");
  assert.equal(detectFatalSensitive("個人番号は123456789012"), "my_number_detected");
});

test("detectFatalSensitive: クレカ (Luhn+BIN) で停止", () => {
  assert.equal(detectFatalSensitive(`Visa: ${VISA_TEST}`), "credit_card_detected");
  assert.equal(detectFatalSensitive(`Amex ${AMEX_TEST}`), "credit_card_detected");
});

test("detectFatalSensitive: BIN 不一致のクレカ風数字は素通し", () => {
  // Luhn 通るが BIN 不一致 → null
  // 9999... は Luhn 不可 のはずなので Luhn 通る別の数列を作る
  const fake = "9999999999999995"; // Luhn で valid だが BIN 不一致
  assert.equal(isLuhnValid(fake), true);
  assert.equal(detectFatalSensitive(`コード: ${fake}`), null);
});

test("isValidUuid: 小文字 UUID のみ受理", () => {
  assert.equal(isValidUuid("00000000-0000-0000-0000-000000000001"), true);
  assert.equal(isValidUuid("00000000-0000-0000-0000-00000000000A"), false); // 大文字 NG
  assert.equal(isValidUuid("not-a-uuid"), false);
  assert.equal(isValidUuid(undefined), false);
});
