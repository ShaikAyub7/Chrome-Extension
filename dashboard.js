// ═══════════════════════════════════════════════════════════════════════════
// dashboard.js — Full-page Command Center (v5.0)
// ═══════════════════════════════════════════════════════════════════════════

import {
  applyAppearance,
  computeMilestones,
  domainMatches,
  getEffectiveLabel,
  normalizeDomain,
} from "./components/smart-labels.js";

const COLORS = [
  "#5b4bf0",
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#fb923c",
  "#f472b6",
  "#a3e635",
  "#2dd4bf",
];

const RING_R = 78;
const RING_CIRC = 2 * Math.PI * RING_R;

let weekChart = null;
let hourlyChart = null;
let chartDays = 7;

// ─── Favicon letter-tile fallback ────────────────────────────────────────────
function letterTile(d) {
  const letter = (d.replace(/^www\./, "")[0] || "?").toUpperCase();
  let h = 0;
  for (const c of d) h = (h * 31 + c.charCodeAt(0)) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="hsl(${h},38%,42%)"/><text x="16" y="21.5" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="16" font-weight="700" fill="#fff">${letter}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.fb) return;
    if (!img.src.includes("google.com/s2/favicons")) return;
    img.dataset.fb = "1";
    img.src = letterTile(new URL(img.src).searchParams.get("domain") || "?");
  },
  true,
);

// ─── Web Audio Ambient Soundscape (100% offline, zero external files) ────────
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
    // Filtered rain-like pink/soft noise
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
  });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmtMsShort(ms) {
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

// ─── Wiring ──────────────────────────────────────────────────────────────────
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
    document
      .querySelectorAll(".period-btn[data-days]")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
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
  const week = getLastNDayKeys(7).reverse();
  const month = getLastNDayKeys(35).reverse();
  const streakDays = getLastNDayKeys(30);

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

      renderRing(sites, total, limitMs, limitHours);
      renderInsight(total, week, data, ignored);
      const streak = computeStreak(streakDays, data, ignored, limitMs);
      renderStreak(streak);
      const prodScore = renderKPIs(
        sites,
        total,
        data,
        todayKey,
        userLabels,
        autoCat,
      );
      renderSiteList(sites, total, userLabels, autoCat);
      renderWeekChart(periodKeys, data, ignored);
      renderHourlyChart(data.hourlyUsage?.[todayKey] || {});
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

function renderRing(sites, total, limitMs, limitHours) {
  const g = document.getElementById("heroRingArcs");
  g.innerHTML = "";
  let offset = 0;
  const top = sites.slice(0, 6);
  top.forEach(([, v], i) => {
    const frac = limitMs > 0 ? Math.min((v.runtime || 0) / limitMs, 1) : 0;
    const len = frac * RING_CIRC;
    if (len <= 0) return;
    const circle = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "circle",
    );
    circle.setAttribute("cx", "94");
    circle.setAttribute("cy", "94");
    circle.setAttribute("r", String(RING_R));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", COLORS[i % COLORS.length]);
    circle.setAttribute("stroke-width", "15");
    circle.setAttribute("stroke-dasharray", `${len} ${RING_CIRC - len}`);
    circle.setAttribute("stroke-dashoffset", String(-offset));
    circle.setAttribute("transform", "rotate(-90 94 94)");
    if (i === top.length - 1 || i === 5)
      circle.setAttribute("stroke-linecap", "round");
    g.appendChild(circle);
    offset += len;
  });

  document.getElementById("heroTime").textContent = fmtMsShort(total);
  const pct = limitMs > 0 ? Math.round((total / limitMs) * 100) : 0;
  document.getElementById("heroSub").textContent =
    `${pct}% of ${limitHours}h limit`;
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
    ? `<i aria-hidden="true" class="lucide-icon lucide-flame"></i> ${streak} day streak`
    : "No active streak yet";
}

function renderKPIs(sites, total, data, todayKey, userLabels, autoCat) {
  let prodMs = 0;
  sites.forEach(([dom, v]) => {
    if (getEffectiveLabel(dom, userLabels, autoCat) === "productive") {
      prodMs += v.runtime || 0;
    }
  });
  const prodScore = total > 0 ? Math.round((prodMs / total) * 100) : 0;
  document.getElementById("dashProdScore").textContent =
    total > 0 ? `${prodScore}%` : "—";

  const pomo = data.pomoStats;
  const pomoToday = pomo?.dateKey === todayKey ? pomo.completedToday || 0 : 0;
  const pomoMins = pomo?.dateKey === todayKey ? pomo.focusMinutesToday || 0 : 0;
  document.getElementById("dashPomoCount").textContent = String(pomoToday);
  document.getElementById("dashPomoSub").textContent = pomoMins
    ? `${pomoMins}m focused today`
    : "Completed today";

  const hu = data.hourlyUsage?.[todayKey] || {};
  const bestHour = Object.entries(hu).sort((a, b) => b[1] - a[1])[0];
  document.getElementById("dashPeakHour").textContent = bestHour
    ? formatHourLabel(parseInt(bestHour[0], 10))
    : "—";

  return prodScore;
}

function renderSiteList(sites, total, userLabels, autoCat) {
  const c = document.getElementById("dashSiteList");
  if (!sites.length) {
    c.innerHTML = `<p class="dash-empty">No sites tracked today yet.</p>`;
    return;
  }
  c.innerHTML = sites
    .slice(0, 8)
    .map(([dom, v], i) => {
      const cat = getEffectiveLabel(dom, userLabels, autoCat);
      const share =
        total > 0 ? Math.round(((v.runtime || 0) / total) * 100) : 0;
      const sessions = v.sessions || 1;
      return `
      <div class="dash-site-row">
        <span class="dash-site-dot" style="background:${COLORS[i % COLORS.length]}"></span>
        <img class="dash-site-logo" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(dom)}&sz=64" alt="" />
        <span class="cat-dot ${cat}" title="${cat}"></span>
        <span class="dash-site-domain">${dom}</span>
        <span class="dash-site-sessions">${sessions}×</span>
        <span class="dash-site-time">${fmtMsShort(v.runtime || 0)} <small style="color:var(--text-muted);font-weight:500">(${share}%)</small></span>
      </div>`;
    })
    .join("");
}

function renderWeekChart(keys, data, ignored) {
  const ctx = document.getElementById("weekChart")?.getContext("2d");
  if (!ctx) return;
  if (weekChart) weekChart.destroy();
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--accent").trim() || "#5b4bf0";
  const mutedBar =
    styles.getPropertyValue("--border-strong").trim() || "#cfd5e3";
  const tickCol = styles.getPropertyValue("--text-muted").trim() || "#71717a";
  const gridCol = styles.getPropertyValue("--border").trim() || "#e5e8f0";

  const totals = keys.map((k) => dayTotal(data[k], ignored));
  weekChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: keys.map((k) =>
        dayjs(k, "ddd MMM DD YYYY").format(keys.length > 10 ? "MMM D" : "ddd"),
      ),
      datasets: [
        {
          data: totals.map((ms) => +(ms / 3600000).toFixed(2)),
          backgroundColor: totals.map((_, i) =>
            i === totals.length - 1 ? accent : mutedBar,
          ),
          borderRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: tickCol, maxTicksLimit: 10 },
          grid: { display: false },
        },
        y: {
          ticks: { color: tickCol, callback: (v) => `${v}h` },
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
    return +((hourlyDay[key] || 0) / 60000).toFixed(1);
  });

  hourlyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: buckets.map((_, h) => (h % 4 === 0 ? formatHourLabel(h) : "")),
      datasets: [{ data: buckets, backgroundColor: accent, borderRadius: 3 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => formatHourLabel(items[0].dataIndex),
            label: (t) => `${Math.round(t.raw)}m`,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: tickCol, autoSkip: false },
          grid: { display: false },
        },
        y: {
          ticks: { color: tickCol, callback: (v) => `${v}m` },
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
      return `<div class="heatmap-cell s${lv}" data-tip="${tip}" title="${tip}"></div>`;
    })
    .join("");
}

function renderMilestones(items) {
  const el = document.getElementById("dashMilestones");
  if (!el) return;
  el.innerHTML = items
    .map(
      (m) => `
    <div class="milestone-chip ${m.earned ? "earned" : ""}" title="${m.desc}">
      <i aria-hidden="true" class="lucide-icon ${m.icon}"></i>
      <span class="milestone-title">${m.title}</span>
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
