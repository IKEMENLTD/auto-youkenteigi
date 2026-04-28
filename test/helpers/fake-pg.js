// テスト用 in-memory PG プール (本物の pg は使わない)
// server.js が叩くクエリだけ最低限ハンドリング
export function makeFakePool({ readonly = false, meetings = new Map(), status = new Map() } = {}) {
  let throwOn = null; // { sql: regexp, error: 'string' } で query を失敗させる
  const pool = {
    _state: { meetings, status, readonly },
    setThrow(spec) { throwOn = spec; },
    async query(sql, params = []) {
      if (throwOn && throwOn.sql.test(sql)) throw new Error(throwOn.error);

      if (/^SHOW transaction_read_only/i.test(sql)) {
        return { rows: [{ transaction_read_only: readonly ? "on" : "off" }] };
      }
      if (/^SELECT 1/i.test(sql)) return { rows: [{ "?column?": 1 }] };
      if (/^CREATE TABLE/i.test(sql)) return { rows: [] };
      if (/^ALTER TABLE/i.test(sql)) return { rows: [] };
      if (/^UPDATE req_processing_status SET status='failed', error='stuck_at_startup'/i.test(sql)) {
        // sweep: own instance only — テストでは no-op
        return { rowCount: 0 };
      }
      if (/^SELECT visibility, participants FROM meetings/i.test(sql)) {
        const m = meetings.get(params[0]);
        return { rows: m ? [m] : [] };
      }
      if (/^SELECT status, drive_url, github_issue_url, started_at,\s+\(started_at < now/i.test(sql)) {
        const r = status.get(params[0]);
        if (!r) return { rows: [] };
        return { rows: [{ ...r, is_stale: false }] };
      }
      if (/^INSERT INTO req_processing_status/i.test(sql)) {
        const [meeting_id, , instance_id] = params;
        status.set(meeting_id, { meeting_id, status: "processing", instance_id, started_at: new Date(), drive_url: null, github_issue_url: null });
        return { rowCount: 1 };
      }
      if (/^UPDATE req_processing_status\s+SET status=/i.test(sql)) {
        const [meeting_id, statusVal, drive_url, github_issue_url, error] = params;
        const cur = status.get(meeting_id) || { meeting_id };
        status.set(meeting_id, { ...cur, status: statusVal, drive_url, github_issue_url, error, finished_at: new Date() });
        return { rowCount: 1 };
      }
      throw new Error(`fake-pg: unhandled query: ${sql.slice(0, 80)}`);
    },
    async end() { /* no-op */ },
  };
  return pool;
}
