import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./lib/config.js";
import {
  sinceFor,
  filterEvents,
  summarize,
  groupByDay,
  formatDuration,
  relativeTime,
  typeMeta,
  statusLabel,
} from "./lib/stats.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  realtime: { params: { eventsPerSecond: 5 } },
});

const state = {
  events: [],
  range: "7d",
  source: "all",
  status: "all",
  online: false,
};

const $ = (id) => document.getElementById(id);
const els = {
  kpiTotal: $("kpiTotal"),
  kpiTotalSub: $("kpiTotalSub"),
  kpiSuccess: $("kpiSuccess"),
  kpiSuccessSub: $("kpiSuccessSub"),
  kpiRepos: $("kpiRepos"),
  kpiLast: $("kpiLast"),
  kpiLastSub: $("kpiLastSub"),
  chart: $("chart"),
  chartRange: $("chartRange"),
  timeline: $("timeline"),
  empty: $("empty"),
  liveState: $("liveState"),
  liveText: $("liveText"),
  updatedAt: $("updatedAt"),
  refresh: $("refresh"),
  sourceFilter: $("sourceFilter"),
  statusFilter: $("statusFilter"),
  usageCaption: $("usageCaption"),
  uTokens: $("uTokens"),
  uTokensSub: $("uTokensSub"),
  uCache: $("uCache"),
  uTools: $("uTools"),
  uToolsSub: $("uToolsSub"),
  uSessions: $("uSessions"),
  uSessionsSub: $("uSessionsSub"),
  uCost: $("uCost"),
  uCostSub: $("uCostSub"),
  models: $("models"),
};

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
    since: sinceFor(state.range),
  });
}

function renderKpis(events) {
  const stats = summarize(events);
  els.kpiTotal.textContent = String(stats.total);
  els.kpiTotalSub.textContent =
    state.range === "24h" ? "letzte 24 Stunden" : state.range === "7d" ? "letzte 7 Tage" : "gesamt";

  if (stats.successRate === null) {
    els.kpiSuccess.textContent = "–";
    els.kpiSuccessSub.textContent = "keine bewerteten Events";
  } else {
    els.kpiSuccess.textContent = `${stats.successRate} %`;
    els.kpiSuccessSub.textContent = `${stats.ok} ok · ${stats.failed} fehlgeschlagen`;
  }

  els.kpiRepos.textContent = String(stats.repos);

  if (stats.lastEvent) {
    els.kpiLast.textContent = relativeTime(stats.lastEvent.occurred_at);
    els.kpiLastSub.textContent = stats.lastEvent.title;
  } else {
    els.kpiLast.textContent = "–";
    els.kpiLastSub.textContent = "noch nichts passiert";
  }
}

function renderChart(events) {
  const buckets = groupByDay(events, 7);
  const max = Math.max(1, ...buckets.map((bucket) => bucket.total));
  els.chartRange.textContent = "letzte 7 Tage";

  els.chart.innerHTML = buckets
    .map((bucket) => {
      const totalHeight = bucket.total === 0 ? 0 : Math.max(3, Math.round((bucket.total / max) * 100));
      const failedHeight = bucket.total === 0 ? 0 : Math.round((bucket.failed / bucket.total) * totalHeight);
      const okHeight = Math.max(0, totalHeight - failedHeight);
      return `
        <div class="bar" title="${bucket.key}: ${bucket.total} Events, ${bucket.failed} fehlgeschlagen">
          <div class="bar-track">
            ${failedHeight > 0 ? `<div class="bar-failed" style="height:${failedHeight}%"></div>` : ""}
            ${okHeight > 0 ? `<div class="bar-ok" style="height:${okHeight}%"></div>` : ""}
          </div>
          <span class="bar-label">${escapeHtml(bucket.label)}</span>
        </div>`;
    })
    .join("");
}

function renderTimeline(events) {
  const sorted = [...events].sort(
    (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
  );
  els.empty.hidden = sorted.length > 0;
  els.timeline.innerHTML = sorted
    .map((event) => {
      const meta = typeMeta(event.type);
      const url = safeUrl(event.url);
      const title = escapeHtml(event.title);
      const titleTag = url
        ? `<a class="event-title" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${title}</a>`
        : `<span class="event-title">${title}</span>`;
      const duration = formatDuration(event.duration_ms);
      const chips = [
        `<span class="chip">${escapeHtml(event.source)}</span>`,
        event.repo ? `<span class="chip">${escapeHtml(event.repo.split("/").pop())}</span>` : "",
        duration ? `<span class="chip">${escapeHtml(duration)}</span>` : "",
      ]
        .filter(Boolean)
        .join("");

      return `
        <li class="event status-${escapeHtml(event.status)}" data-source="${escapeHtml(event.source)}">
          <span class="event-icon" aria-hidden="true">${escapeHtml(meta.icon)}</span>
          <div>
            ${titleTag}
            <div class="event-meta">
              <span>${escapeHtml(meta.label)}</span>
              ${chips}
            </div>
          </div>
          <div class="event-side">
            <span>${escapeHtml(relativeTime(event.occurred_at))}</span>
            <span class="status-dot" title="${escapeHtml(statusLabel(event.status))}"></span>
          </div>
        </li>`;
    })
    .join("");
}

const nf = new Intl.NumberFormat("de-DE");
const compactFmt = new Intl.NumberFormat("de-DE", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const moneyFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD" });

function renderUsage(row) {
  if (!row) {
    els.usageCaption.textContent = "noch keine Messung";
    return;
  }

  const input = Number(row.input_tokens) || 0;
  const output = Number(row.output_tokens) || 0;
  const cache = Number(row.cache_read_tokens) || 0;
  const calls = Number(row.tool_calls) || 0;
  const failed = Number(row.tool_failed) || 0;
  const cost = Number(row.cost_usd) || 0;
  const rate = calls > 0 ? Math.round(((calls - failed) / calls) * 100) : null;

  els.uTokens.textContent = compactFmt.format(input + output);
  els.uTokensSub.textContent = `${compactFmt.format(input)} in · ${compactFmt.format(output)} out`;
  els.uCache.textContent = compactFmt.format(cache);
  els.uTools.textContent = rate === null ? "–" : `${rate} %`;
  els.uToolsSub.textContent = `${nf.format(calls)} Aufrufe · ${nf.format(failed)} Fehler`;
  els.uSessions.textContent = nf.format(Number(row.sessions) || 0);
  els.uSessionsSub.textContent = `${nf.format(Number(row.steps) || 0)} Steps · ${nf.format(
    Number(row.prompts) || 0
  )} Prompts`;
  els.uCost.textContent = moneyFmt.format(cost);
  els.uCostSub.textContent = cost === 0 ? "Plan / keine Kosten" : "USD";
  els.usageCaption.textContent = `Snapshot ${relativeTime(row.captured_at)}`;

  const models = Array.isArray(row.models) ? row.models.slice(0, 4) : [];
  els.models.innerHTML = models
    .map((entry) => {
      const provider = escapeHtml(entry.model?.providerID ?? "?");
      const id = escapeHtml(entry.model?.id ?? "?");
      const variant =
        entry.model?.variant && entry.model.variant !== "default"
          ? ` · ${escapeHtml(entry.model.variant)}`
          : "";
      return `<span class="model-chip"><b>${provider}/${id}${variant}</b> ${nf.format(
        Number(entry.steps) || 0
      )} Steps</span>`;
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

function render() {
  const events = visibleEvents();
  renderKpis(events);
  renderChart(events);
  renderTimeline(events);
  els.updatedAt.textContent = `aktualisiert ${new Date().toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

async function loadEvents() {
  const since = sinceFor(state.range);
  let query = supabase
    .from("events")
    .select("id,external_id,occurred_at,source,type,repo,title,status,duration_ms,url,meta")
    .order("occurred_at", { ascending: false })
    .limit(300);

  if (since) query = query.gte("occurred_at", since.toISOString());

  const { data, error } = await query;
  if (error) {
    setLive(false, "Fehler beim Laden");
    console.error(error);
    return;
  }

  state.events = data ?? [];
  render();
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
        state.events = [event, ...state.events].slice(0, 300);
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

els.sourceFilter.addEventListener("change", () => {
  state.source = els.sourceFilter.value;
  render();
});

els.statusFilter.addEventListener("change", () => {
  state.status = els.statusFilter.value;
  render();
});

els.refresh.addEventListener("click", () => {
  loadEvents();
  loadUsage();
});

setLive(false, "verbinde …");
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
