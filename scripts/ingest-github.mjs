#!/usr/bin/env node
/**
 * Holt öffentliche GitHub-Events und schreibt sie als Agent-Ops-Events in Supabase.
 *
 * Env:
 *   SUPABASE_URL, SUPABASE_SERVICE_KEY   (Pflicht)
 *   GH_LOGIN                              (Default: unplugnetizen-a11y)
 *   GH_TOKEN                              (optional, erhöht Rate-Limit)
 *   GH_REPOS                              (optional, kommagetrennte owner/repo-Liste)
 */

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const LOGIN = process.env.GH_LOGIN || "unplugnetizen-a11y";
const GH_TOKEN = process.env.GH_TOKEN || "";
const REPOS = (process.env.GH_REPOS || "")
  .split(",")
  .map((repo) => repo.trim())
  .filter(Boolean);

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("SUPABASE_URL und SUPABASE_SERVICE_KEY müssen gesetzt sein.");
  process.exit(1);
}

async function github(path) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "agent-ops-ingest",
      ...(GH_TOKEN ? { Authorization: `Bearer ${GH_TOKEN}` } : {}),
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub ${path}: HTTP ${response.status} ${await response.text()}`);
  }
  return response.json();
}

function mapEvent(event) {
  const repo = event.repo?.name ?? null;
  const repoUrl = repo ? `https://github.com/${repo}` : null;
  const base = {
    external_id: `gh:${event.id}`,
    occurred_at: event.created_at,
    source: "github",
    repo,
    url: repoUrl,
    meta: { github_type: event.type },
  };

  switch (event.type) {
    case "PushEvent": {
      const commits = event.payload?.commits ?? [];
      const count = commits.length || 1;
      return {
        ...base,
        type: "commit",
        title: `${count} Commit${count === 1 ? "" : "s"} → ${repo}`,
        status: "ok",
        meta: { ...base.meta, head: event.payload?.head ?? null, ref: event.payload?.ref ?? null },
      };
    }
    case "PullRequestEvent": {
      const pull = event.payload?.pull_request;
      const action = event.payload?.action ?? "updated";
      const merged = Boolean(pull?.merged);
      return {
        ...base,
        type: "pr",
        title: `PR #${pull?.number ?? "?"} ${action}: ${pull?.title ?? ""}`.trim(),
        status: merged ? "ok" : action === "closed" ? "info" : "ok",
        url: pull?.html_url ?? repoUrl,
      };
    }
    case "CreateEvent": {
      const kind = event.payload?.ref_type ?? "ref";
      const ref = event.payload?.ref ? ` ${event.payload.ref}` : "";
      return { ...base, type: "repo", title: `${kind}${ref} erstellt`, status: "info" };
    }
    case "ReleaseEvent": {
      const release = event.payload?.release;
      return {
        ...base,
        type: "deploy",
        title: `Release ${release?.tag_name ?? ""} veröffentlicht`.trim(),
        status: "ok",
        url: release?.html_url ?? repoUrl,
      };
    }
    case "IssuesEvent": {
      const issue = event.payload?.issue;
      const action = event.payload?.action ?? "updated";
      return {
        ...base,
        type: "task",
        title: `Issue #${issue?.number ?? "?"} ${action}: ${issue?.title ?? ""}`.trim(),
        status: action === "closed" ? "ok" : "info",
        url: issue?.html_url ?? repoUrl,
      };
    }
    default:
      return { ...base, type: "system", title: event.type, status: "info" };
  }
}

async function collect() {
  const events = [];
  const userEvents = await github(`/users/${encodeURIComponent(LOGIN)}/events?per_page=100`);
  events.push(...userEvents);

  for (const repo of REPOS) {
    try {
      const repoEvents = await github(`/repos/${repo}/events?per_page=50`);
      events.push(...repoEvents);
    } catch (error) {
      console.warn(String(error));
    }
  }

  const seen = new Set();
  return events
    .filter((event) => {
      if (!event?.id || seen.has(event.id)) return false;
      seen.add(event.id);
      return true;
    })
    .map(mapEvent);
}

async function insert(events) {
  if (events.length === 0) return 0;

  const response = await fetch(`${SUPABASE_URL}/rest/v1/events?on_conflict=external_id`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify(events),
  });

  if (!response.ok) {
    throw new Error(`Supabase insert: HTTP ${response.status} ${await response.text()}`);
  }
  return events.length;
}

try {
  const events = await collect();
  const count = await insert(events);
  console.log(`ingested ${count} events for ${LOGIN}`);
} catch (error) {
  console.error(error);
  process.exit(1);
}
