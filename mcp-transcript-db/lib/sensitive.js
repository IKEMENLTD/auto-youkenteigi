// 機微情報の検出・マスキング ロジック
// テストから直接 import できるよう、副作用なしの純粋関数のみ

// Luhn チェック (クレカ判定の確度を上げる)
export function isLuhnValid(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum > 0 && sum % 10 === 0;
}

// クレカ BIN プレフィックス (主要ブランド)
// Visa(4), MC(51-55, 2221-2720), Amex(34/37), JCB(35), Discover(6011/65/644-649), Diners(300-305/36/38)
export const CARD_BIN_RE =
  /^(?:4|5[1-5]|2(?:2[2-9]\d|2[3-9]\d{2}|[3-6]\d{3}|7[01]\d{2}|720\d)|3[47]|35|6011|65|64[4-9]|30[0-5]|3[68])/;

// 機微情報マスキング (Unicode メール / ハイフン無し電話 / Luhn+BIN 検証クレカ対応)
export function maskSensitive(text) {
  if (!text) return text;
  return text
    .replace(/[\p{L}\p{N}._%+\-]+@[\p{L}\p{N}.\-]+\.[\p{L}]{2,}/gu, "[redacted-email]")
    .replace(/(?<!\d)(?:090|080|070|050)\d{8}(?!\d)/g, "[redacted-phone]")
    .replace(/(?<!\d)(?:\+?81[-\s]?|0)\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4}(?!\d)/g, "[redacted-phone]")
    .replace(/(?<!\d)(?:\d[ \-.]?){13,19}(?!\d)/g, (m) => {
      const digits = m.replace(/[^0-9]/g, "");
      if (digits.length >= 13 && digits.length <= 19 && isLuhnValid(digits) && CARD_BIN_RE.test(digits)) {
        return "[redacted-card]";
      }
      return m;
    });
}

// マイナンバー / Luhn+BIN 通るクレカ → 即停止
// 単独 12 桁数字 (タイムスタンプ・型番・ID 等) は誤検出回避のため fatal にしない。
// 4-4-4 区切り表記、または近接ラベル ("マイナンバー" / "個人番号" / "個番") + 12 桁 のみ fatal とする
export function detectFatalSensitive(text) {
  if (!text) return null;
  if (/(?<!\d)\d{4}[-\s]\d{4}[-\s]\d{4}(?!\d)/.test(text)) return "my_number_detected";
  if (/(?:マイナンバー|個人番号|個番)[^0-9]{0,8}(?<!\d)\d{12}(?!\d)/.test(text)) return "my_number_detected";
  const cardMatches = text.match(/(?<!\d)(?:\d[ \-.]?){13,19}(?!\d)/g) || [];
  for (const m of cardMatches) {
    const d = m.replace(/[^0-9]/g, "");
    if (d.length >= 13 && d.length <= 19 && isLuhnValid(d) && CARD_BIN_RE.test(d)) {
      return "credit_card_detected";
    }
  }
  return null;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function isValidUuid(s) { return typeof s === "string" && UUID_RE.test(s); }
