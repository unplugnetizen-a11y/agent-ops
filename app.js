import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./lib/config.js";
import {
  CATEGORIES,
  sinceFor,
  filterEvents,
  summarize,
  activitySeries,
  breakdownByCategory,
  prInsights,
  issueInsights,
  ciInsights,
  repoInsights,
  groupEventsByDay,
  formatDuration,
  relativeTime,
  typeMeta,
  statusLabel,
} from "./lib/stats.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  realtime: { params: { eventsPerSecond: 5 } },
});

const PAGE_SIZE = 1000;

const state = {
  events: [],
  range: "7d",
  source: "all",
  status: "all",
  repo: "all",
  query: "",
  online: false,
};

const $ = (id) => document.getElementById(id);
const els = {
  kpiTotal: $("kpiTotal"),
  kpiTotalSub: $("kpiTotalSub"),
  kpiCommits: $("kpiCommits"),
  kpiCommitsSub: $("kpiCommitsSub"),
  kpiPrs: $("kpiPrs"),
  kpiPrsSub: $("kpiPrsSub"),
  kpiCi: $("kpiCi"),
  kpiCiSub: $("kpiCiSub"),
  kpiRepos: $("kpiRepos"),
  kpiReposSub: $("kpiReposSub"),
  kpiLast: $("kpiLast"),
  kpiLastSub: $("kpiLastSub"),
  chartRange: $("chartRange"),
  chartLegend: $("chartLegend"),
  chart: $("chart"),
  chartSummary: $("chartSummary"),
  timeline: $("timeline"),
  timelineCount: $("timelineCount"),
  empty: $("empty"),
  liveState: $("liveState"),
  liveText: $("liveText"),
  updatedAt: $("updatedAt"),
  refresh: $("refresh"),
  repoFilter: $("repoFilter"),
  sourceFilter: $("sourceFilter"),
  statusFilter: $("statusFilter"),
  searchFilter: $("searchFilter"),
  usageCaption: $("usageCaption"),
  uTokens: $("uTokens"),
  uTokensSub: $("uTokensSub"),
  uCache: $("uCache"),
  uCacheSub: $("uCacheSub"),
  uTools: $("uTools"),
  uToolsSub: $("uToolsSub"),
  uSessions: $("uSessions"),
  uSessionsSub: $("uSessionsSub"),
  uCost: $("uCost"),
  uCostSub: $("uCostSub"),
  models: $("models"),
  prRate: $("prRate"),
  prMeter: $("prMeter"),
  prCaption: $("prCaption"),
  prOpened: $("prOpened"),
  prMerged: $("prMerged"),
  prOpen: $("prOpen"),
  prMedian: $("prMedian"),
  issueRate: $("issueRate"),
  issueMeter: $("issueMeter"),
  issueCaption: $("issueCaption"),
  issueOpened: $("issueOpened"),
  issueClosed: $("issueClosed"),
  issueOpen: $("issueOpen"),
  issueResolved: $("issueResolved"),
  breakdown: $("breakdown"),
  repos: $("repos"),
};

const nf = new Intl.NumberFormat("de-DE");
const compactFmt = new Intl.NumberFormat("de-DE", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const moneyFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD" });

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function shortRepo(repo) {
  return repo ? String(repo).split("/").pop() : "–";
}

function plural(count, one, many) {
  return `${nf.format(count)} ${count === 1 ? one : many}`;
}

function formatAbsolute(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

function setLive(online, text) {
  state.online = online;
  els.liveState.classList.toggle("is-online", online);
  els.liveState.classList.toggle("is-offline", !online);
  els.liveText.textContent = text;
}

function visibleEvents() {
  return filterEvents(state.events, {
    source: state.source,
    status: state.status,
    repo: state.repo,
    query: state.query,
    since: sinceFor(state.range),
  });
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderLegend() {
  els.chartLegend.innerHTML = CATEGORIES.map(
    (category) =>
      `<span class="legend-item"><i class="legend-dot seg-${category.id}"></i>${escapeHtml(category.label)}</span>`
  ).join("");
}

function renderKpis(events) {
  const stats = summarize(events);
  els.kpiTotal.textContent = nf.format(stats.total);
  els.kpiTotalSub.textContent =
    state.range === "24h"
      ? "letzte 24 Stunden"
      : state.range === "7d"
        ? "letzte 7 Tage"
        : "gesamter Zeitraum";

  const commits = events.filter((event) => event.type === "commit").length;
  els.kpiCommits.textContent = nf.format(commits);
  els.kpiCommitsSub.textContent = stats.total
    ? `${Math.round((commits / stats.total) * 100)} % aller Events`
    : "keine Commits";

  const pr = prInsights(events);
  els.kpiPrs.textContent = nf.format(pr.merged);
  if (pr.opened === 0 && pr.merged === 0) {
    els.kpiPrsSub.textContent = "keine PRs";
  } else if (pr.mergeRate === null) {
    els.kpiPrsSub.textContent = `${nf.format(pr.opened)} geöffnet · keine Quote`;
  } else {
    els.kpiPrsSub.textContent = `${nf.format(pr.opened)} geöffnet · ${pr.mergeRate} % gemergt`;
  }

  const ci = ciInsights(events);
  els.kpiCi.textContent = ci.successRate === null ? "–" : `${ci.successRate} %`;
  els.kpiCiSub.textContent = ci.runs
    ? `${nf.format(ci.ok)} ok · ${nf.format(ci.failed)} fehlgeschlagen${
        ci.medianDurationMs !== null ? ` · Median ${formatDuration(ci.medianDurationMs)}` : ""
      }`
    : "keine Läufe";

  els.kpiRepos.textContent = nf.format(stats.repos);
  const repos = repoInsights(events);
  els.kpiReposSub.textContent = repos.length
    ? `Top: ${shortRepo(repos[0].repo)} · ${plural(repos[0].total, "Event", "Events")}`
    : "verschiedene Repositories";

  if (stats.lastEvent) {
    els.kpiLast.textContent = relativeTime(stats.lastEvent.occurred_at);
    els.kpiLastSub.textContent = stats.lastEvent.title;
    els.kpiLast.title = formatAbsolute(stats.lastEvent.occurred_at);
  } else {
    els.kpiLast.textContent = "–";
    els.kpiLastSub.textContent = "noch nichts passiert";
    els.kpiLast.title = "";
  }
}

function renderChart(events) {
  const { buckets, granularity, rangeLabel } = activitySeries(events, state.range);
  els.chartRange.textContent = rangeLabel;
  els.chart.classList.toggle("is-dense", buckets.length > 12);
  const unit = granularity === "hour" ? "Stunde" : granularity === "week" ? "Woche" : "Tag";
  els.chart.setAttribute("aria-label", `Events pro ${unit}`);

  if (buckets.length === 0) {
    els.chart.style.removeProperty("--cols");
    els.chart.innerHTML = `<p class="chart-empty">Keine Events im Zeitraum.</p>`;
    els.chartSummary.textContent = "";
    return;
  }

  const max = Math.max(1, ...buckets.map((bucket) => bucket.total));
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 12));
  els.chart.style.setProperty("--cols", String(buckets.length));

  els.chart.innerHTML = buckets
    .map((bucket, index) => {
      const height =
        bucket.total === 0 ? 0 : Math.max(3, Math.round((bucket.total / max) * 100));
      const filled = CATEGORIES.filter((category) => bucket.segments[category.id] > 0);
      const segments = filled
        .map(
          (category) =>
            `<span class="bar-seg seg-${category.id}" style="flex:${bucket.segments[category.id]} 1 0%"></span>`
        )
        .join("");
      const detail =
        bucket.total === 0
          ? "keine Events"
          : filled
              .map((category) => `${category.label}: ${bucket.segments[category.id]}`)
              .join(", ");
      const showLabel =
        buckets.length <= 12 || index % labelEvery === 0 || index === buckets.length - 1;
      const title = `${bucket.fullLabel}: ${bucket.total} Events (${detail})${
        bucket.failed ? `, ${bucket.failed} fehlgeschlagen` : ""
      }`;
      return `
        <div class="bar" title="${escapeHtml(title)}">
          <div class="bar-track">
            ${
              bucket.total > 0
                ? `<div class="bar-stack" style="height:${height}%">${segments}</div>`
                : ""
            }
          </div>
          <span class="bar-label${showLabel ? "" : " is-hidden"}">${escapeHtml(bucket.label)}</span>
        </div>`;
    })
    .join("");

  const active = buckets.filter((bucket) => bucket.total > 0);
  if (active.length === 0) {
    els.chartSummary.textContent = "Keine Aktivität im Zeitraum.";
    return;
  }
  const best = active.reduce(
    (top, bucket) => (bucket.total > top.total ? bucket : top),
    active[0]
  );
  const bestPrefix =
    granularity === "hour"
      ? "Aktivste Stunde"
      : granularity === "week"
        ? "Aktivste Woche"
        : "Aktivster Tag";
  const activeUnit =
    granularity === "hour" ? "Stunden" : granularity === "week" ? "Wochen" : "Tage";
  const activeLabel =
    active.length === 1
      ? granularity === "hour"
        ? "1 aktive Stunde"
        : granularity === "week"
          ? "1 aktive Woche"
          : "1 aktiver Tag"
      : `${active.length} aktive ${activeUnit}`;
  els.chartSummary.textContent = `${bestPrefix}: ${best.fullLabel} · ${plural(
    best.total,
    "Event",
    "Events"
  )} · ${activeLabel}`;
}

function renderFlow(events) {
  const pr = prInsights(events);
  els.prOpened.textContent = nf.format(pr.opened);
  els.prMerged.textContent = nf.format(pr.merged);
  els.prOpen.textContent = nf.format(pr.open);
  els.prRate.textContent = pr.mergeRate === null ? "–" : `${pr.mergeRate} %`;
  els.prMedian.textContent =
    pr.medianMergeMs === null ? "–" : formatDuration(pr.medianMergeMs);
  els.prMedian.title =
    pr.avgMergeMs === null ? "" : `Ø ${formatDuration(pr.avgMergeMs)} aus ${pr.pairs} Paaren`;
  els.prMeter.style.width = `${pr.mergeRate === null ? 0 : pr.mergeRate}%`;
  els.prCaption.textContent =
    pr.opened === 0
      ? "keine geöffneten PRs im Zeitraum"
      : `${nf.format(pr.resolved)} von ${nf.format(pr.opened)} geöffneten PRs gemergt${
          pr.pairs ? ` · ${plural(pr.pairs, "Paar", "Paare")} mit Zeitmessung` : ""
        }`;

  const issues = issueInsights(events);
  els.issueOpened.textContent = nf.format(issues.opened);
  els.issueClosed.textContent = nf.format(issues.closed);
  els.issueOpen.textContent = nf.format(issues.open);
  els.issueResolved.textContent = nf.format(issues.resolved);
  els.issueRate.textContent = issues.closeRate === null ? "–" : `${issues.closeRate} %`;
  els.issueMeter.style.width = `${issues.closeRate === null ? 0 : issues.closeRate}%`;
  const extraClosures = Math.max(0, issues.closed - issues.resolved);
  els.issueCaption.textContent =
    issues.opened === 0
      ? "keine geöffneten Issues im Zeitraum"
      : `${nf.format(issues.resolved)} von ${nf.format(
          issues.opened
        )} geöffneten Issues wieder geschlossen${
          extraClosures
            ? ` · ${plural(extraClosures, "weitere Schließung", "weitere Schließungen")}`
            : ""
        }`;
}

function renderBreakdown(events) {
  const rows = breakdownByCategory(events);
  els.breakdown.innerHTML = rows
    .map((row) => {
      const pct = Math.round(row.share * 100);
      return `
        <div class="break-row">
          <div class="break-head">
            <span class="break-label"><i class="legend-dot seg-${row.id}"></i>${escapeHtml(
              row.label
            )}</span>
            <span class="break-value"><b>${nf.format(row.total)}</b><span class="muted">${pct} %</span></span>
          </div>
          <div class="break-track"><span class="break-fill seg-${row.id}" style="width:${(
            row.share * 100
          ).toFixed(1)}%"></span></div>
        </div>`;
    })
    .join("");
}

function renderRepos(events) {
  const repos = repoInsights(events);
  if (repos.length === 0) {
    els.repos.innerHTML = `<p class="muted repos-empty">Keine Repositories im Zeitraum.</p>`;
    return;
  }
  els.repos.innerHTML = repos
    .map((entry) => {
      const pct = Math.round(entry.share * 100);
      const active = state.repo === entry.repo;
      return `
        <button type="button" class="repo-row${active ? " is-active" : ""}" data-repo="${escapeHtml(
          entry.repo
        )}" aria-pressed="${active}">
          <span class="repo-name">
            <strong>${escapeHtml(shortRepo(entry.repo))}</strong>
            <small>${escapeHtml(entry.repo)}</small>
          </span>
          <span class="repo-share">
            <span class="repo-bar" aria-hidden="true"><span class="repo-bar-fill" style="width:${(
              entry.share * 100
            ).toFixed(1)}%"></span></span>
            <span class="repo-pct">${pct} %</span>
          </span>
          <span class="repo-metrics">
            <span><b>${nf.format(entry.total)}</b> ${entry.total === 1 ? "Event" : "Events"}</span>
            ${
              entry.commits
                ? `<span><b>${nf.format(entry.commits)}</b> ${
                    entry.commits === 1 ? "Commit" : "Commits"
                  }</span>`
                : ""
            }
            ${
              entry.prsMerged
                ? `<span><b>${nf.format(entry.prsMerged)}</b> ${
                    entry.prsMerged === 1 ? "PR" : "PRs"
                  }</span>`
                : ""
            }
            ${entry.ci ? `<span><b>${nf.format(entry.ci)}</b> CI</span>` : ""}
            ${
              entry.failed
                ? `<span class="is-failed"><b>${nf.format(entry.failed)}</b> Fehler</span>`
                : ""
            }
            <span title="${escapeHtml(formatAbsolute(entry.lastActivityAt))}">${escapeHtml(
              relativeTime(entry.lastActivityAt)
            )}</span>
          </span>
        </button>`;
    })
    .join("");
}

function renderEvent(event) {
  const meta = typeMeta(event.type);
  const url = safeUrl(event.url);
  const title = escapeHtml(event.title);
  const titleTag = url
    ? `<a class="event-title" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${title}</a>`
    : `<span class="event-title">${title}</span>`;
  const duration = formatDuration(event.duration_ms);
  const chips = [
    `<span class="chip">${escapeHtml(event.source)}</span>`,
    event.repo ? `<span class="chip">${escapeHtml(shortRepo(event.repo))}</span>` : "",
    duration ? `<span class="chip">${escapeHtml(duration)}</span>` : "",
  ]
    .filter(Boolean)
    .join("");
  const absolute = formatAbsolute(event.occurred_at);

  return `
    <li class="event status-${escapeHtml(event.status)}" data-source="${escapeHtml(event.source)}">
      <span class="event-icon" aria-hidden="true">${escapeHtml(meta.icon)}</span>
      <div class="event-main">
        ${titleTag}
        <div class="event-meta">
          <span>${escapeHtml(meta.label)}</span>
          ${chips}
        </div>
      </div>
      <div class="event-side">
        <span title="${escapeHtml(absolute)}">${escapeHtml(relativeTime(event.occurred_at))}</span>
        <span class="status-dot" title="${escapeHtml(statusLabel(event.status))}"></span>
      </div>
    </li>`;
}

function renderTimeline(events) {
  const groups = groupEventsByDay(events);
  const loaded = state.events.length;
  els.timelineCount.textContent =
    events.length === loaded
      ? `${nf.format(events.length)} ${events.length === 1 ? "Event" : "Events"}`
      : `${nf.format(events.length)} von ${nf.format(loaded)} Events`;
  els.empty.hidden = groups.length > 0;
  els.timeline.innerHTML = groups
    .map(
      (group) => `
        <section class="day-group">
          <h3 class="day-heading">
            <span>${escapeHtml(group.label)}</span>
            <span class="day-count">${nf.format(group.events.length)}</span>
          </h3>
          <ul class="day-events">
            ${group.events.map(renderEvent).join("")}
          </ul>
        </section>`
    )
    .join("");
}

function render() {
  const events = visibleEvents();
  renderKpis(events);
  renderChart(events);
  renderFlow(events);
  renderBreakdown(events);
  renderRepos(events);
  renderTimeline(events);
  els.updatedAt.textContent = `aktualisiert ${new Date().toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function renderRepoOptions() {
  const repos = repoInsights(state.events);
  const available = new Set(repos.map((entry) => entry.repo));
  if (state.repo !== "all" && !available.has(state.repo)) state.repo = "all";
  els.repoFilter.innerHTML = [
    `<option value="all">Alle Repos</option>`,
    ...repos.map(
      (entry) =>
        `<option value="${escapeHtml(entry.repo)}">${escapeHtml(
          shortRepo(entry.repo)
        )} · ${nf.format(entry.total)}</option>`
    ),
  ].join("");
  els.repoFilter.value = state.repo;
}

/* ------------------------------------------------------------------ */
/* Usage                                                               */
/* ------------------------------------------------------------------ */

function renderUsage(row) {
  if (!row) {
    els.usageCaption.textContent = "noch keine Messung";
    return;
  }

  const input = Number(row.input_tokens) || 0;
  const output = Number(row.output_tokens) || 0;
  const reasoning = Number(row.reasoning_tokens) || 0;
  const cache = Number(row.cache_read_tokens) || 0;
  const calls = Number(row.tool_calls) || 0;
  const failed = Number(row.tool_failed) || 0;
  const cost = Number(row.cost_usd) || 0;
  const rate = calls > 0 ? Math.round(((calls - failed) / calls) * 100) : null;
  const cacheRate = input + cache > 0 ? Math.round((cache / (input + cache)) * 100) : null;

  els.uTokens.textContent = compactFmt.format(input + output);
  els.uTokensSub.textContent = `${compactFmt.format(input)} in · ${compactFmt.format(output)} out${
    reasoning ? ` · ${compactFmt.format(reasoning)} reasoning` : ""
  }`;
  els.uCache.textContent = compactFmt.format(cache);
  els.uCacheSub.textContent =
    cacheRate === null ? "gelesene Cache-Tokens" : `${cacheRate} % Cache-Quote`;
  els.uTools.textContent = rate === null ? "–" : `${rate} %`;
  els.uToolsSub.textContent = `${nf.format(calls)} Aufrufe · ${nf.format(failed)} Fehler`;
  els.uSessions.textContent = nf.format(Number(row.sessions) || 0);
  els.uSessionsSub.textContent = `${nf.format(Number(row.steps) || 0)} Steps · ${nf.format(
    Number(row.prompts) || 0
  )} Prompts`;
  els.uCost.textContent = moneyFmt.format(cost);
  els.uCostSub.textContent = cost === 0 ? "Plan / keine Kosten" : "USD";
  els.usageCaption.textContent = `Snapshot ${relativeTime(row.captured_at)}`;

  const allModels = Array.isArray(row.models) ? row.models : [];
  const models = allModels.slice(0, 6);
  const totalSteps = allModels.reduce((sum, entry) => sum + (Number(entry.steps) || 0), 0);
  els.models.innerHTML = models
    .map((entry) => {
      const provider = escapeHtml(entry.model?.providerID ?? "?");
      const id = escapeHtml(entry.model?.id ?? "?");
      const variant =
        entry.model?.variant && entry.model.variant !== "default"
          ? ` · ${escapeHtml(entry.model.variant)}`
          : "";
      const steps = Number(entry.steps) || 0;
      const share = totalSteps > 0 ? Math.round((steps / totalSteps) * 100) : 0;
      return `<span class="model-chip"><b>${provider}/${id}${variant}</b> ${nf.format(
        steps
      )} Steps · ${share} %</span>`;
    })
    .join("");
}

async function loadUsage() {
  const { data, error } = await supabase
    .from("usage_snapshots")
    .select("*")
    .order("captured_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error(error);
    return;
  }
  renderUsage(data);
}

/* ------------------------------------------------------------------ */
/* Daten laden (alle Seiten, kein 300er-Limit)                         */
/* ------------------------------------------------------------------ */

async function fetchAllEvents(since) {
  const all = [];
  let from = 0;
  for (;;) {
    let query = supabase
      .from("events")
      .select("id,external_id,occurred_at,source,type,repo,title,status,duration_ms,url,meta")
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (since) query = query.gte("occurred_at", since.toISOString());

    const { data, error } = await query;
    if (error) throw error;
    const batch = data ?? [];
    if (batch.length === 0) break;
    all.push(...batch);
    from += batch.length;
  }
  return all;
}

let loadToken = 0;

async function loadEvents() {
  const token = ++loadToken;
  const since = sinceFor(state.range);
  try {
    const data = await fetchAllEvents(since);
    if (token !== loadToken) return;
    state.events = data;
    renderRepoOptions();
    render();
  } catch (error) {
    if (token !== loadToken) return;
    els.updatedAt.textContent = "Laden fehlgeschlagen";
    console.error(error);
  }
}

function subscribe() {
  supabase
    .channel("events-live")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "events" },
      (payload) => {
        const event = payload.new;
        if (!event || state.events.some((existing) => existing.id === event.id)) return;
        state.events = [event, ...state.events];
        renderRepoOptions();
        render();
      }
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "usage_snapshots" },
      (payload) => {
        if (payload.new) renderUsage(payload.new);
      }
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        setLive(true, "live");
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setLive(false, "offline");
      }
    });
}

/* ------------------------------------------------------------------ */
/* Events / Init                                                       */
/* ------------------------------------------------------------------ */

document.querySelectorAll(".segmented button").forEach((button) => {
  button.addEventListener("click", async () => {
    document.querySelectorAll(".segmented button").forEach((other) => {
      const active = other === button;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-pressed", String(active));
    });
    state.range = button.dataset.range;
    await loadEvents();
  });
});

els.repoFilter.addEventListener("change", () => {
  state.repo = els.repoFilter.value;
  render();
});

els.sourceFilter.addEventListener("change", () => {
  state.source = els.sourceFilter.value;
  render();
});

els.statusFilter.addEventListener("change", () => {
  state.status = els.statusFilter.value;
  render();
});

let searchTimer = null;
els.searchFilter.addEventListener("input", () => {
  state.query = els.searchFilter.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(render, 120);
});

els.repos.addEventListener("click", (event) => {
  const row = event.target.closest(".repo-row");
  if (!row) return;
  const repo = row.dataset.repo;
  state.repo = state.repo === repo ? "all" : repo;
  els.repoFilter.value = state.repo;
  render();
});

els.refresh.addEventListener("click", () => {
  loadEvents();
  loadUsage();
});

renderLegend();
setLive(false, "verbinde …");
renderRepoOptions();
loadEvents();
loadUsage();
subscribe();

// Safety net: auch ohne Realtime-Event regelmäßig nachladen.
setInterval(() => {
  if (!document.hidden) {
    loadEvents();
    loadUsage();
  }
}, 60_000);
