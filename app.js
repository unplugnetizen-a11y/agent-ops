import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./lib/config.js";
import {
  CATEGORIES,
  KINDS,
  rangeBounds,
  filterEvents,
  summarize,
  activitySeries,
  breakdownByCategory,
  kindCounts,
  percentDelta,
  prInsights,
  mergedPullRequests,
  issueInsights,
  ciInsights,
  ciWorkflows,
  repoInsights,
  activityHeatmap,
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
const MAX_MERGES = 6;

const state = {
  events: [],
  range: "7d",
  repo: "all",
  kind: "all",
  source: "all",
  status: "all",
  query: "",
  online: false,
  loaded: false,
};

const $ = (id) => document.getElementById(id);
const els = {
  kpiTotal: $("kpiTotal"),
  kpiTotalSub: $("kpiTotalSub"),
  kpiTotalTrend: $("kpiTotalTrend"),
  kpiCommits: $("kpiCommits"),
  kpiCommitsSub: $("kpiCommitsSub"),
  kpiCommitsTrend: $("kpiCommitsTrend"),
  kpiPrs: $("kpiPrs"),
  kpiPrsSub: $("kpiPrsSub"),
  kpiPrsTrend: $("kpiPrsTrend"),
  kpiCi: $("kpiCi"),
  kpiCiSub: $("kpiCiSub"),
  kpiCiTrend: $("kpiCiTrend"),
  kpiRepos: $("kpiRepos"),
  kpiReposSub: $("kpiReposSub"),
  kpiLast: $("kpiLast"),
  kpiLastSub: $("kpiLastSub"),
  chartRange: $("chartRange"),
  chartLegend: $("chartLegend"),
  chart: $("chart"),
  chartSummary: $("chartSummary"),
  prRate: $("prRate"),
  prRateTrend: $("prRateTrend"),
  prMeter: $("prMeter"),
  prCaption: $("prCaption"),
  prOpened: $("prOpened"),
  prMerged: $("prMerged"),
  prOpen: $("prOpen"),
  prMedian: $("prMedian"),
  prMedianTrend: $("prMedianTrend"),
  prExtra: $("prExtra"),
  issueRate: $("issueRate"),
  issueMeter: $("issueMeter"),
  issueCaption: $("issueCaption"),
  issueOpened: $("issueOpened"),
  issueClosed: $("issueClosed"),
  issueOpen: $("issueOpen"),
  issueResolved: $("issueResolved"),
  mergesCaption: $("mergesCaption"),
  merges: $("merges"),
  heatmap: $("heatmap"),
  heatSummary: $("heatSummary"),
  ciCaption: $("ciCaption"),
  ciSummary: $("ciSummary"),
  workflows: $("workflows"),
  breakdown: $("breakdown"),
  repos: $("repos"),
  timelinePanel: $("timelinePanel"),
  timelineTitle: $("timelineTitle"),
  timelineCount: $("timelineCount"),
  timeline: $("timeline"),
  empty: $("empty"),
  liveState: $("liveState"),
  liveText: $("liveText"),
  updatedAt: $("updatedAt"),
  refresh: $("refresh"),
  repoFilter: $("repoFilter"),
  sourceFilter: $("sourceFilter"),
  statusFilter: $("statusFilter"),
  searchFilter: $("searchFilter"),
  kindChips: $("kindChips"),
  filterReset: $("filterReset"),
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

/* ------------------------------------------------------------------ */
/* Trends                                                              */
/* ------------------------------------------------------------------ */

function renderTrend(
  el,
  { current = null, previous = null, hasPrevious = true, mode = "percent", good = "up", previousText = "" } = {}
) {
  if (!el) return;
  el.className = "trend";
  el.textContent = "";
  el.removeAttribute("title");
  if (!hasPrevious || previous === null || previous === undefined) return;

  if (mode === "pp") {
    if (current === null || current === undefined) return;
    const diff = current - previous;
    if (diff === 0) {
      el.textContent = "±0 pp";
      el.classList.add("is-flat");
    } else {
      const up = diff > 0;
      el.textContent = `${up ? "▲" : "▼"} ${Math.abs(diff)} pp`;
      el.classList.add((up ? "up" : "down") === good ? "is-good" : "is-bad");
    }
    el.title = `Vorperiode: ${previous} %`;
    return;
  }

  if (previous === 0) {
    if (current > 0) {
      el.textContent = "neu";
      el.classList.add("is-new");
      el.title = "Vorperiode: 0";
    }
    return;
  }

  const delta = percentDelta(current, previous);
  if (delta === null) return;
  if (delta === 0) {
    el.textContent = "±0 %";
    el.classList.add("is-flat");
  } else {
    const up = delta > 0;
    const magnitude = Math.abs(delta) > 999 ? ">999" : String(Math.abs(delta));
    el.textContent = `${up ? "▲" : "▼"} ${magnitude} %`;
    el.classList.add((up ? "up" : "down") === good ? "is-good" : "is-bad");
  }
  el.title = `Vorperiode: ${previousText || nf.format(previous)}`;
  if (Math.abs(delta) > 999) {
    el.title = `${el.title} · Änderung > 999 %`;
  }
}

/* ------------------------------------------------------------------ */
/* Rendering: KPIs, Chart                                              */
/* ------------------------------------------------------------------ */

function renderLegend() {
  els.chartLegend.innerHTML = CATEGORIES.map(
    (category) =>
      `<span class="legend-item"><i class="legend-dot seg-${category.id}"></i>${escapeHtml(category.label)}</span>`
  ).join("");
}

function renderKpis({ scope, previous, pr, prPrev, ci, ciPrev, hasPrevious }) {
  const stats = summarize(scope);
  const commits = scope.filter((event) => event.type === "commit").length;
  const prevCommits = previous ? previous.filter((event) => event.type === "commit").length : 0;

  els.kpiTotal.textContent = nf.format(stats.total);
  els.kpiTotalSub.textContent =
    state.range === "24h"
      ? "letzte 24 Stunden"
      : state.range === "7d"
        ? "letzte 7 Tage"
        : "gesamter Zeitraum";
  renderTrend(els.kpiTotalTrend, {
    current: stats.total,
    previous: hasPrevious ? previous.length : null,
    hasPrevious,
    previousText: plural(previous ? previous.length : 0, "Event", "Events"),
  });

  els.kpiCommits.textContent = nf.format(commits);
  els.kpiCommitsSub.textContent = stats.total
    ? `${Math.round((commits / stats.total) * 100)} % aller Events`
    : "keine Commits";
  renderTrend(els.kpiCommitsTrend, {
    current: commits,
    previous: hasPrevious ? prevCommits : null,
    hasPrevious,
    previousText: plural(prevCommits, "Commit", "Commits"),
  });

  els.kpiPrs.textContent = nf.format(pr.merged);
  if (pr.opened === 0 && pr.merged === 0) {
    els.kpiPrsSub.textContent = "keine PRs";
  } else if (pr.mergeRate === null) {
    els.kpiPrsSub.textContent = `${nf.format(pr.opened)} geöffnet · keine Quote`;
  } else {
    els.kpiPrsSub.textContent = `${nf.format(pr.opened)} geöffnet · ${pr.mergeRate} % gemergt`;
  }
  renderTrend(els.kpiPrsTrend, {
    current: pr.merged,
    previous: hasPrevious ? prPrev.merged : null,
    hasPrevious,
    previousText: plural(prPrev ? prPrev.merged : 0, "Merge", "Merges"),
  });

  els.kpiCi.textContent = ci.successRate === null ? "–" : `${ci.successRate} %`;
  els.kpiCiSub.textContent = ci.runs
    ? `${nf.format(ci.ok)} ok · ${nf.format(ci.failed)} fehlgeschlagen${
        ci.medianDurationMs !== null ? ` · Median ${formatDuration(ci.medianDurationMs)}` : ""
      }`
    : "keine Läufe";
  renderTrend(els.kpiCiTrend, {
    current: ci.successRate,
    previous: hasPrevious && ciPrev ? ciPrev.successRate : null,
    hasPrevious,
    mode: "pp",
    good: "up",
  });

  els.kpiRepos.textContent = nf.format(stats.repos);
  const repos = repoInsights(scope);
  els.kpiReposSub.textContent = repos.length
    ? `Top: ${shortRepo(repos[0].repo)} · ${plural(repos[0].total, "Event", "Events")}`
    : "verschiedene Repositories";

  if (stats.lastEvent) {
    els.kpiLast.textContent = relativeTime(stats.lastEvent.occurred_at);
    els.kpiLastSub.textContent = stats.lastEvent.title;
    els.kpiLastSub.title = `${formatAbsolute(stats.lastEvent.occurred_at)} · ${stats.lastEvent.title}`;
    els.kpiLast.title = formatAbsolute(stats.lastEvent.occurred_at);
  } else {
    els.kpiLast.textContent = "–";
    els.kpiLastSub.textContent = "noch nichts passiert";
    els.kpiLastSub.title = "";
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

/* ------------------------------------------------------------------ */
/* Rendering: Insights                                                 */
/* ------------------------------------------------------------------ */

function renderFlow({ pr, prPrev, issues, hasPrevious }) {
  els.prOpened.textContent = nf.format(pr.opened);
  els.prMerged.textContent = nf.format(pr.merged);
  els.prOpen.textContent = nf.format(pr.open);
  els.prRate.textContent = pr.mergeRate === null ? "–" : `${pr.mergeRate} %`;
  renderTrend(els.prRateTrend, {
    current: pr.mergeRate,
    previous: hasPrevious && prPrev ? prPrev.mergeRate : null,
    hasPrevious,
    mode: "pp",
    good: "up",
  });
  els.prMedian.textContent = pr.medianMergeMs === null ? "–" : formatDuration(pr.medianMergeMs);
  els.prMedian.title =
    pr.avgMergeMs === null ? "" : `Ø ${formatDuration(pr.avgMergeMs)} aus ${pr.pairs} Paaren`;
  renderTrend(els.prMedianTrend, {
    current: pr.medianMergeMs,
    previous: hasPrevious && prPrev ? prPrev.medianMergeMs : null,
    hasPrevious,
    mode: "percent",
    good: "down",
    previousText: prPrev ? formatDuration(prPrev.medianMergeMs) || "–" : "–",
  });
  els.prMeter.style.width = `${pr.mergeRate === null ? 0 : pr.mergeRate}%`;
  els.prCaption.textContent =
    pr.opened === 0
      ? "keine geöffneten PRs im Zeitraum"
      : `${nf.format(pr.resolved)} von ${nf.format(pr.opened)} geöffneten PRs gemergt${
          pr.pairs ? ` · ${plural(pr.pairs, "Paar", "Paare")} mit Zeitmessung` : ""
        }`;
  els.prExtra.textContent = pr.pairs
    ? `Ø ${formatDuration(pr.avgMergeMs)} · P90 ${formatDuration(
        pr.p90MergeMs
      )} · Schnellster ${formatDuration(pr.fastestMergeMs)}`
    : "noch keine Paare mit Zeitmessung";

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

function renderMerges(repoEvents, bounds) {
  const merges = mergedPullRequests(repoEvents, bounds);
  if (merges.length === 0) {
    els.mergesCaption.textContent = "";
    els.merges.innerHTML = `<p class="muted merges-empty">Keine Merges im Zeitraum.</p>`;
    return;
  }
  els.mergesCaption.textContent =
    merges.length <= MAX_MERGES
      ? plural(merges.length, "Merge", "Merges")
      : `${MAX_MERGES} von ${plural(merges.length, "Merge", "Merges")}`;

  els.merges.innerHTML = merges
    .slice(0, MAX_MERGES)
    .map((merge) => {
      const url = safeUrl(merge.url);
      const tag = url ? "a" : "div";
      const attrs = url ? ` href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"` : "";
      const duration =
        merge.durationMs === null
          ? `<span class="merge-duration is-missing" title="Öffnen-Event nicht erfasst">–</span>`
          : `<span class="merge-duration" title="Zeit von Öffnen bis Merge">${escapeHtml(
              formatDuration(merge.durationMs)
            )}</span>`;
      return `
        <${tag} class="merge-row"${attrs}>
          <span class="merge-num">#${merge.number}</span>
          <span class="merge-main">
            <span class="merge-title">${escapeHtml(merge.title)}</span>
            <span class="merge-meta">
              <span class="chip">${escapeHtml(shortRepo(merge.repo))}</span>
              <span title="${escapeHtml(formatAbsolute(merge.mergedAt))}">${escapeHtml(
                relativeTime(merge.mergedAt)
              )}</span>
            </span>
          </span>
          ${duration}
        </${tag}>`;
    })
    .join("");
}

function renderHeatmap(events) {
  const heat = activityHeatmap(events);
  if (heat.total === 0) {
    els.heatmap.innerHTML = `<p class="muted heat-empty">Keine Events im Zeitraum.</p>`;
    els.heatmap.setAttribute("aria-label", "Keine Aktivität im Zeitraum");
    els.heatSummary.textContent = "";
    return;
  }

  let html = `<div class="heat-corner" aria-hidden="true"></div>`;
  html += heat.slotLabels
    .map((hour) => `<div class="heat-col-label" aria-hidden="true">${hour}</div>`)
    .join("");
  for (const row of heat.rows) {
    html += `<div class="heat-row-label" aria-hidden="true">${row.label}</div>`;
    for (const cell of row.cells) {
      const level =
        cell.count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((cell.count / heat.max) * 4)));
      const label = `${row.label}, ${cell.label} Uhr: ${plural(cell.count, "Event", "Events")}`;
      html += `<div class="heat-cell level-${level}" title="${escapeHtml(label)}"></div>`;
    }
  }
  els.heatmap.innerHTML = html;
  els.heatmap.setAttribute(
    "aria-label",
    `Aktivität nach Wochentag und Tageszeit. Aktivstes Zeitfenster: ${heat.peak.label} mit ${heat.peak.count} Events.`
  );
  els.heatSummary.textContent = `Aktivstes Zeitfenster: ${heat.peak.label} · ${plural(
    heat.peak.count,
    "Event",
    "Events"
  )} · ${heat.activeWeekdays} von 7 Wochentagen aktiv`;
}

function renderCi({ ci, scope }) {
  els.ciCaption.textContent = ci.runs
    ? `${plural(ci.runs, "Lauf", "Läufe")} · ${plural(ci.deployRuns, "Deploy", "Deploys")}`
    : "keine Läufe";

  if (ci.runs === 0) {
    els.ciSummary.innerHTML = `<p class="muted ci-empty">Keine CI- oder Deploy-Läufe im Zeitraum.</p>`;
    els.workflows.innerHTML = "";
    return;
  }

  const rate = ci.successRate === null ? "–" : `${ci.successRate} %`;
  const median = ci.medianDurationMs === null ? "–" : formatDuration(ci.medianDurationMs);
  els.ciSummary.innerHTML = `
    <div class="ci-stat">
      <span>Läufe</span>
      <strong>${nf.format(ci.runs)}</strong>
      <small>${nf.format(ci.ok)} ok · ${nf.format(ci.failed)} Fehler</small>
    </div>
    <div class="ci-stat">
      <span>Erfolgsquote</span>
      <strong>${rate}</strong>
      <small>${ci.failed ? plural(ci.failed, "Fehlschlag", "Fehlschläge") : "alles grün"}</small>
    </div>
    <div class="ci-stat">
      <span>Median-Dauer</span>
      <strong>${median}</strong>
      <small>pro Lauf</small>
    </div>
    <div class="ci-stat">
      <span>Deploys</span>
      <strong>${nf.format(ci.deployRuns)}</strong>
      <small>${
        ci.deployFailed
          ? `${nf.format(ci.deployFailed)} fehlgeschlagen`
          : ci.deployRuns
            ? "alle erfolgreich"
            : "keine"
      }</small>
    </div>`;

  const workflows = ciWorkflows(scope).slice(0, 6);
  els.workflows.innerHTML = workflows
    .map((workflow) => {
      const rateText = workflow.successRate === null ? "–" : `${workflow.successRate} %`;
      const meta = [
        plural(workflow.runs, "Lauf", "Läufe"),
        rateText,
        workflow.medianDurationMs !== null
          ? `Median ${formatDuration(workflow.medianDurationMs)}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const failedClass = workflow.failed ? " has-failures" : "";
      return `<div class="workflow-row${failedClass}" title="${escapeHtml(
        `${workflow.name}: ${workflow.ok} ok, ${workflow.failed} fehlgeschlagen`
      )}">
        <span class="workflow-name">${escapeHtml(workflow.name)}</span>
        <span class="workflow-meta">${escapeHtml(meta)}</span>
      </div>`;
    })
    .join("");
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

/* ------------------------------------------------------------------ */
/* Rendering: Timeline                                                 */
/* ------------------------------------------------------------------ */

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

function renderKindChips(counts) {
  els.kindChips.innerHTML = KINDS.map((kind) => {
    const active = state.kind === kind.id;
    return `<button type="button" class="kind-chip${active ? " is-active" : ""}" data-kind="${
      kind.id
    }" aria-pressed="${active}">${escapeHtml(kind.label)}<span class="kind-count">${nf.format(
      counts[kind.id] ?? 0
    )}</span></button>`;
  }).join("");
}

function renderTimeline(scope) {
  const base = filterEvents(scope, {
    source: state.source,
    status: state.status,
    query: state.query,
  });
  renderKindChips(kindCounts(base));
  const events = filterEvents(base, { kind: state.kind });

  const filtered =
    state.kind !== "all" ||
    state.source !== "all" ||
    state.status !== "all" ||
    state.query.trim() !== "";
  els.filterReset.hidden = !filtered;

  els.timelineCount.textContent =
    events.length === scope.length
      ? plural(events.length, "Event", "Events")
      : `${nf.format(events.length)} von ${nf.format(scope.length)} Events`;

  const groups = groupEventsByDay(events);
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
  const now = new Date();
  const bounds = rangeBounds(state.range, now);
  const hasPrevious = Boolean(bounds.previous);
  const repoEvents = filterEvents(state.events, { repo: state.repo });
  const scope = filterEvents(state.events, {
    repo: state.repo,
    since: bounds.since,
    until: bounds.until,
  });
  const previous = hasPrevious
    ? filterEvents(state.events, {
        repo: state.repo,
        since: bounds.previous.since,
        until: bounds.previous.until,
      })
    : null;

  const pr = prInsights(repoEvents, bounds);
  const prPrev = hasPrevious ? prInsights(repoEvents, bounds.previous) : null;
  const issues = issueInsights(repoEvents, bounds);
  const ci = ciInsights(scope);
  const ciPrev = previous ? ciInsights(previous) : null;

  renderKpis({ scope, previous, pr, prPrev, ci, ciPrev, hasPrevious });
  renderChart(scope);
  renderFlow({ pr, prPrev, issues, hasPrevious });
  renderMerges(repoEvents, bounds);
  renderHeatmap(scope);
  renderCi({ ci, scope });
  renderBreakdown(scope);
  renderRepos(scope);
  renderTimeline(scope);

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
/* Daten laden (alle Events, alle Seiten)                              */
/* ------------------------------------------------------------------ */

async function fetchAllEvents() {
  const all = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("events")
      .select("id,external_id,occurred_at,source,type,repo,title,status,duration_ms,url,meta")
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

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
  try {
    const data = await fetchAllEvents();
    if (token !== loadToken) return;
    state.events = data;
    state.loaded = true;
    renderRepoOptions();
    render();
  } catch (error) {
    if (token !== loadToken) return;
    els.updatedAt.textContent = "Laden fehlgeschlagen";
    els.timelineCount.textContent = "Laden fehlgeschlagen";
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
  button.addEventListener("click", () => {
    document.querySelectorAll(".segmented button").forEach((other) => {
      const active = other === button;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-pressed", String(active));
    });
    state.range = button.dataset.range;
    render();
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

els.kindChips.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-kind]");
  if (!button) return;
  state.kind = button.dataset.kind;
  render();
});

function resetTimelineFilters() {
  state.kind = "all";
  state.source = "all";
  state.status = "all";
  state.query = "";
  els.searchFilter.value = "";
  els.sourceFilter.value = "all";
  els.statusFilter.value = "all";
  clearTimeout(searchTimer);
  render();
}

els.filterReset.addEventListener("click", resetTimelineFilters);

els.repos.addEventListener("click", (event) => {
  const row = event.target.closest(".repo-row");
  if (!row) return;
  const repo = row.dataset.repo;
  state.repo = state.repo === repo ? "all" : repo;
  els.repoFilter.value = state.repo;
  render();
});

document.querySelectorAll(".kpi-action").forEach((card) => {
  card.addEventListener("click", () => {
    const kind = card.dataset.kind;
    state.kind = state.kind === kind ? "all" : kind;
    render();
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    els.timelinePanel.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  });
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
