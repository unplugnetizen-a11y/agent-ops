#!/usr/bin/env node
/**
 * Holt den aktuellen Session-Stats-Snapshot aus dem lokalen OpenCode-Server
 * und schreibt ihn nach Supabase (usage_snapshots).
 *
 * Env:
 *   OPENCODE_URL        z. B. http://127.0.0.1:50173
 *   OPENCODE_PASSWORD   Server-Passwort (Basic-Auth, User "opencode")
 *   SUPABASE_URL, SUPABASE_SERVICE_KEY
 */

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const OPENCODE_URL = (process.env.OPENCODE_URL || "").replace(/\/$/, "");
const PASSWORD = process.env.OPENCODE_PASSWORD;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("SUPABASE_URL und SUPABASE_SERVICE_KEY müssen gesetzt sein.");
  process.exit(1);
}
if (!OPENCODE_URL || !PASSWORD) {
  console.error("OPENCODE_URL und OPENCODE_PASSWORD müssen gesetzt sein.");
  process.exit(1);
}

const auth = "Basic " + Buffer.from(`opencode:${PASSWORD}`).toString("base64");
const response = await fetch(`${OPENCODE_URL}/api/experimental/session/stats`, {
  headers: { Authorization: auth, Accept: "application/json" },
});

if (!response.ok) {
  console.error(`OpenCode stats: HTTP ${response.status} ${await response.text()}`);
  process.exit(1);
}

const { data } = await response.json();
const tokens = data.tokens ?? {};
const cache = tokens.cache ?? {};
const tools = data.tools ?? {};
const totals = tools.totals ?? {};

const row = {
  captured_at: new Date().toISOString(),
  range_from: data.range?.from ? new Date(data.range.from).toISOString() : null,
  range_to: data.range?.to ? new Date(data.range.to).toISOString() : null,
  sessions: data.sessions ?? 0,
  subagents: data.subagents ?? 0,
  prompts: data.prompts ?? 0,
  steps: data.steps ?? 0,
  input_tokens: tokens.input ?? 0,
  output_tokens: tokens.output ?? 0,
  reasoning_tokens: tokens.reasoning ?? 0,
  cache_read_tokens: cache.read ?? 0,
  cost_usd: Number(data.cost ?? 0),
  tool_calls: totals.calls ?? 0,
  tool_failed: totals.failed ?? 0,
  models: data.models ?? [],
};

const insert = await fetch(`${SUPABASE_URL}/rest/v1/usage_snapshots`, {
  method: "POST",
  headers: {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  },
  body: JSON.stringify([row]),
});

if (!insert.ok) {
  console.error(`Supabase insert: HTTP ${insert.status} ${await insert.text()}`);
  process.exit(1);
}

console.log(
  `usage snapshot: ${row.sessions} sessions, ${row.steps} steps, ` +
    `${row.input_tokens} in / ${row.output_tokens} out tokens, ${row.tool_calls} tool calls`
);
