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

function repoUrlFor(repo) {
  return repo ? `https://github.com/${repo}` : null;
}

function prUrl(repo, number) {
  return repo && number ? `https://github.com/${repo}/pull/${number}` : repoUrlFor(repo);
}

function mapEvent(event) {
  const repo = event.repo?.name ?? null;
  const repoUrl = repoUrlFor(repo);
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
      const number = pull?.number ?? event.payload?.number ?? null;
      const merged = Boolean(pull?.merged) || action === "merged";
      return {
        ...base,
        type: "pr",
        title: `PR #${number ?? "?"} ${action}${pull?.title ? `: ${pull.title}` : ""}`,
        status: merged ? "ok" : action === "closed" ? "info" : "ok",
        url: pull?.html_url ?? prUrl(repo, number),
        meta: { ...base.meta, action, number, merged },
      };
    }
    case "PullRequestReviewEvent": {
      const pull = event.payload?.pull_request;
      const number = pull?.number ?? event.payload?.number ?? null;
      const state = event.payload?.review?.state ?? event.payload?.action ?? "reviewed";
      return {
        ...base,
        type: "pr",
        title: `Review auf PR #${number ?? "?"}: ${state}`,
        status: "info",
        url: prUrl(repo, number),
        meta: { ...base.meta, action: "reviewed", number, state },
      };
    }
    case "CreateEvent": {
      const kind = event.payload?.ref_type ?? "ref";
      const ref = event.payload?.ref ? ` ${event.payload.ref}` : "";
      return { ...base, type: "repo", title: `${kind}${ref} erstellt`, status: "info" };
    }
    case "DeleteEvent": {
      const kind = event.payload?.ref_type ?? "ref";
      const ref = event.payload?.ref ? ` ${event.payload.ref}` : "";
      return { ...base, type: "repo", title: `${kind}${ref} gelöscht`, status: "info" };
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
      const number = issue?.number ?? null;
      return {
        ...base,
        type: "task",
        title: `Issue #${number ?? "?"} ${action}${issue?.title ? `: ${issue.title}` : ""}`,
        status: action === "closed" ? "ok" : "info",
        url: issue?.html_url ?? repoUrl,
        meta: { ...base.meta, action, number },
      };
    }
    case "IssueCommentEvent": {
      const issue = event.payload?.issue;
      const number = issue?.number ?? null;
      return {
        ...base,
        type: "system",
        title: `Kommentar zu #${number ?? "?"}${issue?.title ? `: ${issue.title}` : ""}`,
        status: "info",
        url: issue?.html_url ?? repoUrl,
        meta: { ...base.meta, action: "commented", number },
      };
    }
    case "PublicEvent": {
      return { ...base, type: "system", title: `${repo} öffentlich gemacht`, status: "info" };
    }
    default:
      return { ...base, type: "system", title: event.type, status: "info" };
  }
}

/**
 * Die öffentliche Events-API liefert bei PullRequestEvents nur Nummer + Action,
 * aber keinen Titel und keine HTML-URL. Details pro PR (einmal pro Lauf) nachladen.
 */
async function enrichPullRequests(rawEvents) {
  const cache = new Map();
  for (const event of rawEvents) {
    if (event.type !== "PullRequestEvent") continue;
    const repo = event.repo?.name;
    const number = event.payload?.number ?? event.payload?.pull_request?.number;
    if (!repo || !number) continue;
    const key = `${repo}#${number}`;
    if (!cache.has(key)) {
      try {
        const detail = await github(`/repos/${repo}/pulls/${number}`);
        cache.set(key, {
          title: detail.title ?? null,
          html_url: detail.html_url ?? null,
          merged: Boolean(detail.merged),
        });
      } catch (error) {
        console.warn(`PR ${key}: ${error}`);
        cache.set(key, null);
      }
    }
    const detail = cache.get(key);
    if (detail) {
      event.payload = event.payload ?? {};
      event.payload.pull_request = { ...(event.payload.pull_request ?? {}), ...detail };
    }
  }
  return rawEvents;
}

function mapCommit(commit, repo) {
  const sha = commit.sha ?? "";
  const message = (commit.commit?.message ?? "").split("\n")[0].slice(0, 140);
  return {
    external_id: `gh-commit:${sha}`,
    occurred_at: commit.commit?.author?.date ?? commit.commit?.committer?.date ?? new Date().toISOString(),
    source: "github",
    type: "commit",
    repo,
    title: `${sha.slice(0, 7)} ${message}`.trim(),
    status: "ok",
    url: commit.html_url ?? `https://github.com/${repo}/commit/${sha}`,
    meta: { sha, author: commit.commit?.author?.name ?? null },
  };
}

function mapRun(run, repo) {
  const conclusion = run.conclusion;
  const status =
    conclusion === "success"
      ? "ok"
      : conclusion === "failure" || conclusion === "timed_out"
        ? "failed"
        : run.status === "in_progress"
          ? "running"
          : "info";
  const started = run.run_started_at ? new Date(run.run_started_at) : null;
  const updated = run.updated_at ? new Date(run.updated_at) : null;
  const duration = started && updated && run.status === "completed" ? updated - started : null;
  const isDeploy = /deploy/i.test(run.name ?? "");

  return {
    external_id: `gh-run:${run.id}`,
    occurred_at: run.run_started_at ?? run.created_at,
    source: "github",
    type: isDeploy ? "deploy" : "test",
    repo,
    title: `${run.name ?? "Workflow"} #${run.run_number ?? "?"}: ${conclusion ?? run.status}`,
    status,
    duration_ms: duration,
    url: run.html_url ?? null,
    meta: { event: run.event, branch: run.head_branch, sha: run.head_sha },
  };
}

async function collect() {
  const events = [];
  const userEvents = await enrichPullRequests(
    await github(`/users/${encodeURIComponent(LOGIN)}/events?per_page=100`)
  );
  events.push(...userEvents.map(mapEvent));

  for (const repo of REPOS) {
    try {
      const repoEvents = await enrichPullRequests(
        await github(`/repos/${repo}/events?per_page=50`)
      );
      events.push(...repoEvents.map(mapEvent));
    } catch (error) {
      console.warn(String(error));
    }

    try {
      const commits = await github(`/repos/${repo}/commits?per_page=30`);
      events.push(...commits.map((commit) => mapCommit(commit, repo)));
    } catch (error) {
      console.warn(String(error));
    }

    try {
      const runs = await github(`/repos/${repo}/actions/runs?per_page=20`);
      events.push(...(runs.workflow_runs ?? []).map((run) => mapRun(run, repo)));
    } catch (error) {
      console.warn(String(error));
    }
  }

  const seen = new Set();
  return events.filter((event) => {
    if (!event?.external_id || seen.has(event.external_id)) return false;
    seen.add(event.external_id);
    return true;
  });
}

async function insert(events) {
  if (events.length === 0) return 0;

  const rows = events.map((event) => ({
    external_id: event.external_id,
    occurred_at: event.occurred_at,
    source: event.source,
    type: event.type,
    repo: event.repo ?? null,
    title: event.title,
    status: event.status,
    duration_ms: event.duration_ms ?? null,
    url: event.url ?? null,
    meta: event.meta ?? {},
  }));

  const response = await fetch(`${SUPABASE_URL}/rest/v1/events?on_conflict=external_id`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });

  if (!response.ok) {
    throw new Error(`Supabase insert: HTTP ${response.status} ${await response.text()}`);
  }
  return rows.length;
}

try {
  const events = await collect();
  const count = await insert(events);
  console.log(`ingested ${count} events for ${LOGIN}`);
} catch (error) {
  console.error(error);
  process.exit(1);
}
