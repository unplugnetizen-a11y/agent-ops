#!/usr/bin/env node
/**
 * Schreibt ein einzelnes Agent-Ops-Event in Supabase.
 *
 * Beispiel:
 *   node scripts/ingest-event.mjs \
 *     --source agent --type session --title "Agent Ops gebaut" \
 *     --repo agent-ops --status ok --duration 540000 \
 *     --url https://github.com/unplugnetizen-a11y/agent-ops
 */

const args = process.argv.slice(2);
const options = {};
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (!arg.startsWith("--")) continue;
  const key = arg.slice(2);
  const value = args[i + 1]?.startsWith("--") ? true : args[i + 1];
  options[key] = value;
  if (value !== true) i += 1;
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("SUPABASE_URL und SUPABASE_SERVICE_KEY müssen gesetzt sein.");
  process.exit(1);
}

const title = options.title;
if (!title) {
  console.error("--title ist erforderlich");
  process.exit(1);
}

const event = {
  external_id: options["external-id"] || `local:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
  occurred_at: new Date().toISOString(),
  source: options.source || "agent",
  type: options.type || "task",
  title,
  status: options.status || "ok",
  repo: options.repo || null,
  duration_ms: options.duration ? Number(options.duration) : null,
  url: options.url || null,
  meta: { origin: "ingest-event" },
};

const response = await fetch(`${SUPABASE_URL}/rest/v1/events?on_conflict=external_id`, {
  method: "POST",
  headers: {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "resolution=ignore-duplicates,return=minimal",
  },
  body: JSON.stringify([event]),
});

if (!response.ok) {
  console.error(`Supabase insert: HTTP ${response.status} ${await response.text()}`);
  process.exit(1);
}

console.log(`event geschrieben: ${event.source}/${event.type} – ${event.title}`);
