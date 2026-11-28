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

test("typeMeta und statusLabel haben Fallbacks", () => {
  assert.deepEqual(typeMeta("commit"), { icon: "●", label: "Commit" });
  assert.deepEqual(typeMeta("unbekannt"), { icon: "•", label: "unbekannt" });
  assert.equal(statusLabel("failed"), "fehlgeschlagen");
  assert.equal(statusLabel("weird"), "weird");
});
