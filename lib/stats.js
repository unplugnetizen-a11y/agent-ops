/**
 * Pure Helfer für das Dashboard – ohne DOM, damit testbar.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function rangeBounds(range, now = new Date()) {
  if (range === "24h") {
    const since = new Date(now.getTime() - 24 * HOUR_MS);
    return {
      since,
      until: null,
      previous: { since: new Date(now.getTime() - 48 * HOUR_MS), until: since },
    };
  }
  if (range === "7d") {
    const since = new Date(now.getTime() - 7 * DAY_MS);
    return {
      since,
      until: null,
      previous: { since: new Date(now.getTime() - 14 * DAY_MS), until: since },
    };
  }
  return { since: null, until: null, previous: null };
}

export function sinceFor(range, now = new Date()) {
  return rangeBounds(range, now).since;
}

export const KINDS = [
  { id: "all", label: "Alle" },
  { id: "prs", label: "PRs" },
  { id: "merges", label: "Merges" },
  { id: "commits", label: "Commits" },
  { id: "issues", label: "Issues" },
  { id: "ci", label: "CI & Deploys" },
];

export function matchesKind(event, kind = "all") {
  if (!kind || kind === "all") return true;
  switch (kind) {
    case "prs":
      return event.type === "pr";
    case "merges": {
      if (event.type !== "pr") return false;
      const parsed = parsePrEvent(event);
      return Boolean(parsed && isMergedPr(parsed));
    }
    case "commits":
      return event.type === "commit";
    case "issues":
      return event.type === "task";
    case "ci":
      return event.type === "test" || event.type === "deploy";
    default:
      return true;
  }
}

export function kindCounts(events) {
  const counts = { all: events.length };
  for (const kind of KINDS) {
    if (kind.id === "all") continue;
    counts[kind.id] = events.filter((event) => matchesKind(event, kind.id)).length;
  }
  return counts;
}

export function percentDelta(current, previous) {
  if (
    current === null ||
    current === undefined ||
    previous === null ||
    previous === undefined ||
    previous === 0
  ) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 100);
}

export function filterEvents(
  events,
  {
    source = "all",
    status = "all",
    repo = "all",
    kind = "all",
    query = "",
    since = null,
    until = null,
  } = {}
) {
  const needle = String(query ?? "").trim().toLowerCase();
  return events.filter((event) => {
    if (source !== "all" && event.source !== source) return false;
    if (status !== "all" && event.status !== status) return false;
    if (repo !== "all" && event.repo !== repo) return false;
    if (!matchesKind(event, kind)) return false;
    const time = new Date(event.occurred_at);
    if (since && time < since) return false;
    if (until && time >= until) return false;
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

export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const HEAT_SLOT_STARTS = [0, 3, 6, 9, 12, 15, 18, 21];

/**
 * Aktivität nach Wochentag (Mo–So) × 3-Stunden-Slot (0–3, 3–6, … 21–24) in lokaler Zeit.
 */
export function activityHeatmap(events) {
  const counts = WEEKDAYS.map(() => Array(HEAT_SLOT_STARTS.length).fill(0));
  let total = 0;
  for (const event of events) {
    const date = new Date(event.occurred_at);
    if (Number.isNaN(date.getTime())) continue;
    const row = (date.getDay() + 6) % 7;
    const col = Math.floor(date.getHours() / 3);
    counts[row][col] += 1;
    total += 1;
  }

  let max = 0;
  let peak = null;
  const rows = WEEKDAYS.map((label, weekday) => ({
    weekday,
    label,
    cells: counts[weekday].map((count, slot) => {
      const slotStart = slot * 3;
      const slotEnd = slotStart + 3;
      if (count > max) max = count;
      if (count > 0 && (!peak || count > peak.count)) {
        peak = {
          weekday,
          slot,
          slotStart,
          slotEnd,
          count,
          label: `${label}, ${slotStart}–${slotEnd} Uhr`,
        };
      }
      return { count, slotStart, slotEnd, label: `${slotStart}–${slotEnd}` };
    }),
  }));

  return {
    rows,
    max,
    total,
    peak,
    activeWeekdays: rows.filter((row) => row.cells.some((cell) => cell.count > 0)).length,
    slotLabels: HEAT_SLOT_STARTS,
  };
}

/* ------------------------------------------------------------------ */
/* Insights: PRs, Issues, CI, Repos                                    */
/* ------------------------------------------------------------------ */

function durationStats(values) {
  if (!values.length) return { median: null, mean: null, p90: null, min: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const p90Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1);
  return { median, mean, p90: sorted[p90Index], min: sorted[0], max: sorted[sorted.length - 1] };
}

function inWindow(ms, sinceMs, untilMs) {
  return (sinceMs === null || ms >= sinceMs) && (untilMs === null || ms < untilMs);
}

function windowMs({ since = null, until = null } = {}) {
  const sinceMs = since ? new Date(since).getTime() : null;
  const untilMs = until ? new Date(until).getTime() : null;
  return {
    sinceMs: sinceMs !== null && Number.isFinite(sinceMs) ? sinceMs : null,
    untilMs: untilMs !== null && Number.isFinite(untilMs) ? untilMs : null,
  };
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

function cleanPrTitle(rawTitle, number) {
  return String(rawTitle ?? "")
    .replace(new RegExp(`^PR #${number}\\s+[a-z]+:?\\s*`, "i"), "")
    .trim();
}

/**
 * PR-Fluss im Zeitfenster. Events dürfen die gesamte Historie enthalten,
 * damit Merge-Dauern auch für PRs berechnet werden, die vor dem Fenster geöffnet wurden.
 */
export function prInsights(events, { since = null, until = null } = {}) {
  const { sinceMs, untilMs } = windowMs({ since, until });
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
    const openedIn = entry.openedMs !== null && inWindow(entry.openedMs, sinceMs, untilMs);
    const mergedIn = entry.mergedMs !== null && inWindow(entry.mergedMs, sinceMs, untilMs);
    if (openedIn) {
      opened += 1;
      if (entry.mergedMs !== null) resolved += 1;
      else if (entry.closedMs === null) open += 1;
    }
    if (mergedIn) {
      merged += 1;
      if (entry.openedMs !== null && entry.mergedMs >= entry.openedMs) {
        durations.push(entry.mergedMs - entry.openedMs);
      }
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
    p90MergeMs: stats.p90,
    fastestMergeMs: stats.min,
    slowestMergeMs: stats.max,
    pairs: durations.length,
  };
}

/**
 * Liste der PRs, die im Zeitfenster gemergt wurden (neueste zuerst),
 * inklusive sauberem Titel, URL und Dauer ab Öffnen.
 */
export function mergedPullRequests(events, { since = null, until = null } = {}) {
  const { sinceMs, untilMs } = windowMs({ since, until });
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
      entry = {
        repo: parsed.repo,
        number: parsed.number,
        openedMs: null,
        mergedMs: null,
        title: "",
        url: null,
      };
      map.set(key, entry);
    }
    const cleaned = cleanPrTitle(event.title, parsed.number);
    const url = event.url ?? (parsed.repo ? `https://github.com/${parsed.repo}/pull/${parsed.number}` : null);
    if (parsed.action === "opened" || parsed.action === "reopened") {
      if (entry.openedMs === null || time < entry.openedMs) entry.openedMs = time;
      if (cleaned && !entry.title) entry.title = cleaned;
      if (url && !entry.url) entry.url = url;
    }
    if (isMergedPr(parsed)) {
      if (entry.mergedMs === null || time < entry.mergedMs) entry.mergedMs = time;
      if (cleaned) entry.title = cleaned;
      if (url) entry.url = url;
    }
  }

  return [...map.values()]
    .filter((entry) => entry.mergedMs !== null && inWindow(entry.mergedMs, sinceMs, untilMs))
    .sort((a, b) => b.mergedMs - a.mergedMs)
    .map((entry) => ({
      repo: entry.repo,
      number: entry.number,
      title: entry.title || `PR #${entry.number}`,
      url: entry.url,
      openedAt: entry.openedMs === null ? null : new Date(entry.openedMs).toISOString(),
      mergedAt: new Date(entry.mergedMs).toISOString(),
      durationMs:
        entry.openedMs !== null && entry.mergedMs >= entry.openedMs
          ? entry.mergedMs - entry.openedMs
          : null,
    }));
}

export function issueInsights(events, { since = null, until = null } = {}) {
  const { sinceMs, untilMs } = windowMs({ since, until });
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
    const openedIn = entry.openedMs !== null && inWindow(entry.openedMs, sinceMs, untilMs);
    const closedIn = entry.closedMs !== null && inWindow(entry.closedMs, sinceMs, untilMs);
    if (openedIn) {
      opened += 1;
      if (entry.closedMs !== null && entry.closedMs >= entry.openedMs) resolved += 1;
      else if (entry.closedMs === null) open += 1;
    }
    if (closedIn) closed += 1;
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

function workflowName(event) {
  const match = /^(.*?)\s+#\d+:/.exec(event.title ?? "");
  if (match && match[1].trim()) return match[1].trim();
  const title = String(event.title ?? "").trim();
  return title || "Workflow";
}

/**
 * CI-/Deploy-Läufe nach Workflow gruppiert (z. B. "CI", "Ingest GitHub", "Deploy").
 */
export function ciWorkflows(events) {
  const map = new Map();
  for (const event of events) {
    if (event.type !== "test" && event.type !== "deploy") continue;
    const name = workflowName(event);
    let entry = map.get(name);
    if (!entry) {
      entry = { name, runs: 0, ok: 0, failed: 0, durations: [], lastRunAt: null };
      map.set(name, entry);
    }
    entry.runs += 1;
    if (event.status === "ok") entry.ok += 1;
    if (event.status === "failed") entry.failed += 1;
    const value = Number(event.duration_ms);
    if (
      event.duration_ms !== null &&
      event.duration_ms !== undefined &&
      Number.isFinite(value) &&
      value >= 0
    ) {
      entry.durations.push(value);
    }
    const time = new Date(event.occurred_at).getTime();
    if (
      !Number.isNaN(time) &&
      (entry.lastRunAt === null || time > new Date(entry.lastRunAt).getTime())
    ) {
      entry.lastRunAt = event.occurred_at;
    }
  }

  return [...map.values()]
    .map((entry) => {
      const judged = entry.ok + entry.failed;
      const stats = durationStats(entry.durations);
      return {
        name: entry.name,
        runs: entry.runs,
        ok: entry.ok,
        failed: entry.failed,
        successRate: judged === 0 ? null : Math.round((entry.ok / judged) * 100),
        medianDurationMs: stats.median,
        lastRunAt: entry.lastRunAt,
      };
    })
    .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name));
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
  if (value < 60_000) return `${(value / 1000).toFixed(1).replace(".", ",")} s`;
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
