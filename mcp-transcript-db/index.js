// 自社の文字起こしDBに接続するMCPサーバー
// 使い方: プラグインから自動で起動される
// 必要env: DATABASE_URL (例: postgresql://user:pass@host/db)
//
// このサーバーが提供するツール:
//   - get_transcript: 会議IDで文字起こしを取得（伏字マスキング適用）
//   - list_recent_meetings: 最近の会議を一覧
//
// 注意:
// - スキーマに合わせて SQL を調整してください。サンプル想定:
//     meetings(id uuid, title text, started_at, ended_at, participants jsonb, visibility text)
//     transcripts(meeting_id uuid, speaker text, content text, spoken_at timestamptz)
// - DATABASE_URL は必ず読み取り専用ロールを使用してください。
//   起動時に transaction_read_only を確認し、'on' でなければ警告ログを出します。

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import pg from "pg";
import { maskSensitive, detectFatalSensitive, isValidUuid, UUID_RE } from "./lib/sensitive.js";

if (!process.env.DATABASE_URL) {
  console.error("[FATAL] DATABASE_URL is required");
  process.exit(1);
}

const IS_PRODUCTION = process.env.NODE_ENV === "production";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === "verify-full"
    ? { rejectUnauthorized: true }
    : (process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: false }),
  max: 3,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// 起動時の読み取り専用チェック: 本番では fail-closed
(async () => {
  try {
    const r = await pool.query("SHOW transaction_read_only");
    if (r.rows[0]?.transaction_read_only !== "on") {
      const msg = "DATABASE_URL is NOT a read-only role. Use a read-only role for transcript-db MCP.";
      if (IS_PRODUCTION) {
        console.error("[FATAL] " + msg);
        process.exit(1);
      } else {
        console.error("[WARN] " + msg + " (warn-only in non-production)");
      }
    }
  } catch (e) {
    console.error("[WARN] DB readonly check failed:", e.message);
    if (IS_PRODUCTION) process.exit(1);
  }
})();

// 機微情報の検出/マスキング/UUID は ./lib/sensitive.js に分離（テスト容易化）

const server = new Server(
  { name: "transcript-db", version: "0.3.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "get_transcript",
      description:
        "指定した会議IDの完全な文字起こしを取得する。発話者・発言時刻・本文を含む。要件定義の元データとして使う。出力時に個人情報（メール/電話/クレカ/ID番号）はマスキング済み。",
      inputSchema: {
        type: "object",
        properties: {
          meeting_id: { type: "string", description: "会議のUUID" },
        },
        required: ["meeting_id"],
        additionalProperties: false,
      },
    },
    {
      name: "list_recent_meetings",
      description:
        "最近終了した会議を一覧する。会議IDが分からないときに使う。",
      inputSchema: {
        type: "object",
        properties: {
          limit: { type: "number", description: "取得件数(デフォルト10、最大50)", default: 10 },
        },
        additionalProperties: false,
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;

  try {
    if (name === "get_transcript") {
      if (!UUID_RE.test(args?.meeting_id || "")) {
        return { content: [{ type: "text", text: "meeting_id は UUID 形式でなければなりません" }], isError: true };
      }
      const meeting = await pool.query(
        "SELECT id, title, started_at, ended_at, participants, visibility FROM meetings WHERE id = $1",
        [args.meeting_id]
      );
      if (meeting.rows.length === 0) {
        return { content: [{ type: "text", text: `会議 ${args.meeting_id} が見つかりません` }], isError: true };
      }
      if (meeting.rows[0].visibility === "confidential") {
        return { content: [{ type: "text", text: `会議 ${args.meeting_id} は機密扱いのため取得不可` }], isError: true };
      }
      const utterances = await pool.query(
        "SELECT speaker, content, spoken_at FROM transcripts WHERE meeting_id = $1 ORDER BY spoken_at",
        [args.meeting_id]
      );
      const m = meeting.rows[0];
      // 機微情報の事前検出: マイナンバー/クレカ → 即エラー終了
      const rawConcat = [m.title, ...utterances.rows.map(u => `${u.speaker} ${u.content}`)].join("\n");
      const fatal = detectFatalSensitive(rawConcat);
      if (fatal) {
        console.error(`[BLOCKED] ${fatal} in meeting ${args.meeting_id}`);
        return {
          content: [{ type: "text", text: `機微情報を検出したため処理を停止しました (${fatal})` }],
          isError: true,
        };
      }

      // participants は機微情報を含む可能性があるため要約形に
      const participantsBrief = Array.isArray(m.participants)
        ? m.participants.map(p => p.name || p.id || "?").join(", ")
        : "(参加者情報なし)";
      const formatted = [
        `# ${maskSensitive(m.title || "")}`,
        `日時: ${m.started_at} - ${m.ended_at}`,
        `参加者: ${maskSensitive(participantsBrief)}`,
        ``,
        ...utterances.rows.map(u => `[${u.spoken_at}] ${maskSensitive(u.speaker)}: ${maskSensitive(u.content)}`),
      ].join("\n");
      return { content: [{ type: "text", text: formatted }] };
    }

    if (name === "list_recent_meetings") {
      const limit = Math.min(Math.max(Number(args?.limit ?? 10), 1), 50);
      const r = await pool.query(
        "SELECT id, title, started_at FROM meetings WHERE COALESCE(visibility,'') <> 'confidential' ORDER BY started_at DESC LIMIT $1",
        [limit]
      );
      return {
        content: [{
          type: "text",
          text: r.rows.map(row => `${row.id}\t${row.started_at}\t${maskSensitive(row.title || "")}`).join("\n"),
        }],
      };
    }

    return { content: [{ type: "text", text: `不明なツール: ${name}` }], isError: true };
  } catch (e) {
    console.error("[ERROR]", name, e.message);
    return { content: [{ type: "text", text: `内部エラー: ${name} (詳細はサーバーログ参照)` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);

// 終了時 pool クローズ
const cleanup = async () => { try { await pool.end(); } catch {} process.exit(0); };
process.on("SIGTERM", cleanup);
process.on("SIGINT", cleanup);
