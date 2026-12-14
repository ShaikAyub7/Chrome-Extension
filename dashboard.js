import { chartScale } from "./components/chart-scale.js";
import { focusProgress } from "./components/focus-progress.js";
import { logoUrl, handleIconError } from "./components/site-icons.js";
import {
  applyAppearance,
  computeMilestones,
  domainMatches,
  getEffectiveLabel,
  normalizeDomain,
} from "./components/smart-labels.js";

let weekChart = null;
let hourlyChart = null;
let chartDays = 7;

document.addEventListener("error", handleIconError, true);

let audioCtx = null;
let soundNode = null;
let gainNode = null;

function setSound(mode) {
  if (soundNode) {
    try {
      soundNode.stop();
    } catch {}
    soundNode.disconnect();
    soundNode = null;
  }
  if (gainNode) {
    gainNode.disconnect();
    gainNode = null;
  }

  const statusEl = document.getElementById("soundStatus");
  if (mode === "off") {
    if (statusEl) statusEl.textContent = "Offline ambient audio";
    return;
  }

  if (!audioCtx)
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();

  const bufferSize = audioCtx.sampleRate * 3;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const out = buffer.getChannelData(0);

  if (mode === "brown") {
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      out[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = out[i];
      out[i] *= 2.8;
    }
    if (statusEl) statusEl.textContent = "Playing warm brown noise";
  } else {

    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
      b6 = white * 0.115926;
    }
    if (statusEl) statusEl.textContent = "Playing soft rain ambience";
  }

  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const filter = audioCtx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = mode === "brown" ? 380 : 1400;

  gainNode = audioCtx.createGain();
  gainNode.gain.value = 0.28;

  src.connect(filter);
  filter.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  src.start(0);
  soundNode = src;
}

document.querySelectorAll(".sound-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".sound-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    setSound(btn.dataset.sound);
    document.getElementById("soundLabel").textContent =
      btn.dataset.sound === "off" ? "Focus sounds" : btn.textContent;
  });
});

function fmtMsShort(ms) {
  if (ms > 0 && ms < 60000) return Math.floor(ms / 1000) + "s";
  const m = Math.floor(ms / 60000) % 60;
  const h = Math.floor(ms / 3600000);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function formatHourLabel(h) {
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function getLastNDayKeys(n) {
  return Array.from({ length: n }, (_, i) =>
    dayjs().subtract(i, "day").format("ddd MMM DD YYYY"),
  );
}

function dayTotal(dayData, ignored) {
  return Object.entries(dayData || {})
    .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
    .reduce((s, [, v]) => s + (v.runtime || 0), 0);
}

function computeStreak(days, data, ignored, limitMs) {
  let streak = 0;
  for (let i = 0; i < days.length; i++) {
    const t = dayTotal(data[days[i]], ignored);
    if (t > 0 && t <= limitMs) streak++;
    else if (t > limitMs) break;
    else if (i > 0) break;
  }
  return streak;
}

const tabs = [...document.querySelectorAll('[role="tab"]')];
const query = document.getElementById("domainQuery");
const category = document.getElementById("siteCategory");
let siteDays = 1;
let siteRows = [];
let activePage;

function showPage(page, navigate = false) {
  const selected = tabs.find((tab) => tab.id === "tab-" + page) || tabs[0];
  activePage = selected.id.slice(4);
  tabs.forEach((tab) => {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  });
  if (navigate || document.activeElement.matches('[role="tab"]')) {
    selected.focus({ preventScroll: true });
  }
  document.title = selected.textContent.trim() + " · Tab Time Tracker";
  if (navigate) {
    if (location.hash !== "#" + activePage) history.pushState(null, "", "#" + activePage);
    window.scrollTo(0, 0);
    renderDashboard();
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => showPage(tab.id.slice(4), true));
  tab.addEventListener("keydown", (event) => {
    const target = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    tabs[target].click();
  });
});
window.addEventListener("hashchange", () => {
  showPage(location.hash.slice(1));
  renderDashboard();
});
showPage(location.hash.slice(1));
document.getElementById("viewSites").addEventListener("click", () => {
  query.value = "";
  category.value = "all";
  setSiteDays(1);
  showPage("sites", true);
});

function setSiteDays(days) {
  siteDays = days;
  document.querySelectorAll("[data-range]").forEach((button) => {
    const active = Number(button.dataset.range) === days;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

document.querySelectorAll("[data-range]").forEach((button) => {
  button.addEventListener("click", () => {
    setSiteDays(Number(button.dataset.range));
    renderDashboard();
  });
});
query.addEventListener("input", filterSites);
category.addEventListener("change", filterSites);

document.getElementById("dashThemeBtn")?.addEventListener("click", () => {
  chrome.storage.local.get(
    ["theme", "accentColor"],
    ({ theme, accentColor }) => {
      const isCurrentlyDark =
        document.documentElement.getAttribute("data-theme") === "dark";
      const next = isCurrentlyDark ? "light" : "dark";
      applyAppearance(next, accentColor || "indigo");
      chrome.storage.local.set({ theme: next }, renderDashboard);
    },
  );
});

document.querySelectorAll(".period-btn[data-days]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".period-btn[data-days]").forEach((item) => {
      item.classList.toggle("active", item === btn);
      item.setAttribute("aria-pressed", String(item === btn));
    });
    chartDays = parseInt(btn.dataset.days, 10);
    renderDashboard();
  });
});

async function refreshLiveStatus() {
  const txt = document.getElementById("dashLiveText");
  if (!txt) return;
  const { trackingPaused } = await chrome.storage.local.get("trackingPaused");
  if (trackingPaused) {
    txt.textContent = "Tracking paused";
    return;
  }
  try {
    const res = await chrome.storage.session.get("trackingState");
    const dom = res?.trackingState?.activeDomain;
    txt.textContent = dom
      ? `Tracking ${normalizeDomain(dom)}`
      : "Tracking active";
  } catch {
    txt.textContent = "Tracking active";
  }
}

function renderDashboard() {
  document.getElementById("dashDate").textContent =
    dayjs().format("dddd, MMM D YYYY");

  const todayKey = dayjs().format("ddd MMM DD YYYY");
  const periodKeys = getLastNDayKeys(chartDays).reverse();
  const week = getLastNDayKeys(8).reverse();
  const month = getLastNDayKeys(35).reverse();
  const streakDays = getLastNDayKeys(35);

  chrome.storage.local.get(
    [
      ...new Set([todayKey, ...periodKeys, ...week, ...month, ...streakDays]),
    ].concat([
      "ignoreList",
      "dailyLimitHours",
      "theme",
      "accentColor",
      "siteLabels",
      "autoCategorize",
      "hourlyUsage",
      "pomoStats",
      "focusGoal",
    ]),
    (data) => {
      const isDark = applyAppearance(
        data.theme || "light",
        data.accentColor || "indigo",
      );
      const themeBtn = document.getElementById("dashThemeBtn");
      if (themeBtn) {
        themeBtn.innerHTML = isDark
          ? '<i aria-hidden="true" class="lucide-icon lucide-sun"></i>'
          : '<i aria-hidden="true" class="lucide-icon lucide-moon"></i>';
      }

      const ignored = data.ignoreList || [];
      const limitHours = data.dailyLimitHours || 6;
      const limitMs = limitHours * 3600000;
      const userLabels = data.siteLabels || {};
      const autoCat = data.autoCategorize !== false;

      if (activePage === "sites") {
        const totals = new Map();
        for (const key of month.slice(-siteDays)) {
          for (const [domain, entry] of Object.entries(data[key] || {})) {
            if (ignored.some((ig) => domainMatches(domain, ig))) continue;
            const row = totals.get(domain) || { runtime: 0, sessions: 0 };
            row.runtime += entry.runtime || 0;
            row.sessions += entry.sessions || 1;
            totals.set(domain, row);
          }
        }
        siteRows = makeSiteRows([...totals].sort((a, b) => b[1].runtime - a[1].runtime), userLabels, autoCat);
        filterSites();
        return;
      }

      const todayData = data[todayKey] || {};
      const filtered = Object.fromEntries(
        Object.entries(todayData).filter(
          ([d]) => !ignored.some((ig) => domainMatches(d, ig)),
        ),
      );
      const sites = Object.entries(filtered).sort(
        (a, b) => (b[1].runtime || 0) - (a[1].runtime || 0),
      );
      const total = sites.reduce((s, [, v]) => s + (v.runtime || 0), 0);
      const streak = computeStreak(streakDays, data, ignored, limitMs);

      const prodScore = renderKPIs(
        sites,
        total,
        data,
        todayKey,
        userLabels,
        autoCat,
      );
      if (activePage === "overview") {
        renderRing(total, limitMs, limitHours);
        renderInsight(total, week, data, ignored);
        renderStreak(streak);
        renderHourlyChart(data.hourlyUsage?.[todayKey] || {});
        const top = makeSiteRows(sites.slice(0, 5), userLabels, autoCat);
        renderSiteList(document.getElementById("topSites"), top, total, "No sites tracked today yet.");
        return;
      }

      renderWeekChart(periodKeys, data, ignored);
      renderHeatmap(month, data, ignored);

      const trackedDays = month.filter(
        (k) => dayTotal(data[k], ignored) > 0,
      ).length;
      const milestones = computeMilestones({
        streak,
        totalPomo: data.pomoStats?.totalCompleted || 0,
        prodScore,
        trackedDays,
        todayMs: total,
        limitMs,
      });
      renderMilestones(milestones);
    },
  );
}

function renderRing(total, limitMs, limitHours) {
  const progress = total / limitMs * 100;
  const remaining = document.getElementById("remainingTime");
  remaining.textContent = fmtMsShort(Math.abs(limitMs - total)) +
    (total > limitMs ? " over limit" : " remaining");
  remaining.classList.toggle("red", total > limitMs);
  const arc = document.getElementById("limitArc");
  arc.setAttribute("stroke-dasharray", Math.min(100, progress) + " 100");
  arc.setAttribute("stroke", progress >= 100 ? "var(--danger)" : "var(--accent)");
  document.getElementById("heroTime").textContent = fmtMsShort(total);
  const percent = progress > 0 && progress < 1 ? "<1" : Math.round(progress);
  document.getElementById("heroSub").textContent = percent + "% of " + limitHours + "h limit";
}

function renderInsight(total, week, data, ignored) {
  const priorDays = week.slice(0, -1);
  const priorTotals = priorDays.map((k) => dayTotal(data[k], ignored));
  const validPrior = priorTotals.filter((t) => t > 0);
  const el = document.getElementById("dashInsight");
  if (!validPrior.length) {
    el.textContent = "Building your 7-day baseline…";
    el.style.color = "var(--text-muted)";
    return;
  }
  const avg = validPrior.reduce((s, t) => s + t, 0) / validPrior.length;
  const diff = Math.round(((total - avg) / avg) * 100);
  if (diff <= -5) {
    el.textContent = `↓ ${Math.abs(diff)}% below your 7-day average`;
    el.style.color = "var(--success)";
  } else if (diff >= 5) {
    el.textContent = `↑ ${diff}% above your 7-day average`;
    el.style.color = "var(--danger)";
  } else {
    el.textContent = "Right on your 7-day average";
    el.style.color = "var(--text-muted)";
  }
}

function renderStreak(streak) {
  const el = document.getElementById("dashStreak");
  el.innerHTML = streak
    ? `<i aria-hidden="true" class="lucide-icon lucide-flame"></i> ${streak === 35 ? "35+" : streak}-day streak`
    : "No active streak yet";
}

function renderKPIs(sites, total, data, todayKey, userLabels, autoCat) {
  const times = { productive: 0, neutral: 0, distracting: 0 };
  let visits = 0;
  sites.forEach(([dom, v]) => {
    const category = getEffectiveLabel(dom, userLabels, autoCat);
    times[category] += v.runtime || 0;
    visits += v.sessions || 1;
  });
  const prodMs = times.productive;
  document.getElementById("dashSiteCount").textContent = sites.length;
  document.getElementById("dashVisits").textContent = visits + (visits === 1 ? " visit" : " visits");
  document.getElementById("dashProdSub").textContent = fmtMsShort(prodMs) + " productive";
  const track = document.getElementById("categoryTrack");
  const labels = document.getElementById("categoryTimes");
  track.replaceChildren();
  labels.replaceChildren();
  for (const [name, time] of Object.entries(times)) {
    const segment = document.createElement("span");
    segment.className = name;
    segment.style.width = (total ? time / total * 100 : 0) + "%";
    track.append(segment);
    const label = document.createElement("div");
    label.className = name;
    label.textContent = name;
    const duration = document.createElement("strong");
    duration.textContent = fmtMsShort(time);
    label.append(duration);
    labels.append(label);
  }
  const prodScore = total > 0 ? Math.round((prodMs / total) * 100) : 0;
  document.getElementById("dashProdScore").textContent =
    total > 0 ? `${prodScore}%` : "—";

  const pomo = data.pomoStats;
  const pomoToday = pomo?.dateKey === todayKey ? pomo.completedToday || 0 : 0;
  const pomoMins = pomo?.dateKey === todayKey ? pomo.focusMinutesToday || 0 : 0;
  document.getElementById("dashPomoCount").textContent = String(pomoToday);
  document.getElementById("dashPomoSub").textContent = focusProgress(pomo, todayKey, data.focusGoal) || (pomoMins
    ? `${fmtMsShort(pomoMins * 60000)} focused today`
    : "Completed today");

  const hu = data.hourlyUsage?.[todayKey] || {};
  const bestHour = Object.entries(hu).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1])[0];
  document.getElementById("hourPeak").textContent = bestHour
    ? fmtMsShort(bestHour[1]) + " at " + formatHourLabel(Number(bestHour[0])) : "";
  document.getElementById("dashPeakHour").textContent = bestHour
    ? formatHourLabel(parseInt(bestHour[0], 10))
    : "—";

  return prodScore;
}

function makeSiteRows(entries, labels, autoCat) {
  return entries.map(([domain, entry]) => ({
    domain,
    runtime: entry.runtime || 0,
    sessions: entry.sessions || 1,
    label: getEffectiveLabel(domain, labels, autoCat),
  }));
}

function filterSites() {
  const term = query.value.trim().toLowerCase();
  const matches = siteRows.filter((row) =>
    (category.value === "all" || category.value === row.label) &&
    row.domain.toLowerCase().includes(term));
  const total = matches.reduce((sum, row) => sum + row.runtime, 0);
  document.getElementById("siteSummary").textContent =
    matches.length + (matches.length === 1 ? " site · " : " sites · ") + fmtMsShort(total);
  renderSiteList(document.getElementById("dashSiteList"), matches, total,
    siteRows.length ? "No sites match these filters." : "No browsing recorded for this period.");
}

function renderSiteList(container, rows, total, emptyMessage) {
  if (!rows.length) {
    container.replaceChildren();
    const message = document.createElement("p");
    message.className = "dash-empty";
    message.textContent = emptyMessage;
    container.append(message);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const { domain, runtime, sessions, label } of rows) {
    const share = total ? runtime / total * 100 : 0;
    const row = document.createElement("div");
    row.className = "dash-site-row";
    row.innerHTML = `
      <img class="dash-site-logo" loading="lazy" alt="" />
      <span class="dash-site-domain"></span>
      <span class="site-category"><span class="cat-dot"></span></span>
      <span class="dash-site-sessions"></span>
      <span class="share-track"><span></span></span>
      <span class="dash-site-time"></span>`;
    row.querySelector("img").src = logoUrl(domain);
    const name = row.querySelector(".dash-site-domain");
    name.textContent = domain;
    name.title = domain;
    row.querySelector(".cat-dot").classList.add(label);
    row.querySelector(".site-category").append(label);
    row.querySelector(".dash-site-sessions").textContent = sessions + (sessions === 1 ? " visit" : " visits");
    row.querySelector(".share-track span").style.width = share + "%";
    const time = row.querySelector(".dash-site-time");
    time.textContent = fmtMsShort(runtime);
    const percent = document.createElement("small");
    percent.textContent = (share > 0 && share < 1 ? "<1" : Math.round(share)) + "%";
    time.append(percent);
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}

function renderWeekChart(keys, data, ignored) {
  const ctx = document.getElementById("weekChart")?.getContext("2d");
  if (!ctx) return;
  if (weekChart) weekChart.destroy();
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#5b4bf0";
  const mutedBar = accent + "70";
  const tickCol = styles.getPropertyValue("--text-muted").trim() || "#71717a";
  const gridCol = styles.getPropertyValue("--border").trim() || "#e5e8f0";

  const totals = keys.map((k) => dayTotal(data[k], ignored));
  const { divisor, unit } = chartScale(totals);
  const sum = totals.reduce((n, value) => n + value, 0);
  document.getElementById("periodSummary").textContent =
    fmtMsShort(sum) + " total  ·  " + fmtMsShort(sum / keys.length) + " daily average";
  weekChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: keys.map((k) =>
        dayjs(k, "ddd MMM DD YYYY").format(keys.length > 10 ? "MMM D" : "ddd"),
      ),
      datasets: [
        {
          data: totals.map((ms) => ms / divisor),
          backgroundColor: totals.map((_, i) =>
            i === totals.length - 1 ? accent : mutedBar,
          ),
          borderRadius: 6,
          maxBarThickness: 44,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (item) => fmtMsShort(totals[item.dataIndex]) } },
      },
      scales: {
        x: {
          ticks: { color: tickCol, maxTicksLimit: 10 },
          grid: { display: false },
        },
        y: {
          suggestedMax: 1,
          ticks: { color: tickCol, maxTicksLimit: 5, callback: (v) => v + unit },
          grid: { color: gridCol },
        },
      },
    },
  });
}

function renderHourlyChart(hourlyDay) {
  const ctx = document.getElementById("dashHourlyChart")?.getContext("2d");
  if (!ctx) return;
  if (hourlyChart) hourlyChart.destroy();
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#5b4bf0";
  const tickCol = styles.getPropertyValue("--text-muted").trim() || "#71717a";
  const gridCol = styles.getPropertyValue("--border").trim() || "#e5e8f0";

  const buckets = Array.from({ length: 24 }, (_, h) => {
    const key = String(h).padStart(2, "0");
    return hourlyDay[key] ?? hourlyDay[h] ?? 0;
  });
  const { divisor, unit } = chartScale(buckets);

  const fill = ctx.createLinearGradient(0, 0, 0, 155);
  fill.addColorStop(0, accent + "70");
  fill.addColorStop(1, accent + "04");
  hourlyChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: buckets.map((_, h) => (h % 4 === 0 ? formatHourLabel(h) : "")),
      datasets: [{
        data: buckets.map((ms) => ms / divisor), pointRadius: 0, pointHoverRadius: 4,
        backgroundColor: fill, fill: true, borderColor: accent,
        borderWidth: 2.5, cubicInterpolationMode: "monotone",
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => formatHourLabel(items[0].dataIndex),
            label: (t) => fmtMsShort(buckets[t.dataIndex]),
          },
        },
      },
      scales: {
        x: {
          ticks: { color: tickCol, autoSkip: false, maxRotation: 0, font: { size: 10 } },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          suggestedMax: 1,
          ticks: { color: tickCol, maxTicksLimit: 6, callback: (v) => v + unit },
          grid: { color: gridCol },
        },
      },
    },
  });
}

function renderHeatmap(month, data, ignored) {
  const grid = document.getElementById("dashHeatmap");
  const totals = month.map((k) => dayTotal(data[k], ignored));
  const max = Math.max(...totals, 1);
  document.getElementById("activeCount").textContent = totals.filter(Boolean).length + " active days";
  document.getElementById("weekdayLabels").innerHTML = month.slice(0, 7)
    .map((key) => "<span>" + dayjs(key).format("ddd") + "</span>").join("");
  grid.innerHTML = month
    .map((k, i) => {
      const ms = totals[i];
      const lv =
        ms === 0
          ? 0
          : ms < max * 0.25
            ? 1
            : ms < max * 0.5
              ? 2
              : ms < max * 0.75
                ? 3
                : 4;
      const tip = `${dayjs(k, "ddd MMM DD YYYY").format("MMM D")}: ${fmtMsShort(ms)}`;
      return `<div class="heatmap-cell s${lv}" data-tip="${tip}" title="${tip}">${dayjs(k).format("D")}</div>`;
    })
    .join("");
}

function renderMilestones(items) {
  document.getElementById("milestoneCount").textContent =
    items.filter((m) => m.earned).length + " of " + items.length + " earned";
  const el = document.getElementById("dashMilestones");
  if (!el) return;
  el.innerHTML = items
    .map(
      (m) => `
    <div class="milestone-chip ${m.earned ? "earned" : ""}" title="${m.desc}">
      <i aria-hidden="true" class="lucide-icon ${m.icon}"></i>
      <span class="milestone-title">${m.title}<small>${m.desc}</small></span>
    </div>`,
    )
    .join("");
}

function flushAndRefreshDash() {
  try {
    chrome.runtime.sendMessage({ type: "FLUSH_NOW" }, () => {
      void chrome.runtime.lastError;
      refreshLiveStatus();
      renderDashboard();
    });
  } catch {
    refreshLiveStatus();
    renderDashboard();
  }
}

flushAndRefreshDash();
setInterval(flushAndRefreshDash, 3000);
