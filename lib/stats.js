/**
 * Pure Helfer für das Dashboard – ohne DOM, damit testbar.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function sinceFor(range, now = new Date()) {
  if (range === "24h") return new Date(now.getTime() - 24 * HOUR_MS);
  if (range === "7d") return new Date(now.getTime() - 7 * DAY_MS);
  return null;
}

export function filterEvents(
  events,
  { source = "all", status = "all", repo = "all", query = "", since = null } = {}
) {
  const needle = String(query ?? "").trim().toLowerCase();
  return events.filter((event) => {
    if (source !== "all" && event.source !== source) return false;
    if (status !== "all" && event.status !== status) return false;
    if (repo !== "all" && event.repo !== repo) return false;
    if (since && new Date(event.occurred_at) < since) return false;
    if (needle) {
      const haystack = [event.title, event.repo, event.type, event.source]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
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

function dayKey(date) {
  const d = new Date(date);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

function hourKey(date) {
  const d = new Date(date);
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}`;
}

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}

function dayNumber(date) {
  const d = new Date(date);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

function ddmm(date) {
  return new Date(date).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
}

function longDate(date) {
  return new Date(date).toLocaleDateString("de-DE", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function groupByDay(events, days = 7, now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);

  const buckets = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(end, -i);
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

/* ------------------------------------------------------------------ */
/* Kategorien, Aktivitäts-Chart und Breakdown                          */
/* ------------------------------------------------------------------ */

export const CATEGORIES = [
  { id: "commits", label: "Commits" },
  { id: "prs", label: "Pull Requests" },
  { id: "issues", label: "Issues" },
  { id: "ci", label: "CI & Deploys" },
  { id: "other", label: "Sonstiges" },
];

export function categoryFor(type) {
  switch (type) {
    case "commit":
      return "commits";
    case "pr":
      return "prs";
    case "task":
      return "issues";
    case "test":
    case "deploy":
      return "ci";
    default:
      return "other";
  }
}

function emptySegments() {
  return { commits: 0, prs: 0, issues: 0, ci: 0, other: 0 };
}

function addToBucket(bucket, event) {
  bucket.total += 1;
  if (event.status === "ok") bucket.ok += 1;
  if (event.status === "failed") bucket.failed += 1;
  bucket.segments[categoryFor(event.type)] += 1;
}

function makeBucket(key, label, fullLabel, startMs, endMs) {
  return {
    key,
    label,
    fullLabel,
    total: 0,
    ok: 0,
    failed: 0,
    segments: emptySegments(),
    startMs,
    endMs,
  };
}

/**
 * Range-abhängige Aktivitätsreihe:
 *   24h  → 24 Stundenbuckets
 *   7d   → 7 Tagesbuckets
 *   all  → Tagesbuckets (≤ 35 Tage), sonst Wochenbuckets
 */
export function activitySeries(events, range = "7d", now = new Date()) {
  if (range === "24h") {
    const endHour = new Date(now);
    endHour.setMinutes(0, 0, 0);
    const buckets = [];
    const index = new Map();
    for (let i = 23; i >= 0; i -= 1) {
      const date = new Date(endHour.getTime());
      date.setHours(date.getHours() - i);
      const next = new Date(date.getTime());
      next.setHours(next.getHours() + 1);
      const hour = String(date.getHours()).padStart(2, "0");
      const bucket = makeBucket(
        hourKey(date),
        hour,
        `${ddmm(date)}, ${hour}:00`,
        date.getTime(),
        next.getTime()
      );
      buckets.push(bucket);
      index.set(bucket.key, bucket);
    }
    for (const event of events) {
      const time = new Date(event.occurred_at);
      if (Number.isNaN(time.getTime())) continue;
      const bucket = index.get(hourKey(time));
      if (bucket) addToBucket(bucket, event);
    }
    return { buckets, granularity: "hour", rangeLabel: "letzte 24 Stunden" };
  }

  if (range === "7d") {
    const today = startOfDay(now);
    const buckets = [];
    const index = new Map();
    for (let i = 6; i >= 0; i -= 1) {
      const date = addDays(today, -i);
      const bucket = makeBucket(
        dayKey(date),
        date.toLocaleDateString("de-DE", { weekday: "short" }).replace(".", ""),
        longDate(date),
        date.getTime(),
        addDays(date, 1).getTime()
      );
      buckets.push(bucket);
      index.set(bucket.key, bucket);
    }
    for (const event of events) {
      const time = new Date(event.occurred_at);
      if (Number.isNaN(time.getTime())) continue;
      const bucket = index.get(dayKey(time));
      if (bucket) addToBucket(bucket, event);
    }
    return { buckets, granularity: "day", rangeLabel: "letzte 7 Tage" };
  }

  // "all"
  let earliest = null;
  let latest = null;
  for (const event of events) {
    const time = new Date(event.occurred_at).getTime();
    if (Number.isNaN(time)) continue;
    if (earliest === null || time < earliest) earliest = time;
    if (latest === null || time > latest) latest = time;
  }
  if (earliest === null) {
    return { buckets: [], granularity: "day", rangeLabel: "gesamter Zeitraum" };
  }

  const firstDay = startOfDay(new Date(earliest));
  const today = startOfDay(now);
  const effectiveToday = dayNumber(today) >= dayNumber(firstDay) ? today : startOfDay(new Date(firstDay));
  const lastDay = latest > effectiveToday.getTime() ? startOfDay(new Date(latest)) : effectiveToday;
  const dayCount = dayNumber(lastDay) - dayNumber(firstDay) + 1;

  if (dayCount <= 35) {
    const buckets = [];
    const index = new Map();
    for (let i = 0; i < dayCount; i += 1) {
      const date = addDays(firstDay, i);
      const bucket = makeBucket(
        dayKey(date),
        ddmm(date),
        longDate(date),
        date.getTime(),
        addDays(date, 1).getTime()
      );
      buckets.push(bucket);
      index.set(bucket.key, bucket);
    }
    for (const event of events) {
      const time = new Date(event.occurred_at);
      if (Number.isNaN(time.getTime())) continue;
      const bucket = index.get(dayKey(time));
      if (bucket) addToBucket(bucket, event);
    }
    return {
      buckets,
      granularity: "day",
      rangeLabel: `gesamter Zeitraum · ${dayCount} ${dayCount === 1 ? "Tag" : "Tage"}`,
    };
  }

  const weekCount = Math.ceil(dayCount / 7);
  const buckets = [];
  for (let i = 0; i < weekCount; i += 1) {
    const start = addDays(firstDay, i * 7);
    const end = addDays(start, 6);
    const endExclusive = addDays(start, 7);
    buckets.push(
      makeBucket(
        dayKey(start),
        ddmm(start),
        `${ddmm(start)} – ${ddmm(end)}`,
        start.getTime(),
        endExclusive.getTime()
      )
    );
  }
  for (const event of events) {
    const time = new Date(event.occurred_at).getTime();
    if (Number.isNaN(time)) continue;
    const bucket = buckets.find((candidate) => time >= candidate.startMs && time < candidate.endMs);
    if (bucket) addToBucket(bucket, event);
  }
  return {
    buckets,
    granularity: "week",
    rangeLabel: `gesamter Zeitraum · ${weekCount} Wochen`,
  };
}

export function breakdownByCategory(events) {
  const counts = emptySegments();
  for (const event of events) counts[categoryFor(event.type)] += 1;
  const total = events.length;
  return CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    total: counts[category.id],
    share: total === 0 ? 0 : counts[category.id] / total,
  }));
}

/* ------------------------------------------------------------------ */
/* Insights: PRs, Issues, CI, Repos                                    */
/* ------------------------------------------------------------------ */

function durationStats(values) {
  if (!values.length) return { median: null, mean: null };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  return { median, mean };
}

function parsePrEvent(event) {
  const meta = event.meta ?? {};
  let number = meta.number ?? null;
  let action = typeof meta.action === "string" ? meta.action.toLowerCase() : null;
  if (number === null || action === null) {
    const match = /PR #(\d+)\s+([a-z]+)/i.exec(event.title ?? "");
    if (match) {
      if (number === null) number = Number(match[1]);
      if (action === null) action = match[2].toLowerCase();
    }
  }
  const numeric = Number(number);
  if (number === null || !Number.isFinite(numeric) || !action) return null;
  return {
    repo: event.repo ?? "",
    number: numeric,
    action,
    merged: meta.merged === true || meta.merged === "true",
  };
}

function isMergedPr(parsed) {
  return parsed.action === "merged" || (parsed.action === "closed" && parsed.merged);
}

export function prInsights(events) {
  const map = new Map();
  for (const event of events) {
    if (event.type !== "pr") continue;
    const parsed = parsePrEvent(event);
    if (!parsed) continue;
    const time = new Date(event.occurred_at).getTime();
    if (Number.isNaN(time)) continue;
    const key = `${parsed.repo}#${parsed.number}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { openedMs: null, mergedMs: null, closedMs: null };
      map.set(key, entry);
    }
    if (parsed.action === "opened" || parsed.action === "reopened") {
      if (entry.openedMs === null || time < entry.openedMs) entry.openedMs = time;
    }
    if (parsed.action === "closed") {
      if (entry.closedMs === null || time < entry.closedMs) entry.closedMs = time;
    }
    if (isMergedPr(parsed)) {
      if (entry.mergedMs === null || time < entry.mergedMs) entry.mergedMs = time;
    }
  }

  let opened = 0;
  let merged = 0;
  let open = 0;
  let resolved = 0;
  const durations = [];
  for (const entry of map.values()) {
    if (entry.openedMs !== null) opened += 1;
    if (entry.mergedMs !== null) merged += 1;
    if (entry.openedMs !== null && entry.mergedMs === null && entry.closedMs === null) open += 1;
    if (entry.openedMs !== null && entry.mergedMs !== null) {
      resolved += 1;
      if (entry.mergedMs >= entry.openedMs) durations.push(entry.mergedMs - entry.openedMs);
    }
  }
  const stats = durationStats(durations);
  return {
    opened,
    merged,
    open,
    resolved,
    mergeRate: opened === 0 ? null : Math.round((resolved / opened) * 100),
    medianMergeMs: stats.median,
    avgMergeMs: stats.mean,
    pairs: durations.length,
  };
}

export function issueInsights(events) {
  const map = new Map();
  for (const event of events) {
    if (event.type !== "task") continue;
    const meta = event.meta ?? {};
    let number = meta.number ?? null;
    let action = typeof meta.action === "string" ? meta.action.toLowerCase() : null;
    if (number === null || action === null) {
      const match = /Issue #(\d+)\s+([a-z]+)/i.exec(event.title ?? "");
      if (match) {
        if (number === null) number = Number(match[1]);
        if (action === null) action = match[2].toLowerCase();
      }
    }
    const numeric = Number(number);
    if (number === null || !Number.isFinite(numeric) || !action) continue;
    const time = new Date(event.occurred_at).getTime();
    if (Number.isNaN(time)) continue;
    const key = `${event.repo ?? ""}#${numeric}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { openedMs: null, closedMs: null };
      map.set(key, entry);
    }
    if (action === "opened" || action === "reopened") {
      if (entry.openedMs === null || time < entry.openedMs) entry.openedMs = time;
    }
    if (action === "closed") {
      if (entry.closedMs === null || time < entry.closedMs) entry.closedMs = time;
    }
  }

  let opened = 0;
  let closed = 0;
  let open = 0;
  let resolved = 0;
  for (const entry of map.values()) {
    if (entry.openedMs !== null) opened += 1;
    if (entry.closedMs !== null) closed += 1;
    if (entry.openedMs !== null && entry.closedMs === null) open += 1;
    if (entry.openedMs !== null && entry.closedMs !== null && entry.closedMs >= entry.openedMs) {
      resolved += 1;
    }
  }
  return {
    opened,
    closed,
    open,
    resolved,
    closeRate: opened === 0 ? null : Math.round((resolved / opened) * 100),
  };
}

export function ciInsights(events) {
  const runs = events.filter((event) => event.type === "test" || event.type === "deploy");
  let ok = 0;
  let failed = 0;
  let deployRuns = 0;
  let deployFailed = 0;
  const durations = [];

  for (const run of runs) {
    if (run.status === "ok") ok += 1;
    if (run.status === "failed") failed += 1;
    if (run.type === "deploy") {
      deployRuns += 1;
      if (run.status === "failed") deployFailed += 1;
    }
    const value = Number(run.duration_ms);
    if (
      run.duration_ms !== null &&
      run.duration_ms !== undefined &&
      Number.isFinite(value) &&
      value >= 0
    ) {
      durations.push(value);
    }
  }

  const judged = ok + failed;
  const stats = durationStats(durations);
  return {
    runs: runs.length,
    ok,
    failed,
    successRate: judged === 0 ? null : Math.round((ok / judged) * 100),
    medianDurationMs: stats.median,
    deployRuns,
    deployFailed,
  };
}

export function repoInsights(events) {
  const map = new Map();
  let totalWithRepo = 0;

  for (const event of events) {
    if (!event.repo) continue;
    totalWithRepo += 1;
    let entry = map.get(event.repo);
    if (!entry) {
      entry = {
        repo: event.repo,
        total: 0,
        ok: 0,
        failed: 0,
        commits: 0,
        ci: 0,
        mergedPrs: new Set(),
        lastActivityAt: null,
      };
      map.set(event.repo, entry);
    }
    entry.total += 1;
    if (event.status === "ok") entry.ok += 1;
    if (event.status === "failed") entry.failed += 1;
    if (event.type === "commit") entry.commits += 1;
    if (event.type === "test" || event.type === "deploy") entry.ci += 1;
    if (event.type === "pr") {
      const parsed = parsePrEvent(event);
      if (parsed && isMergedPr(parsed)) entry.mergedPrs.add(parsed.number);
    }
    const time = new Date(event.occurred_at).getTime();
    if (
      !Number.isNaN(time) &&
      (entry.lastActivityAt === null || time > new Date(entry.lastActivityAt).getTime())
    ) {
      entry.lastActivityAt = event.occurred_at;
    }
  }

  return [...map.values()]
    .map((entry) => ({
      repo: entry.repo,
      total: entry.total,
      share: totalWithRepo === 0 ? 0 : entry.total / totalWithRepo,
      ok: entry.ok,
      failed: entry.failed,
      commits: entry.commits,
      prsMerged: entry.mergedPrs.size,
      ci: entry.ci,
      lastActivityAt: entry.lastActivityAt,
    }))
    .sort((a, b) => b.total - a.total || a.repo.localeCompare(b.repo));
}

/**
 * Sortiert Events neueste zuerst und gruppiert sie nach lokalem Kalendertag.
 */
export function groupEventsByDay(events, now = new Date()) {
  const sorted = events
    .map((event) => ({ event, time: new Date(event.occurred_at).getTime() }))
    .sort((a, b) => {
      const aInvalid = Number.isNaN(a.time);
      const bInvalid = Number.isNaN(b.time);
      if (aInvalid && bInvalid) return 0;
      if (aInvalid) return 1;
      if (bInvalid) return -1;
      return b.time - a.time;
    });

  const today = startOfDay(now);
  const todayKey = dayKey(today);
  const yesterdayKey = dayKey(addDays(today, -1));
  const groups = [];
  const index = new Map();

  for (const { event, time } of sorted) {
    const date = Number.isNaN(time) ? null : new Date(time);
    const key = date ? dayKey(date) : "unknown";
    let group = index.get(key);
    if (!group) {
      let label = "Unbekanntes Datum";
      if (date) {
        const dateLabel = date.toLocaleDateString("de-DE", {
          day: "2-digit",
          month: "2-digit",
          ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
        });
        if (key === todayKey) label = `Heute · ${dateLabel}`;
        else if (key === yesterdayKey) label = `Gestern · ${dateLabel}`;
        else label = `${date.toLocaleDateString("de-DE", { weekday: "short" })} · ${dateLabel}`;
      }
      group = { key, label, events: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.events.push(event);
  }

  return groups;
}

/* ------------------------------------------------------------------ */
/* Formatierung                                                        */
/* ------------------------------------------------------------------ */

export function formatDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return "";
  const value = Number(ms);
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.round((value % 60_000) / 1000);
  if (minutes < 60) return `${minutes} min ${seconds} s`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });

export function relativeTime(iso, now = new Date()) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.round((then - now.getTime()) / 1000);
  // Uhrzeit-Drift: Events, die minimal in der Zukunft liegen, als "gerade eben" zeigen.
  if (diff > 45) return "gerade eben";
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
