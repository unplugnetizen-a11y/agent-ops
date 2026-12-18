import test from "node:test";
import assert from "node:assert/strict";
import {
  sinceFor,
  filterEvents,
  summarize,
  groupByDay,
  formatDuration,
  relativeTime,
  typeMeta,
  statusLabel,
  categoryFor,
  activitySeries,
  breakdownByCategory,
  prInsights,
  issueInsights,
  ciInsights,
  repoInsights,
  groupEventsByDay,
} from "../lib/stats.js";

const NOW = new Date("2026-11-27T12:00:00Z");

const events = [
  {
    id: 1,
    occurred_at: "2026-11-27T11:00:00Z",
    source: "agent",
    type: "session",
    title: "Session gestartet",
    status: "running",
    repo: "agent-ops",
    duration_ms: null,
  },
  {
    id: 2,
    occurred_at: "2026-11-27T10:00:00Z",
    source: "github",
    type: "commit",
    title: "2 Commits",
    status: "ok",
    repo: "agent-ops",
    duration_ms: 1200,
  },
  {
    id: 3,
    occurred_at: "2026-11-26T09:00:00Z",
    source: "deploy",
    type: "deploy",
    title: "Deploy fehlgeschlagen",
    status: "failed",
    repo: "nocturne",
    duration_ms: 65_000,
  },
  {
    id: 4,
    occurred_at: "2026-11-20T08:00:00Z",
    source: "github",
    type: "pr",
    title: "PR geöffnet",
    status: "ok",
    repo: "agent-ops",
    duration_ms: null,
  },
];

test("sinceFor liefert die richtigen Fenster", () => {
  assert.equal(sinceFor("all", NOW), null);
  assert.equal(sinceFor("24h", NOW).toISOString(), "2026-11-26T12:00:00.000Z");
  assert.equal(sinceFor("7d", NOW).toISOString(), "2026-11-20T12:00:00.000Z");
});

test("filterEvents filtert nach Quelle, Status und Zeit", () => {
  assert.equal(filterEvents(events, { source: "github" }).length, 2);
  assert.equal(filterEvents(events, { status: "failed" }).length, 1);
  assert.equal(filterEvents(events, { since: sinceFor("24h", NOW) }).length, 2);
  assert.equal(
    filterEvents(events, { source: "github", status: "ok", since: sinceFor("24h", NOW) }).length,
    1
  );
});

test("summarize zählt Status, Repos und Erfolgsquote", () => {
  const stats = summarize(events);
  assert.equal(stats.total, 4);
  assert.equal(stats.ok, 2);
  assert.equal(stats.failed, 1);
  assert.equal(stats.running, 1);
  assert.equal(stats.repos, 2);
  assert.equal(stats.successRate, 67);
  assert.equal(stats.lastEvent.id, 1);
});

test("summarize ohne bewertete Events liefert null als Quote", () => {
  const stats = summarize([events[0]]);
  assert.equal(stats.successRate, null);
  assert.equal(stats.repos, 1);
});

test("groupByDay baut 7 Tagesbuckets inkl. Fehlern", () => {
  const buckets = groupByDay(events, 7, NOW);
  assert.equal(buckets.length, 7);
  assert.equal(buckets.at(-1).key, "2026-11-27");
  assert.equal(buckets.at(-1).total, 2);
  assert.equal(buckets.at(-2).failed, 1);
  assert.equal(buckets.reduce((sum, bucket) => sum + bucket.total, 0), 3);
});

test("formatDuration formatiert ms, s und min", () => {
  assert.equal(formatDuration(850), "850 ms");
  assert.equal(formatDuration(1200), "1.2 s");
  assert.equal(formatDuration(65_000), "1 min 5 s");
  assert.equal(formatDuration(null), "");
  assert.equal(formatDuration(undefined), "");
});

test("relativeTime formatiert deutsch", () => {
  assert.equal(relativeTime("2026-11-27T11:59:50Z", NOW), "gerade eben");
  assert.equal(relativeTime("2026-11-27T11:58:00Z", NOW), "vor 2 Minuten");
  assert.equal(relativeTime("2026-11-27T09:00:00Z", NOW), "vor 3 Stunden");
  assert.equal(relativeTime("2026-11-25T12:00:00Z", NOW), "vorgestern");
  assert.equal(relativeTime("nope", NOW), "");
});

test("relativeTime zeigt Events mit Zukunfts-Drift als gerade eben", () => {
  assert.equal(relativeTime("2026-11-27T15:00:00Z", NOW), "gerade eben");
});

test("typeMeta und statusLabel haben Fallbacks", () => {
  assert.deepEqual(typeMeta("commit"), { icon: "●", label: "Commit" });
  assert.deepEqual(typeMeta("unbekannt"), { icon: "•", label: "unbekannt" });
  assert.equal(statusLabel("failed"), "fehlgeschlagen");
  assert.equal(statusLabel("weird"), "weird");
});

test("filterEvents filtert zusätzlich nach Repo und Suchtext", () => {
  assert.equal(filterEvents(events, { repo: "nocturne" }).length, 1);
  assert.equal(filterEvents(events, { repo: "agent-ops" }).length, 3);
  assert.equal(filterEvents(events, { repo: "gibt-es-nicht" }).length, 0);
  assert.equal(filterEvents(events, { query: "pr geöffnet" }).length, 1);
  assert.equal(filterEvents(events, { query: "AGENT-OPS" }).length, 3);
  assert.equal(filterEvents(events, { query: "  " }).length, 4);
  assert.equal(filterEvents(events, { repo: "agent-ops", source: "agent" }).length, 1);
});

test("categoryFor ordnet Event-Typen den Chart-Kategorien zu", () => {
  assert.equal(categoryFor("commit"), "commits");
  assert.equal(categoryFor("pr"), "prs");
  assert.equal(categoryFor("task"), "issues");
  assert.equal(categoryFor("test"), "ci");
  assert.equal(categoryFor("deploy"), "ci");
  assert.equal(categoryFor("system"), "other");
  assert.equal(categoryFor("session"), "other");
  assert.equal(categoryFor("unbekannt"), "other");
});

test("breakdownByCategory liefert Anteile in fester Reihenfolge", () => {
  const rows = breakdownByCategory(events);
  assert.deepEqual(
    rows.map((row) => [row.id, row.total]),
    [
      ["commits", 1],
      ["prs", 1],
      ["issues", 0],
      ["ci", 1],
      ["other", 1],
    ]
  );
  assert.equal(rows[0].share, 0.25);
  assert.equal(rows[2].share, 0);
  const empty = breakdownByCategory([]);
  assert.equal(empty.length, 5);
  assert.ok(empty.every((row) => row.total === 0 && row.share === 0));
});

const mk = (type, status, date, extra = {}) => ({
  type,
  status,
  occurred_at: date.toISOString(),
  repo: "r",
  ...extra,
});

test("activitySeries 7d baut Tagesbuckets mit Kategorie-Segmenten", () => {
  const now = new Date(2026, 10, 27, 12, 0, 0);
  const series = activitySeries(
    [
      mk("commit", "ok", new Date(2026, 10, 27, 9, 0)),
      mk("pr", "ok", new Date(2026, 10, 27, 10, 0)),
      mk("task", "info", new Date(2026, 10, 26, 10, 0)),
      mk("test", "failed", new Date(2026, 10, 21, 0, 30)),
      mk("deploy", "ok", new Date(2026, 10, 20, 23, 59)),
    ],
    "7d",
    now
  );

  assert.equal(series.buckets.length, 7);
  assert.equal(series.granularity, "day");
  assert.equal(series.rangeLabel, "letzte 7 Tage");

  const today = series.buckets.at(-1);
  assert.equal(today.key, "2026-11-27");
  assert.equal(today.total, 2);
  assert.equal(today.segments.commits, 1);
  assert.equal(today.segments.prs, 1);

  const yesterday = series.buckets.at(-2);
  assert.equal(yesterday.total, 1);
  assert.equal(yesterday.segments.issues, 1);

  const oldest = series.buckets[0];
  assert.equal(oldest.key, "2026-11-21");
  assert.equal(oldest.total, 1);
  assert.equal(oldest.failed, 1);
  assert.equal(oldest.segments.ci, 1);

  // Der 20.11. liegt außerhalb der 7 Tagesbuckets.
  assert.equal(
    series.buckets.reduce((sum, bucket) => sum + bucket.total, 0),
    4
  );
});

test("activitySeries 24h baut 24 Stundenbuckets", () => {
  const now = new Date(2026, 10, 27, 12, 0, 0);
  const series = activitySeries(
    [
      mk("commit", "ok", new Date(2026, 10, 27, 11, 15)),
      mk("pr", "ok", new Date(2026, 10, 27, 11, 45)),
      mk("test", "ok", new Date(2026, 10, 26, 12, 10)),
      mk("task", "info", new Date(2026, 10, 27, 0, 5)),
    ],
    "24h",
    now
  );

  assert.equal(series.buckets.length, 24);
  assert.equal(series.granularity, "hour");
  assert.equal(series.rangeLabel, "letzte 24 Stunden");
  assert.equal(series.buckets.at(-1).key, "2026-11-27T12");
  assert.equal(series.buckets.at(-2).key, "2026-11-27T11");
  assert.equal(series.buckets.at(-2).label, "11");
  assert.equal(series.buckets.at(-2).total, 2);
  assert.equal(series.buckets.find((bucket) => bucket.key === "2026-11-27T00").total, 1);
  // 26.11. 12:10 liegt vor dem 24h-Fenster ab 26.11. 13:00.
  assert.equal(
    series.buckets.reduce((sum, bucket) => sum + bucket.total, 0),
    3
  );
});

test("activitySeries all nutzt Tagesbuckets bis 35 Tage", () => {
  const now = new Date(2026, 11, 18, 12, 0, 0);
  const series = activitySeries(
    [
      mk("commit", "ok", new Date(2026, 10, 28, 1, 0)),
      mk("pr", "ok", new Date(2026, 11, 18, 1, 0)),
    ],
    "all",
    now
  );

  assert.equal(series.granularity, "day");
  assert.equal(series.buckets.length, 21);
  assert.equal(series.buckets[0].key, "2026-11-28");
  assert.equal(series.buckets.at(-1).key, "2026-12-18");
  assert.equal(series.buckets[0].total, 1);
  assert.equal(series.buckets.at(-1).total, 1);
  assert.equal(series.rangeLabel, "gesamter Zeitraum · 21 Tage");
});

test("activitySeries all wechselt ab >35 Tagen auf Wochenbuckets", () => {
  const now = new Date(2026, 2, 1, 12, 0, 0);
  const series = activitySeries(
    [
      mk("commit", "ok", new Date(2026, 0, 1, 1, 0)),
      mk("task", "info", new Date(2026, 2, 1, 1, 0)),
    ],
    "all",
    now
  );

  assert.equal(series.granularity, "week");
  assert.equal(series.buckets.length, 9);
  assert.equal(series.buckets[0].total, 1);
  assert.equal(series.buckets.at(-1).total, 1);
  assert.equal(
    series.buckets.reduce((sum, bucket) => sum + bucket.total, 0),
    2
  );
  assert.ok(series.rangeLabel.includes("9 Wochen"));
});

test("activitySeries all ohne Events liefert leere Reihe", () => {
  const series = activitySeries([], "all", new Date(2026, 11, 18, 12, 0, 0));
  assert.deepEqual(series.buckets, []);
  assert.equal(series.rangeLabel, "gesamter Zeitraum");
});

test("prInsights zählt geöffnete, gemergte und offene PRs plus Merge-Dauer", () => {
  const at = (hour, minute) => new Date(2026, 10, 27, hour, minute, 0).toISOString();
  const pr = prInsights([
    { type: "pr", repo: "r", occurred_at: at(12, 0), title: "PR #3 opened:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(12, 5), title: "PR #3 labeled:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(10, 0), title: "PR #1 opened:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(10, 10), title: "PR #1 merged:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(10, 1), title: "PR #2 opened:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(11, 1), title: "PR #2 merged:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(12, 6), title: "PR #4 opened:", status: "ok" },
    { type: "pr", repo: "r", occurred_at: at(12, 7), title: "PR #4 closed", status: "info" },
    {
      type: "pr",
      repo: "other",
      occurred_at: at(12, 10),
      title: "PR #5 opened: Feat",
      status: "ok",
      meta: { number: 5, action: "opened" },
    },
    {
      type: "pr",
      repo: "other",
      occurred_at: at(12, 20),
      title: "PR #5 closed: Feat",
      status: "ok",
      meta: { number: 5, action: "closed", merged: true },
    },
    { type: "commit", repo: "r", occurred_at: at(12, 30), title: "kein PR", status: "ok" },
  ]);

  assert.equal(pr.opened, 5);
  assert.equal(pr.merged, 3);
  assert.equal(pr.open, 1);
  assert.equal(pr.resolved, 3);
  assert.equal(pr.mergeRate, 60);
  assert.equal(pr.pairs, 3);
  assert.equal(pr.medianMergeMs, 600_000);
  assert.equal(pr.avgMergeMs, 1_600_000);
});

test("prInsights ohne geöffnete PRs liefert Quoten null", () => {
  const pr = prInsights([
    { type: "pr", repo: "r", occurred_at: "2026-11-27T10:00:00Z", title: "PR #9 merged:", status: "ok" },
  ]);
  assert.equal(pr.opened, 0);
  assert.equal(pr.merged, 1);
  assert.equal(pr.mergeRate, null);
  assert.equal(pr.medianMergeMs, null);
});

test("issueInsights zählt geöffnete, geschlossene und offene Issues", () => {
  const issues = issueInsights([
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:00:00Z", title: "Issue #1 opened: A", status: "info" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:05:00Z", title: "Issue #1 closed: A", status: "ok" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:06:00Z", title: "Issue #2 opened: B", status: "info" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:07:00Z", title: "Issue #2 labeled: B", status: "info" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:08:00Z", title: "Supabase-Schema eingerichtet", status: "ok" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:09:00Z", title: "Issue #3 closed: C", status: "ok" },
    { type: "task", repo: "r", occurred_at: "2026-11-27T10:10:00Z", title: "egal", status: "info", meta: { number: 4, action: "opened" } },
  ]);

  assert.equal(issues.opened, 3);
  assert.equal(issues.closed, 2);
  assert.equal(issues.open, 2);
  assert.equal(issues.resolved, 1);
  assert.equal(issues.closeRate, 33);
});

test("ciInsights zählt Läufe, Fehler, Erfolgsquote und Median-Dauer", () => {
  const ci = ciInsights([
    { type: "test", status: "ok", duration_ms: 10_000 },
    { type: "test", status: "failed", duration_ms: 30_000 },
    { type: "deploy", status: "ok", duration_ms: 50_000 },
    { type: "deploy", status: "failed", duration_ms: null },
    { type: "commit", status: "ok", duration_ms: 999 },
    { type: "test", status: "running", duration_ms: null },
  ]);

  assert.equal(ci.runs, 5);
  assert.equal(ci.ok, 2);
  assert.equal(ci.failed, 2);
  assert.equal(ci.successRate, 50);
  assert.equal(ci.medianDurationMs, 30_000);
  assert.equal(ci.deployRuns, 2);
  assert.equal(ci.deployFailed, 1);

  const empty = ciInsights([{ type: "commit", status: "ok" }]);
  assert.equal(empty.runs, 0);
  assert.equal(empty.successRate, null);
  assert.equal(empty.medianDurationMs, null);
});

test("repoInsights aggregiert Events pro Repository", () => {
  const repos = repoInsights([
    { type: "commit", repo: "a/x", status: "ok", occurred_at: "2026-11-27T10:00:00Z" },
    { type: "pr", repo: "a/x", status: "ok", occurred_at: "2026-11-27T10:01:00Z", title: "PR #1 merged:" },
    { type: "pr", repo: "a/x", status: "ok", occurred_at: "2026-11-27T10:02:00Z", title: "PR #1 labeled:" },
    { type: "pr", repo: "a/x", status: "ok", occurred_at: "2026-11-27T10:03:00Z", title: "PR #2 merged:" },
    { type: "test", repo: "b/y", status: "failed", occurred_at: "2026-11-27T11:00:00Z", duration_ms: 5000 },
    { type: "task", repo: "b/y", status: "info", occurred_at: "2026-11-27T09:00:00Z" },
    { type: "commit", repo: null, status: "ok", occurred_at: "2026-11-27T12:00:00Z" },
  ]);

  assert.equal(repos.length, 2);
  assert.equal(repos[0].repo, "a/x");
  assert.equal(repos[0].total, 4);
  assert.equal(repos[0].commits, 1);
  assert.equal(repos[0].prsMerged, 2);
  assert.equal(repos[0].ci, 0);
  assert.equal(repos[0].failed, 0);
  assert.equal(repos[0].share, 4 / 6);
  assert.equal(repos[0].lastActivityAt, "2026-11-27T10:03:00Z");

  assert.equal(repos[1].repo, "b/y");
  assert.equal(repos[1].total, 2);
  assert.equal(repos[1].failed, 1);
  assert.equal(repos[1].ci, 1);
  assert.equal(repos[1].share, 2 / 6);
  assert.equal(repos[1].lastActivityAt, "2026-11-27T11:00:00Z");
});

test("groupEventsByDay sortiert neueste zuerst und beschriftet Heute/Gestern", () => {
  const now = new Date(2026, 10, 27, 12, 0, 0);
  const groups = groupEventsByDay(
    [
      { id: 1, occurred_at: new Date(2026, 10, 27, 9, 0).toISOString() },
      { id: 2, occurred_at: new Date(2026, 10, 26, 9, 0).toISOString() },
      { id: 3, occurred_at: new Date(2026, 10, 27, 10, 0).toISOString() },
      { id: 4, occurred_at: new Date(2026, 10, 25, 23, 30).toISOString() },
      { id: 5, occurred_at: "not-a-date" },
    ],
    now
  );

  assert.equal(groups.length, 4);
  assert.ok(groups[0].label.startsWith("Heute"));
  assert.ok(groups[0].label.includes("27.11."));
  assert.deepEqual(
    groups[0].events.map((event) => event.id),
    [3, 1]
  );
  assert.ok(groups[1].label.startsWith("Gestern"));
  assert.ok(groups[1].label.includes("26.11."));
  assert.deepEqual(
    groups[1].events.map((event) => event.id),
    [2]
  );
  assert.ok(groups[2].label.includes("25.11."));
  assert.equal(groups[2].events[0].id, 4);
  assert.equal(groups[3].key, "unknown");
  assert.equal(groups[3].events[0].id, 5);
});

test("formatDuration unterstützt Stunden", () => {
  assert.equal(formatDuration(3_600_000), "1 h");
  assert.equal(formatDuration(5_400_000), "1 h 30 min");
  assert.equal(formatDuration(86_400_000), "24 h");
});
