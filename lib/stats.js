/**
 * Pure Helfer für das Dashboard – ohne DOM, damit testbar.
 */

export function sinceFor(range, now = new Date()) {
  if (range === "24h") return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (range === "7d") return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  return null;
}

export function filterEvents(events, { source = "all", status = "all", since = null } = {}) {
  return events.filter((event) => {
    if (source !== "all" && event.source !== source) return false;
    if (status !== "all" && event.status !== status) return false;
    if (since && new Date(event.occurred_at) < since) return false;
    return true;
  });
}

export function summarize(events) {
  const counts = { total: events.length, ok: 0, failed: 0, running: 0, info: 0 };
  const repos = new Set();
  let lastEvent = null;

  for (const event of events) {
    if (event.status in counts) counts[event.status] += 1;
    if (event.repo) repos.add(event.repo);
    if (!lastEvent || new Date(event.occurred_at) > new Date(lastEvent.occurred_at)) lastEvent = event;
  }

  const judged = counts.ok + counts.failed;
  return {
    ...counts,
    repos: repos.size,
    lastEvent,
    successRate: judged === 0 ? null : Math.round((counts.ok / judged) * 100),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(date) {
  const d = new Date(date);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function groupByDay(events, days = 7, now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);

  const buckets = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(end.getTime() - i * DAY_MS);
    buckets.push({
      key: dayKey(date),
      label: date.toLocaleDateString("de-DE", { weekday: "short" }),
      date,
      total: 0,
      ok: 0,
      failed: 0,
    });
  }

  const index = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const event of events) {
    const bucket = index.get(dayKey(event.occurred_at));
    if (!bucket) continue;
    bucket.total += 1;
    if (event.status === "ok") bucket.ok += 1;
    if (event.status === "failed") bucket.failed += 1;
  }

  return buckets;
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return "";
  const value = Number(ms);
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  return `${minutes} min ${seconds} s`;
}

const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });

export function relativeTime(iso, now = new Date()) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.round((then - now.getTime()) / 1000);
  const abs = Math.abs(diff);

  if (abs < 45) return "gerade eben";
  if (abs < 90) return rtf.format(Math.trunc(diff / 60), "minute");
  if (abs < 3600) return rtf.format(Math.trunc(diff / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.trunc(diff / 3600), "hour");
  if (abs < 30 * 86_400) return rtf.format(Math.trunc(diff / 86_400), "day");
  return rtf.format(Math.trunc(diff / (30 * 86_400)), "month");
}

const TYPE_META = {
  commit: { icon: "●", label: "Commit" },
  pr: { icon: "⇄", label: "Pull Request" },
  repo: { icon: "▣", label: "Repository" },
  deploy: { icon: "▲", label: "Deployment" },
  session: { icon: "◐", label: "Session" },
  task: { icon: "✓", label: "Task" },
  test: { icon: "✓", label: "Test" },
  system: { icon: "⚙", label: "System" },
};

export function typeMeta(type) {
  return TYPE_META[type] ?? { icon: "•", label: type || "Event" };
}

export function statusLabel(status) {
  return (
    {
      ok: "OK",
      running: "läuft",
      failed: "fehlgeschlagen",
      info: "Info",
    }[status] ?? status
  );
}
