import crypto from "crypto";

export function slackSignature(rawBody, ts, secret = process.env.SLACK_SIGNING_SECRET) {
  const base = `v0:${ts}:${rawBody}`;
  return "v0=" + crypto.createHmac("sha256", secret).update(base).digest("hex");
}

export function webhookSignature(rawBody, ts, secret = process.env.TRANSCRIPT_WEBHOOK_SECRET) {
  const base = `${ts}.${rawBody}`;
  return crypto.createHmac("sha256", secret).update(base).digest("hex");
}
