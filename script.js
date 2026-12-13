import {
  ACCENT_PRESETS,
  applyAppearance,
  computeMilestones,
  domainMatches,
  getEffectiveLabel,
  isSmartAutoLabel,
  normalizeDomain,
} from "./components/smart-labels.js";

document.addEventListener("DOMContentLoaded", () => {
  let current = dayjs();
  let chartInstance = null;
  let analyticsChart = null;
  let hourlyChartInstance = null;
  let analyticsPeriod = 7;

  let pomoMin = 25;
  let pomoSec = 0;
  let pomoTotalSec = 25 * 60;
  let pomoInterval = null;
  let pomoRunning = false;

  const COLORS = [
    "#5b4bf0",
    "#38bdf8",
    "#34d399",
    "#fbbf24",
    "#fb923c",
    "#f472b6",
    "#94a3b8",
  ];

  initApp();

  function initApp() {
    setupAppearance();
    setupNavbar();
    setupTabs();
    setupLiveControls();
    setupSlider();
    setupCalendar();
    setupSiteControls();
    setupDeleteBtn();
    setupAnalyticsControls();
    setupFocusHandlers();
    setupSettingsHandlers();
    setupExport();
    setupNotifications();
    setupExtraFeatures();
    setupStorageSync();

    syncPomodoroFromStorage();
    flushAndRender();

    setInterval(() => {
      flushAndRender();
    }, 1000);
  }

  function flushAndRender() {
    const refreshView = () => {
      refreshLivePill();
      if (!pomoRunning) updateFinishTime();
      const summaryPanel = document.getElementById("tab-summary");
      if (summaryPanel && !summaryPanel.classList.contains("hidden")) {
        renderSummary(current.format("ddd MMM DD YYYY"));
      }
    };
    try {
      chrome.runtime.sendMessage({ type: "FLUSH_NOW" }, () => {
        void chrome.runtime.lastError;
        refreshView();
      });
    } catch {
      refreshView();
    }
  }

  function setupAppearance() {
    const swatches = document.getElementById("accentSwatches");
    if (swatches) {
      swatches.innerHTML = Object.entries(ACCENT_PRESETS)
        .map(
          ([key, p]) =>
            `<button class="accent-dot" data-accent="${key}" title="${p.name}" style="background:${p.hex}"></button>`,
        )
        .join("");

      swatches.addEventListener("click", (e) => {
        const btn = e.target.closest(".accent-dot");
        if (!btn) return;
        const accentColor = btn.dataset.accent;
        chrome.storage.local.get("theme", ({ theme }) => {
          applyAppearance(theme || "light", accentColor);
          chrome.storage.local.set({ accentColor });
          markActiveAppearance(theme || "light", accentColor);
          renderSummary(current.format("ddd MMM DD YYYY"));
        });
      });
    }

    document.getElementById("themeSeg")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".theme-seg-btn");
      if (!btn) return;
      const theme = btn.dataset.theme;
      chrome.storage.local.get("accentColor", ({ accentColor }) => {
        applyAppearance(theme, accentColor || "indigo");
        chrome.storage.local.set({ theme });
        markActiveAppearance(theme, accentColor || "indigo");
        renderSummary(current.format("ddd MMM DD YYYY"));
      });
    });

    chrome.storage.local.get(
      ["theme", "accentColor"],
      ({ theme, accentColor }) => {
        const t = theme || "light";
        const a = accentColor || "indigo";
        applyAppearance(t, a);
        markActiveAppearance(t, a);
      },
    );
  }

  function markActiveAppearance(theme, accent) {
    document.querySelectorAll("#themeSeg .theme-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.theme === theme);
    });
    document.querySelectorAll(".accent-dot").forEach((d) => {
      d.classList.toggle("active", d.dataset.accent === accent);
    });
  }

  function setupNavbar() {
    const menu = document.getElementById("popupMenu");
    const menuToggle = document.getElementById("menuToggle");

    function setMenuOpen(isOpen) {
      const label = isOpen ? "Close menu" : "Open menu";
      menu.hidden = !isOpen;
      menu.inert = !isOpen;
      menuToggle.setAttribute("aria-expanded", String(isOpen));
      menuToggle.setAttribute("aria-label", label);
      menuToggle.title = label;
      menuToggle.firstElementChild.classList.toggle("lucide-x", isOpen);
      menuToggle.firstElementChild.classList.toggle("lucide-menu", !isOpen);
    }

    menuToggle.addEventListener("click", () => setMenuOpen(menu.hidden));
  }

  function setupTabs() {
    const openDash = () =>
      chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
    document
      .getElementById("openDashboard")
      ?.addEventListener("click", openDash);
    document.getElementById("brandBtn")?.addEventListener("click", () => {
      document.querySelector('.tab-btn[data-tab="summary"]')?.click();
    });

    const tabButtons = document.querySelectorAll(".tab-btn");
    const stageBody = document.querySelector(".stage-body");
    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!btn.classList.contains("active")) stageBody.scrollTop = 0;
        tabButtons.forEach((button) => {
          const isCurrent = button === btn;
          button.classList.toggle("active", isCurrent);
          button.setAttribute("aria-current", String(isCurrent));
        });
        document
          .querySelectorAll(".tab-panel")
          .forEach((p) => p.classList.add("hidden"));
        document
          .getElementById(`tab-${btn.dataset.tab}`)
          ?.classList.remove("hidden");

        const isSummary = btn.dataset.tab === "summary";
        const title = document.getElementById("sectionTitle");
        title.textContent = btn.textContent.trim();
        title.classList.toggle("hidden", isSummary);
        document.querySelector(".date-nav").classList.toggle("hidden", !isSummary);
        document.querySelector(".hero-side").classList.toggle("hidden", !isSummary);

        if (isSummary)
          renderSummary(current.format("ddd MMM DD YYYY"));
        if (btn.dataset.tab === "analytics") renderAnalytics();
        if (btn.dataset.tab === "focus") renderFocus();
        if (btn.dataset.tab === "settings") renderSettings();
      });
    });
  }

  function setupLiveControls() {
    const togglePause = () => {
      chrome.storage.local.get("trackingPaused", ({ trackingPaused }) => {
        const next = !trackingPaused;
        chrome.storage.local.set({ trackingPaused: next }, () => {
          refreshLivePill();
          const chk = document.getElementById("pauseTrackingToggle");
          if (chk) chk.checked = next;
        });
      });
    };

    document.getElementById("livePill")?.addEventListener("click", togglePause);
  }

  async function refreshLivePill() {
    const pill = document.getElementById("livePill");
    const txt = document.getElementById("livePillText");
    if (!pill || !txt) return;

    const { trackingPaused } = await chrome.storage.local.get("trackingPaused");
    if (trackingPaused) {
      pill.className = "live-pill paused";
      txt.textContent = "Tracking paused";
      return;
    }

    try {
      const res = await chrome.storage.session.get("trackingState");
      const dom = res?.trackingState?.activeDomain;
      if (dom) {
        pill.className = "live-pill";
        txt.textContent = normalizeDomain(dom);
      } else {
        pill.className = "live-pill idle";
        txt.textContent = "Idle";
      }
    } catch {
      pill.className = "live-pill idle";
      txt.textContent = "Active";
    }
  }

  function setupCalendar() {
    const input = document.getElementById("calendarInput");
    input.max = dayjs().format("YYYY-MM-DD");
    input.value = current.format("YYYY-MM-DD");
    input.addEventListener("change", () => {
      const selected = dayjs(input.value);
      if (!selected.isValid() || !input.validity.valid) {
        input.value = current.format("YYYY-MM-DD");
        return;
      }
      current = selected;
      renderSummary(current.format("ddd MMM DD YYYY"));
      if (!document.getElementById("tab-settings").classList.contains("hidden")) {
        renderSettings();
      }
    });
  }

  function setupSiteControls() {
    const sortSel = document.getElementById("siteSortSelect");
    const searchToggle = document.getElementById("siteSearchToggle");
    const searchWrap = document.getElementById("siteSearchWrap");
    const searchInp = document.getElementById("siteSearchInput");

    chrome.storage.local.get("siteSortMode", ({ siteSortMode }) => {
      if (sortSel && siteSortMode) sortSel.value = siteSortMode;
    });

    sortSel?.addEventListener("change", () => {
      chrome.storage.local.set({ siteSortMode: sortSel.value });
      renderSummary(current.format("ddd MMM DD YYYY"));
    });

    searchToggle?.addEventListener("click", () => {
      searchWrap?.classList.toggle("hidden");
      if (!searchWrap?.classList.contains("hidden")) {
        searchInp?.focus();
      } else if (searchInp) {
        searchInp.value = "";
        renderSummary(current.format("ddd MMM DD YYYY"));
      }
    });

    searchInp?.addEventListener("input", () => {
      renderSummary(current.format("ddd MMM DD YYYY"));
    });
  }

  function setupSlider() {
    const slider = document.getElementById("dailyLimitSlider");
    const label = document.getElementById("dailyLimitValue");
    chrome.storage.local.get("dailyLimitHours", ({ dailyLimitHours }) => {
      const h = dailyLimitHours || 6;
      if (slider) slider.value = h;
      if (label) label.textContent = `${h}h`;
    });
    slider?.addEventListener("input", () => {
      const h = parseInt(slider.value, 10);
      chrome.storage.local.set({ dailyLimitHours: h });
      if (label) label.textContent = `${h}h`;
      renderSummary(current.format("ddd MMM DD YYYY"));
    });
  }

  function setupDeleteBtn() {
    document.querySelector(".delete-data")?.addEventListener("click", () => {
      const key = current.format("ddd MMM DD YYYY");
      if (!confirm(`Delete tracking data for ${dayLabel()}?`)) return;
      chrome.storage.local.remove(key, () => renderSummary(key));
    });
  }

  let lastSummarySig = "";
  let lastHeatmapTick = 0;

  function renderSummary(dateKey) {
    const selDateEl = document.getElementById("selectedDate");
    if (selDateEl) selDateEl.textContent = dateKey;

    chrome.storage.local.get(
      [
        dateKey,
        "dailyLimitHours",
        "scheduleRule",
        "ignoreList",
        "siteLimits",
        "blockSites",
        "siteLabels",
        "autoCategorize",
        "hourlyUsage",
        "siteSortMode",
      ],
      (data) => {
        const tabData = data[dateKey] || {};
        const defaultLimitHours = data.dailyLimitHours || 6;
        const limitHours = current.isSame(dayjs(), "day")
          ? getEffectiveLimit(defaultLimitHours, data.scheduleRule)
          : defaultLimitHours;

        const ignored = data.ignoreList || [];
        const limits = data.siteLimits || {};
        const blocked = data.blockSites || [];
        const userLabels = data.siteLabels || {};
        const autoCat = data.autoCategorize !== false;

        const filtered = Object.fromEntries(
          Object.entries(tabData).filter(
            ([d]) => !ignored.some((ig) => domainMatches(d, ig)),
          ),
        );

        const urlList = document.getElementById("tabUrls");
        const prevScroll = urlList ? urlList.scrollTop : 0;
        const totalDom = document.querySelector(".totalDomains");
        const allDomains = Object.keys(filtered);

        let total = 0;
        let totalSessions = 0;
        let prodMs = 0,
          neutMs = 0,
          distMs = 0;

        allDomains.forEach((domain) => {
          const { runtime = 0, sessions = 1 } = filtered[domain];
          total += runtime;
          totalSessions += sessions;
          const cat = getEffectiveLabel(domain, userLabels, autoCat);
          if (cat === "productive") prodMs += runtime;
          else if (cat === "distracting") distMs += runtime;
          else neutMs += runtime;
        });

        updateHeroMix(prodMs, neutMs, distMs, total);
        renderDayTimeline(
          data.hourlyUsage?.[dateKey],
          current.isSame(dayjs(), "day"),
        );
        updateQuickStats(total, totalSessions, data.hourlyUsage?.[dateKey]);

        if (!allDomains.length) {
          lastSummarySig = "";
          document.querySelector(".totalTimeDisplay").textContent = "0h 0m 0s";
          if (urlList) {
            urlList.innerHTML = `<p class="empty-note">Nothing tracked for ${dayLabel().toLowerCase()} yet.</p>`;
          }
          if (totalDom) totalDom.textContent = "0";
          updateLimitUI(0, limitHours);
          renderStreakBadge(0, defaultLimitHours);
          renderPieChart([], []);
          renderHeatmap();
          return;
        }

        if (totalDom) totalDom.textContent = String(allDomains.length);

        const searchQ = (
          document.getElementById("siteSearchInput")?.value || ""
        )
          .trim()
          .toLowerCase();
        const sortMode =
          data.siteSortMode ||
          document.getElementById("siteSortSelect")?.value ||
          "time";

        let entries = Object.entries(filtered);
        if (searchQ) {
          entries = entries.filter(([d]) => d.toLowerCase().includes(searchQ));
        }

        if (sortMode === "sessions") {
          entries.sort((a, b) => (b[1].sessions || 1) - (a[1].sessions || 1));
        } else if (sortMode === "name") {
          entries.sort((a, b) => a[0].localeCompare(b[0]));
        } else {
          entries.sort((a, b) => (b[1].runtime || 0) - (a[1].runtime || 0));
        }

        const limitMs = limitHours * 3600000;
        const sig = JSON.stringify({
          dateKey,
          sortMode,
          searchQ,
          domains: entries.map(([d]) => d),
          limits,
          blocked,
          userLabels,
          autoCat,
        });

        const canPatchInPlace =
          urlList &&
          sig === lastSummarySig &&
          urlList.querySelectorAll(".site-usage-box").length ===
            entries.length &&
          entries.length > 0;

        if (canPatchInPlace) {
          const rows = urlList.querySelectorAll(".site-usage-box");
          entries.forEach(([domain, info], i) => {
            const row = rows[i];
            if (!row) return;
            const runtime = info.runtime || 0;
            const sessions = info.sessions || 1;
            const sharePct =
              total > 0 ? Math.round((runtime / total) * 100) : 0;
            const barPct =
              limitMs > 0
                ? Math.min(Math.round((runtime / limitMs) * 100), 100)
                : 0;
            const capMin = findSiteLimit(domain, limits);
            const usedMin = Math.floor(runtime / 60000);
            const capOver = capMin > 0 && usedMin >= capMin;

            const durEl = row.querySelector(".site-duration");
            if (durEl) durEl.textContent = fmtMs(runtime);
            const capEl = row.querySelector(".site-cap-pill");
            if (capEl && capMin) {
              capEl.textContent = `${usedMin}/${capMin}m`;
              capEl.classList.toggle("over", capOver);
            }
            const fillEl = row.querySelector(".site-bar-fill");
            if (fillEl) {
              fillEl.style.width = `${capMin ? Math.min(Math.round((usedMin / capMin) * 100), 100) : barPct}%`;
              fillEl.classList.toggle("over", capOver);
            }
            const sessEl = row.querySelector(".site-sessions");
            if (sessEl)
              sessEl.textContent = `${sessions} session${sessions === 1 ? "" : "s"}`;
            const pctEl = row.querySelector(".site-percent");
            if (pctEl) pctEl.textContent = `${sharePct}% of day`;
          });
        } else if (urlList) {
          lastSummarySig = sig;
          urlList.innerHTML = entries.length
            ? entries
                .map(([domain, info]) => {
                  const runtime = info.runtime || 0;
                  const sessions = info.sessions || 1;
                  const sharePct =
                    total > 0 ? Math.round((runtime / total) * 100) : 0;
                  const barPct =
                    limitMs > 0
                      ? Math.min(Math.round((runtime / limitMs) * 100), 100)
                      : 0;
                  const cat = getEffectiveLabel(domain, userLabels, autoCat);
                  const capMin = findSiteLimit(domain, limits);
                  const usedMin = Math.floor(runtime / 60000);
                  const capOver = capMin > 0 && usedMin >= capMin;
                  const isBlocked = blocked.some((b) =>
                    domainMatches(domain, b),
                  );
                  const safeDom = escapeHtml(domain);
                  const short =
                    domain.length > 26 ? domain.slice(0, 26) + "…" : domain;

                  return `
                  <div class="site-usage-box">
                    <img src="${logoUrl(domain)}" class="site-logo" alt=""/>
                    <div style="flex:1;min-width:0">
                      <div class="site-info">
                        <div class="site-meta">
                          <span class="cat-dot ${cat}" title="${cat}"></span>
                          <div class="site-domain">
                            <a href="https://${safeDom}" target="_blank" title="${safeDom}">${escapeHtml(short)}</a>
                          </div>
                        </div>
                        <div class="site-badges">
                          ${isBlocked ? '<i aria-hidden="true" class="lucide-icon lucide-shield-half site-lock-icon" title="Blocked in focus"></i>' : ""}
                          ${capMin ? `<span class="site-cap-pill ${capOver ? "over" : ""}">${usedMin}/${capMin}m</span>` : ""}
                          <span class="site-duration">${fmtMs(runtime)}</span>
                        </div>
                      </div>
                      <div class="site-progress">
                        <div class="site-bar"><div class="site-bar-fill ${capOver ? "over" : ""}" style="width:${capMin ? Math.min(Math.round((usedMin / capMin) * 100), 100) : barPct}%"></div></div>
                      </div>
                      <div class="site-row-bottom">
                        <span class="site-sessions">${sessions} session${sessions === 1 ? "" : "s"}</span>
                        <span class="site-percent">${sharePct}% of day</span>
                      </div>
                    </div>
                  </div>`;
                })
                .join("")
            : `<p class="empty-note">No matching domains.</p>`;

          urlList.scrollTop = prevScroll;
        }

        const sortedAll = Object.entries(filtered).sort(
          (a, b) => (b[1].runtime || 0) - (a[1].runtime || 0),
        );
        const top6 = sortedAll.slice(0, 6);
        const restMs = sortedAll
          .slice(6)
          .reduce((s, [, v]) => s + (v.runtime || 0), 0);
        const chartLabels = top6.map(([d]) => normalizeDomain(d));
        const chartData = top6.map(([, v]) => (v.runtime || 0) / 60000);
        if (restMs > 0) {
          chartLabels.push("Other");
          chartData.push(restMs / 60000);
        }

        document.querySelector(".totalTimeDisplay").textContent = fmtMs(total);
        updateLimitUI(total, limitHours);
        renderStreakBadge(total, defaultLimitHours);
        renderPieChart(chartLabels, chartData);
        if (Date.now() - lastHeatmapTick > 10000) {
          lastHeatmapTick = Date.now();
          renderHeatmap();
        }
      },
    );
  }

  function updateHeroMix(p, n, d, total) {
    const mix = document.getElementById("heroMix");
    mix.hidden = !total;
    for (const [id, ms] of [["mixProd", p], ["mixNeut", n], ["mixDist", d]]) {
      document.getElementById(id).textContent = total ? Math.round(ms / total * 100) + "%" : "";
    }
  }

  function updateQuickStats(totalMs, sessions, hourlyDay) {
    const qsS = document.getElementById("qsSessions");
    const qsA = document.getElementById("qsAvgSession");
    const qsP = document.getElementById("qsPeakHour");
    if (qsS) qsS.textContent = String(sessions);
    if (qsA)
      qsA.textContent = sessions > 0 ? fmtMsShort(totalMs / sessions) : "0m";
    if (qsP) {
      if (hourlyDay && Object.keys(hourlyDay).length) {
        const best = Object.entries(hourlyDay).sort((a, b) => b[1] - a[1])[0];
        qsP.textContent = formatHourLabel(parseInt(best[0], 10));
      } else {
        qsP.textContent = "—";
      }
    }
  }

  function updateLimitUI(ms, limitHours) {
    const limitMs = limitHours * 3600000;
    const rawPct = limitMs > 0 ? Math.round((ms / limitMs) * 100) : 0;

    const h = Math.floor(limitHours);
    const m = Math.round((limitHours % 1) * 60);

    const progress = document.getElementById("limitProgress");
    progress.classList.toggle("has-usage", ms > 0);
    progress.style.width = (limitMs ? Math.min(100, ms / limitMs * 100) : 0) + "%";
    const percent = ms > 0 && ms < limitMs / 100 ? "<1" : rawPct;
    document.getElementById("limitDisplay").textContent =
      `${percent}% of ${h}h${m ? ` ${m}m` : ""} limit`;

    const remEl = document.getElementById("remainingDisplay");
    if (remEl) {
      const diff = limitMs - ms;
      if (diff >= 0) {
        remEl.textContent = `${fmtMsShort(diff)} left`;
        remEl.classList.remove("red");
      } else {
        remEl.textContent = `Over by ${fmtMsShort(Math.abs(diff))}`;
        remEl.classList.add("red");
      }
    }

    const hero = document.querySelector(".hero");
    if (hero) {
      hero.classList.toggle("is-warning", rawPct >= 75 && rawPct < 100);
      hero.classList.toggle("is-over", rawPct >= 100);
    }
    document
      .querySelector(".limit-text")
      ?.classList.toggle("red", rawPct >= 100);

    const ab = document.getElementById("alertBox");
    if (ab) {
      if (rawPct >= 100 && current.isSame(dayjs(), "day")) {
        ab.innerHTML = `<i aria-hidden="true" class="lucide-icon lucide-triangle-alert"></i> Daily browsing limit reached — consider taking a break.`;
        ab.classList.remove("hidden");
      } else {
        ab.classList.add("hidden");
      }
    }
  }

  function renderPieChart(labels, data) {
    const ctx = document.getElementById("myChart")?.getContext("2d");
    if (!ctx) return;

    const hasData = data.length > 0 && data.some((v) => v > 0);
    const legend = document.getElementById("siteLegend");
    const total = data.reduce((sum, value) => sum + value, 0);
    legend.replaceChildren();
    if (!hasData) legend.textContent = "No activity yet";
    const topLabels = hasData ? labels.slice(0, 4) : [];
    topLabels.forEach((label, i) => {
      const row = document.createElement("div");
      const name = document.createElement("span");
      const share = document.createElement("strong");
      name.textContent = label;
      name.title = label;
      share.textContent = total ? Math.round(data[i] / total * 100) + "%" : "0%";
      row.style.setProperty("--slice", COLORS[i]);
      row.append(name, share);
      legend.append(row);
    });
    if (
      chartInstance &&
      hasData &&
      chartInstance.data.labels.join(",") === labels.join(",")
    ) {
      chartInstance.data.datasets[0].data = data;
      chartInstance.update("none");
      return;
    }

    if (chartInstance) chartInstance.destroy();

    const styles = getComputedStyle(document.documentElement);
    const panelBg = styles.getPropertyValue("--bg-panel").trim() || "#fff";
    const textPrim = styles.getPropertyValue("--text-primary").trim() || "#111";
    const muted = styles.getPropertyValue("--bar-bg").trim() || "#e9ebf1";

    const colors = hasData
      ? labels.map((_, i) => COLORS[i % COLORS.length])
      : [muted];

    chartInstance = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: hasData ? labels : ["No data"],
        datasets: [
          {
            data: hasData ? data : [1],
            backgroundColor: colors,
            borderWidth: hasData ? 1.5 : 0,
            borderRadius: hasData ? 4 : 0,
            borderColor: panelBg,
          },
        ],
      },
      options: {
        responsive: true,
        animation: false,
        maintainAspectRatio: false,
        cutout: "73%",
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (t) => {
                return `${t.label}: ${fmtMsShort(Math.round(t.raw * 60000))}`;
              },
            },
          },
        },
      },
      plugins: [
        {
          id: "center",
          beforeDraw(chart) {
            const {
              width,
              chartArea: { top, bottom },
            } = chart;
            chart.ctx.save();
            const tot = hasData
              ? chart.data.datasets[0].data.reduce((a, b) => a + b, 0)
              : 0;
            const totalMs = Math.round(tot * 60000);
            chart.ctx.font = "600 11px Segoe UI, Inter, sans-serif";
            chart.ctx.fillStyle = textPrim;
            chart.ctx.textAlign = "center";
            chart.ctx.textBaseline = "middle";
            chart.ctx.fillText(
              fmtMsShort(totalMs),
              width / 2,
              (top + bottom) / 2,
            );
            chart.ctx.restore();
          },
        },
      ],
    });
  }

  function renderHeatmap() {
    const grid = document.getElementById("heatmapGrid");
    if (!grid) return;
    const keys = getLastNDayKeys(35).reverse();
    chrome.storage.local.get([...keys, "ignoreList"], (data) => {
      const ignored = data.ignoreList || [];
      const totals = keys.map((k) =>
        Object.entries(data[k] || {})
          .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
          .reduce((s, [, v]) => s + (v.runtime || 0), 0),
      );
      const max = Math.max(...totals, 1);
      grid.innerHTML = keys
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
    });
  }

  function computeStreakFromData(days, data, ignored, limitMs) {
    let streak = 0;
    for (let i = 0; i < days.length; i++) {
      const k = days[i];
      const t = Object.entries(data[k] || {})
        .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
        .reduce((s, [, v]) => s + (v.runtime || 0), 0);
      if (t > 0 && t <= limitMs) {
        streak++;
      } else if (t > limitMs) {
        break;
      } else if (i > 0) {

        break;
      }
    }
    return streak;
  }

  function renderStreakBadge(todayMs, limitHours) {
    const limitMs = limitHours * 3600000;
    const days = getLastNDayKeys(30);
    chrome.storage.local.get([...days, "ignoreList"], (data) => {
      const ignored = data.ignoreList || [];
      const streak = computeStreakFromData(days, data, ignored, limitMs);
      const sb = document.getElementById("streakBadge");
      if (sb)
        sb.innerHTML = `<i aria-hidden="true" class="lucide-icon lucide-flame"></i> ${streak} day streak`;
      const sc = document.getElementById("streakCount");
      if (sc) sc.textContent = String(streak);
      const gs = document.getElementById("goalStatus");
      if (gs) {
        gs.textContent = todayMs <= limitMs ? "✓ On track" : "Over limit";
        gs.className =
          "goal-status " + (todayMs <= limitMs ? "on-track" : "over");
      }
    });
  }

  function setupAnalyticsControls() {
    document.querySelectorAll(".period-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll(".period-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        analyticsPeriod = parseInt(btn.dataset.period, 10);
        renderAnalytics();
      });
    });
  }

  function renderAnalytics() {
    const keys = getLastNDayKeys(analyticsPeriod).reverse();
    const prevKeys = Array.from({ length: analyticsPeriod }, (_, i) =>
      dayjs()
        .subtract(analyticsPeriod + i, "day")
        .format("ddd MMM DD YYYY"),
    );
    const streakDays = getLastNDayKeys(30);

    chrome.storage.local.get(
      [
        ...new Set([...keys, ...prevKeys, ...streakDays]),
        "siteLabels",
        "ignoreList",
        "autoCategorize",
        "hourlyUsage",
        "pomoStats",
        "dailyLimitHours",
      ],
      (data) => {
        const ignored = data.ignoreList || [];
        const labels = data.siteLabels || {};
        const autoCat = data.autoCategorize !== false;
        const limitMs = (data.dailyLimitHours || 6) * 3600000;

        const sumDay = (k) =>
          Object.entries(data[k] || {})
            .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
            .reduce((s, [, v]) => s + (v.runtime || 0), 0);

        document.getElementById("trendRange").textContent =
          dayjs(keys[0]).format("MMM D") + " – " + dayjs().format("MMM D, YYYY");
        const dayTotals = keys.map(sumDay);
        const prevTotals = prevKeys.map(sumDay);
        const totalPeriod = dayTotals.reduce((a, b) => a + b, 0);
        const activeDays = dayTotals.filter((t) => t > 0).length;
        const avgDay = activeDays ? totalPeriod / activeDays : 0;

        const prevPeriodSum = prevTotals.reduce((a, b) => a + b, 0);
        const deltaEl = document.getElementById("trendsDelta");
        if (deltaEl) {
          if (prevPeriodSum > 0) {
            const diffPct = Math.round(
              ((totalPeriod - prevPeriodSum) / prevPeriodSum) * 100,
            );
            if (diffPct <= -3) {
              deltaEl.textContent = `↓ ${Math.abs(diffPct)}% vs prior ${analyticsPeriod}d`;
              deltaEl.className = "trends-delta down";
            } else if (diffPct >= 3) {
              deltaEl.textContent = `↑ ${diffPct}% vs prior ${analyticsPeriod}d`;
              deltaEl.className = "trends-delta up";
            } else {
              deltaEl.textContent = `Steady vs prior ${analyticsPeriod}d`;
              deltaEl.className = "trends-delta";
            }
          } else {
            deltaEl.textContent = "";
          }
        }

        const domainTotals = {};
        keys.forEach((k) =>
          Object.entries(data[k] || {}).forEach(([dom, v]) => {
            if (ignored.some((ig) => domainMatches(dom, ig))) return;
            domainTotals[dom] = (domainTotals[dom] || 0) + (v.runtime || 0);
          }),
        );

        const hourlyBuckets = new Array(24).fill(0);
        const hu = data.hourlyUsage || {};
        keys.forEach((k) => {
          const dayH = hu[k] || {};
          for (const [hr, ms] of Object.entries(dayH)) {
            const idx = parseInt(hr, 10);
            if (idx >= 0 && idx < 24) hourlyBuckets[idx] += ms;
          }
        });

        let peakIdx = -1;
        let peakVal = 0;
        hourlyBuckets.forEach((v, idx) => {
          if (v > peakVal) {
            peakVal = v;
            peakIdx = idx;
          }
        });

        document.getElementById("kpiTotal").textContent =
          fmtMsShort(totalPeriod);
        document.getElementById("kpiAvg").textContent = fmtMsShort(avgDay);
        document.getElementById("kpiDays").textContent = activeDays + " / " + analyticsPeriod;
        document.getElementById("kpiFocus").textContent =
          "All-time focus sessions · " + (data.pomoStats?.totalCompleted || 0);
        document.getElementById("kpiPeak").textContent =
          peakIdx >= 0 ? formatHourLabel(peakIdx) : "—";

        renderAnalyticsChart(keys, dayTotals);
        renderHourlyChart(hourlyBuckets);
        renderLeaderboard(domainTotals, labels, autoCat, totalPeriod);
        const prodScore = renderProductivity(domainTotals, labels, autoCat);

        const streak = computeStreakFromData(
          streakDays,
          data,
          ignored,
          limitMs,
        );
        const todayMs = sumDay(dayjs().format("ddd MMM DD YYYY"));
        const milestones = computeMilestones({
          streak,
          totalPomo: data.pomoStats?.totalCompleted || 0,
          prodScore,
          trackedDays: activeDays,
          todayMs,
          limitMs,
        });
        document.getElementById("awardCount").textContent =
          milestones.filter((m) => m.earned).length + " / " + milestones.length;
        renderMilestones(milestones);
      },
    );
  }

  function trendOptions(values, unit, hourly) {
    const styles = getComputedStyle(document.documentElement);
    const ticks = { color: styles.getPropertyValue("--text-muted"), font: { size: 10 }, maxRotation: 0 };
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: ([item]) => hourly ? formatHourLabel(item.dataIndex) : item.label,
            label: (item) => fmtMsShort(values[item.dataIndex]),
          },
        },
      },
      scales: {
        x: {
          ticks: { ...ticks, autoSkip: !hourly, maxTicksLimit: hourly ? 24 : 7 },
          grid: { display: false },
          border: { display: false },
        },
        y: {
          beginAtZero: true,
          suggestedMax: unit === "h" ? 1 : 10,
          ticks: { ...ticks, maxTicksLimit: 4, callback: (v) => v + unit },
          grid: { color: styles.getPropertyValue("--border") },
          border: { display: false },
        },
      },
    };
  }

  function renderAnalyticsChart(keys, totals) {
    analyticsChart?.destroy();
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    analyticsChart = new Chart(document.getElementById("analyticsChart"), {
      type: "bar",
      data: {
        labels: keys.map((key) => dayjs(key).format(keys.length === 7 ? "ddd" : "MMM D")),
        datasets: [{
          data: totals.map((ms) => ms / 3600000),
          backgroundColor: totals.map((_, i) => i === totals.length - 1 ? accent : accent + "88"),
          hoverBackgroundColor: accent,
          borderRadius: 4,
          maxBarThickness: 24,
        }],
      },
      options: trendOptions(totals, "h", false),
    });
  }

  function renderHourlyChart(buckets) {
    hourlyChartInstance?.destroy();
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const useHours = Math.max(...buckets) >= 3600000;
    const ctx = document.getElementById("hourlyChart").getContext("2d");
    const fill = ctx.createLinearGradient(0, 0, 0, 90);
    fill.addColorStop(0, accent + "70");
    fill.addColorStop(1, accent + "05");
    hourlyChartInstance = new Chart(ctx, {
      type: "line",
      data: {
        labels: buckets.map((_, h) => h % 6 === 0 ? formatHourLabel(h) : ""),
        datasets: [{
          data: buckets.map((ms) => ms / (useHours ? 3600000 : 60000)),
          pointRadius: 0, borderWidth: 2, fill: true,
          cubicInterpolationMode: "monotone", borderColor: accent, backgroundColor: fill,
        }],
      },
      options: trendOptions(buckets, useHours ? "h" : "m", true),
    });
  }

  function renderLeaderboard(domainTotals, labels, autoCat, totalPeriod) {
    const lb = document.getElementById("leaderboard");
    if (!lb) return;
    const sorted = Object.entries(domainTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    if (!sorted.length) {
      lb.innerHTML = `<p class="card-hint" style="margin:8px 0">No usage in this period yet.</p>`;
      return;
    }
    lb.innerHTML = sorted
      .map(([dom, ms], i) => {
        const cat = getEffectiveLabel(dom, labels, autoCat);
        const share =
          totalPeriod > 0 ? Math.round((ms / totalPeriod) * 100) : 0;
        const safe = escapeHtml(dom);
        return `
          <div class="leaderboard-item">
            <span class="lb-rank">${i + 1}</span>
            <img class="lb-logo" src="${logoUrl(dom)}" alt=""/>
            <span class="cat-dot ${cat}" title="${cat}"></span>
            <span class="lb-domain" title="${safe}">${escapeHtml(dom.length > 20 ? dom.slice(0, 20) + "…" : dom)}</span>
            <span class="lb-time">${fmtMsShort(ms)} <small style="color:var(--text-muted);font-weight:500">(${share}%)</small></span>
          </div>`;
      })
      .join("");
  }

  function renderProductivity(domainTotals, labels, autoCat) {
    const total = Object.values(domainTotals).reduce((s, v) => s + v, 0) || 1;
    let p = 0,
      n = 0,
      d = 0;
    Object.entries(domainTotals).forEach(([dom, ms]) => {
      const l = getEffectiveLabel(dom, labels, autoCat);
      if (l === "productive") p += ms;
      else if (l === "distracting") d += ms;
      else n += ms;
    });
    const score = Math.round((p / total) * 100);
    const pctP = Math.round((p / total) * 100);
    const pctN = Math.round((n / total) * 100);
    const pctD = Math.round((d / total) * 100);
    const se = document.getElementById("prodScore");
    if (se) se.textContent = p + n + d ? fmtMsShort(p) + " productive" : "";
    const be = document.getElementById("prodBars");
    if (be) {
      be.innerHTML = `
        <div class="prod-bar-row"><span class="prod-bar-label">Productive</span><div class="prod-bar-track"><div class="prod-bar-fill productive" style="width:${pctP}%"></div></div><span class="prod-bar-pct">${pctP}%</span></div>
        <div class="prod-bar-row"><span class="prod-bar-label">Neutral</span><div class="prod-bar-track"><div class="prod-bar-fill neutral" style="width:${pctN}%"></div></div><span class="prod-bar-pct">${pctN}%</span></div>
        <div class="prod-bar-row"><span class="prod-bar-label">Distracting</span><div class="prod-bar-track"><div class="prod-bar-fill distracting" style="width:${pctD}%"></div></div><span class="prod-bar-pct">${pctD}%</span></div>`;
    }
    return score;
  }

  function renderMilestones(items) {
    const el = document.getElementById("milestoneRow");
    if (!el) return;
    el.innerHTML = items
      .map(
        (m) => `
      <div class="milestone-chip ${m.earned ? "earned" : ""}" title="${escapeHtml(m.desc)}">
        <i aria-hidden="true" class="lucide-icon ${m.icon}"></i>
        <span class="milestone-title">${escapeHtml(m.title)}</span>
      </div>`,
      )
      .join("");
  }

  function syncPomodoroFromStorage() {
    chrome.storage.local.get(
      ["focusMode", "pomoStats"],
      ({ focusMode, pomoStats }) => {
        updatePomoDonePill(pomoStats);

        if (
          focusMode?.active &&
          !focusMode.calendarTriggered &&
          focusMode.endTime > Date.now()
        ) {
          const remSec = Math.ceil((focusMode.endTime - Date.now()) / 1000);
          pomoTotalSec = (focusMode.durationMin || 25) * 60;
          pomoMin = Math.floor(remSec / 60);
          pomoSec = remSec % 60;
          setActivePresetBtn(focusMode.durationMin || 25);
          startPomoInterval(false);
        } else if (focusMode?.pausedRemainingMs > 0) {
          const remSec = Math.ceil(focusMode.pausedRemainingMs / 1000);
          pomoTotalSec = (focusMode.durationMin || 25) * 60;
          pomoMin = Math.floor(remSec / 60);
          pomoSec = remSec % 60;
          setActivePresetBtn(focusMode.durationMin || 25);
          showPausedTimer();
        } else {
          updatePomoDisplay();
        }
      },
    );
  }

  function setActivePresetBtn(min) {
    document.querySelectorAll(".pomo-preset").forEach((b) => {
      b.classList.toggle("active", parseInt(b.dataset.min, 10) === min);
    });
  }

  function updatePomoDonePill(pomoStats) {
    const el = document.getElementById("pomoDonePill");
    if (!el) return;
    const today = dayjs().format("ddd MMM DD YYYY");
    const count =
      pomoStats?.dateKey === today ? pomoStats.completedToday || 0 : 0;
    el.textContent = String(count);
    const minutes = pomoStats?.dateKey === today ? pomoStats.focusMinutesToday || 0 : 0;
    document.getElementById("pomoMinutes").textContent = fmtMsShort(minutes * 60000);
  }

  function startPomoInterval(writeStorage = true) {
    if (pomoInterval) clearInterval(pomoInterval);
    pomoRunning = true;
    const startBtn = document.getElementById("pomoStart");
    if (startBtn)
      startBtn.innerHTML = '<i aria-hidden="true" class="lucide-icon lucide-pause"></i> Pause';
    const timerEl = document.getElementById("pomoTimer");
    if (timerEl) timerEl.className = "pomo-timer running";
    setPomoStatus("running", "In progress");
    updatePomoDisplay();

    if (writeStorage) {
      const activePreset = document.querySelector(".pomo-preset.active");
      const durationMin = activePreset
        ? parseInt(activePreset.dataset.min, 10)
        : 25;
      pomoTotalSec = durationMin * 60;
      const endTime = Date.now() + (pomoMin * 60 + pomoSec) * 1000;
      chrome.storage.local.get("blockSites", ({ blockSites }) => {
        chrome.storage.local.set({
          focusMode: {
            active: true,
            endTime,
            durationMin,
            blocked: blockSites || [],
          },
        });
      });
    }

    pomoInterval = setInterval(() => {
      chrome.storage.local.get("focusMode", ({ focusMode }) => {
        const remSec = focusMode?.active && focusMode.endTime
          ? Math.max(0, Math.ceil((focusMode.endTime - Date.now()) / 1000))
          : 0;
        pomoMin = Math.floor(remSec / 60);
        pomoSec = remSec % 60;
        if (remSec <= 0) {
          clearInterval(pomoInterval);
          pomoRunning = false;
          if (startBtn)
            startBtn.innerHTML = '<i aria-hidden="true" class="lucide-icon lucide-play"></i> Start';
          if (timerEl) timerEl.className = "pomo-timer done";
          setPomoStatus("done", "Session complete");
        }
        updatePomoDisplay();
      });
    }, 1000);
  }

  function showPausedTimer() {
    document.getElementById("pomoStart").innerHTML =
      '<i aria-hidden="true" class="lucide-icon lucide-play"></i> Resume';
    document.getElementById("pomoTimer").className = "pomo-timer";
    setPomoStatus("", "Paused");
    updatePomoDisplay();
  }

  function setupFocusHandlers() {
    const cursorAlertToggle = document.getElementById("cursorAlertToggle");
    const strictLimitToggle = document.getElementById("strictLimitToggle");

    chrome.storage.local.get(
      ["cursorAlertEnabled", "strictSiteLimits"],
      (d) => {
        if (cursorAlertToggle)
          cursorAlertToggle.checked = d.cursorAlertEnabled !== false;
        if (strictLimitToggle) strictLimitToggle.checked = !!d.strictSiteLimits;
      },
    );

    cursorAlertToggle?.addEventListener("change", () => {
      chrome.storage.local.set({
        cursorAlertEnabled: cursorAlertToggle.checked,
      });
    });

    strictLimitToggle?.addEventListener("change", () => {
      chrome.storage.local.set({ strictSiteLimits: strictLimitToggle.checked });
    });

    document.querySelectorAll(".pomo-preset").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (pomoRunning) return;
        setActivePresetBtn(parseInt(btn.dataset.min, 10));
        resetFocusTimer();
      });
    });

    document.getElementById("pomoStart")?.addEventListener("click", () => {
      if (pomoRunning) {
        clearInterval(pomoInterval);
        pomoRunning = false;
        const remMs = (pomoMin * 60 + pomoSec) * 1000;
        const activePreset = document.querySelector(".pomo-preset.active");
        const durationMin = activePreset
          ? parseInt(activePreset.dataset.min, 10)
          : 25;
        chrome.storage.local.set({
          focusMode: { active: false, pausedRemainingMs: remMs, durationMin },
        });
        showPausedTimer();
        return;
      }
      if (!pomoMin && !pomoSec) {
        pomoMin = pomoTotalSec / 60;
      }
      startPomoInterval(true);
    });

    document.getElementById("pomoReset")?.addEventListener("click", resetFocusTimer);

    function resetFocusTimer() {
      clearInterval(pomoInterval);
      pomoRunning = false;
      const a = document.querySelector(".pomo-preset.active");
      pomoMin = a ? parseInt(a.dataset.min, 10) : 25;
      pomoSec = 0;
      pomoTotalSec = pomoMin * 60;
      updatePomoDisplay();
      document.getElementById("pomoStart").innerHTML =
        '<i aria-hidden="true" class="lucide-icon lucide-play"></i> Start';
      document.getElementById("pomoTimer").className = "pomo-timer";
      setPomoStatus("", "Ready to focus");
      chrome.storage.local.set({ focusMode: { active: false } });
    }

    const addBlock = (raw) => {
      const domain = normalizeDomain(raw);
      if (!domain) return;
      chrome.storage.local.get(
        ["blockSites", "focusMode"],
        ({ blockSites, focusMode }) => {
          const list = blockSites || [];
          if (list.includes(domain)) return;
          list.push(domain);
          const update = { blockSites: list };
          if (focusMode?.active) {
            update.focusMode = { ...focusMode, blocked: list };
          }
          chrome.storage.local.set(update, () => {
            const inp = document.getElementById("blockSiteInput");
            if (inp) inp.value = "";
            renderFocus();
          });
        },
      );
    };

    document.getElementById("addBlockSite")?.addEventListener("click", () => {
      addBlock(document.getElementById("blockSiteInput")?.value);
    });
    document
      .getElementById("blockSiteInput")
      ?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") addBlock(e.target.value);
      });

    document
      .getElementById("blockQuickSuggest")
      ?.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-suggest]");
        if (chip) addBlock(chip.dataset.suggest);
      });

    const addLimit = () => {
      const dom = normalizeDomain(
        document.getElementById("siteLimitDomain")?.value,
      );
      const min = parseInt(document.getElementById("siteLimitMin")?.value, 10);
      if (!dom || !(min >= 1 && min <= 480)) return;
      chrome.storage.local.get("siteLimits", ({ siteLimits }) => {
        const limits = { ...(siteLimits || {}), [dom]: min };
        chrome.storage.local.set({ siteLimits: limits }, () => {
          document.getElementById("siteLimitDomain").value = "";
          document.getElementById("siteLimitMin").value = "";
          renderSiteLimitList(limits);
        });
      });
    };

    document
      .getElementById("addSiteLimit")
      ?.addEventListener("click", addLimit);

    document.getElementById("saveSchedule")?.addEventListener("click", () => {
      const lh = parseInt(document.getElementById("workLimitHours").value, 10);
      const s = document.getElementById("workStart").value;
      const e = document.getElementById("workEnd").value;
      if (!lh || !s || !e) return;
      chrome.storage.local.set(
        { scheduleRule: { limitHours: lh, start: s, end: e } },
        () => {
          const el = document.getElementById("scheduleStatus");
          if (el) {
            el.textContent = "✓ Schedule saved";
            setTimeout(() => (el.textContent = ""), 2000);
          }
        },
      );
    });
  }

  function renderFocus() {
    const today = dayjs().format("ddd MMM DD YYYY");
    chrome.storage.local.get(
      [
        today,
        "blockSites",
        "siteLimits",
        "scheduleRule",
        "siteLabels",
        "autoCategorize",
        "pomoStats",
      ],
      (data) => {
        const blocked = data.blockSites || [];
        renderBlockList(blocked);
        renderBlockSuggestions(
          data[today] || {},
          blocked,
          data.siteLabels || {},
          data.autoCategorize !== false,
        );
        renderSiteLimitList(data.siteLimits || {});
        updatePomoDonePill(data.pomoStats);

        const r = data.scheduleRule || {};
        const wlh = document.getElementById("workLimitHours");
        if (wlh) wlh.value = r.limitHours || "";
        const ws = document.getElementById("workStart");
        if (ws) ws.value = r.start || "09:00";
        const we = document.getElementById("workEnd");
        if (we) we.value = r.end || "17:00";
      },
    );
  }

  function renderBlockSuggestions(todayData, blocked, userLabels, autoCat) {
    const wrap = document.getElementById("blockQuickSuggest");
    if (!wrap) return;
    const suggestions = Object.keys(todayData)
      .map((d) => normalizeDomain(d))
      .filter((d, i, arr) => d && arr.indexOf(d) === i)
      .filter(
        (d) => getEffectiveLabel(d, userLabels, autoCat) === "distracting",
      )
      .filter((d) => !blocked.some((b) => domainMatches(d, b)))
      .slice(0, 4);

    wrap.innerHTML = suggestions
      .map(
        (d) =>
          `<button class="suggest-chip" data-suggest="${escapeHtml(d)}">+ ${escapeHtml(d)}</button>`,
      )
      .join("");
  }

  function updateFinishTime() {
    const seconds = pomoMin * 60 + pomoSec;
    const finish = dayjs().add(seconds, "second").format("h:mm A");
    document.getElementById("pomoFinish").textContent = seconds
      ? (pomoRunning ? "Ends " : "Finish by ") + finish
      : "Complete";
  }

  function updatePomoDisplay() {
    updateFinishTime();
    document.querySelectorAll(".pomo-preset").forEach((button) => {
      button.disabled = pomoRunning;
      button.setAttribute("aria-pressed", String(button.classList.contains("active")));
    });
    const e = document.getElementById("pomoTimer");
    if (e)
      e.textContent = `${String(pomoMin).padStart(2, "0")}:${String(pomoSec).padStart(2, "0")}`;

    const ring = document.getElementById("pomoRingFg");
    if (ring) {
      const circ = 276.46;
      const rem = pomoMin * 60 + pomoSec;
      const frac =
        pomoTotalSec > 0 ? Math.min(Math.max(rem / pomoTotalSec, 0), 1) : 1;
      ring.style.strokeDashoffset = String(circ * (1 - frac));
    }
  }

  function setPomoStatus(cls, txt) {
    const e = document.getElementById("pomoStatus");
    if (e) {
      e.textContent = txt;
      e.className = "pomo-status " + cls;
    }
  }

  function renderBlockList(list) {
    const ul = document.getElementById("blockSiteList");
    if (!ul) return;
    ul.innerHTML = list
      .map(
        (d) =>
          `<li class="tag-item"><span>${escapeHtml(d)}</span><button data-d="${escapeHtml(d)}" aria-label="Remove ${escapeHtml(d)}">✕</button></li>`,
      )
      .join("");
    ul.querySelectorAll("button").forEach((btn) =>
      btn.addEventListener("click", () => {
        chrome.storage.local.get(
          ["blockSites", "focusMode"],
          ({ blockSites, focusMode }) => {
            const u = (blockSites || []).filter((x) => x !== btn.dataset.d);
            const update = { blockSites: u };
            if (focusMode?.active)
              update.focusMode = { ...focusMode, blocked: u };
            chrome.storage.local.set(update, () => renderFocus());
          },
        );
      }),
    );
  }

  function renderSiteLimitList(limits) {
    const ul = document.getElementById("siteLimitList");
    if (!ul) return;
    const today = current.format("ddd MMM DD YYYY");
    chrome.storage.local.get(today, (data) => {
      const td = data[today] || {};
      ul.innerHTML = Object.entries(limits)
        .map(([dom, cap]) => {
          let runtimeMs = 0;
          for (const [k, v] of Object.entries(td)) {
            if (domainMatches(k, dom)) runtimeMs += v?.runtime || 0;
          }
          const used = Math.floor(runtimeMs / 60000);
          const over = used >= cap;
          const safe = escapeHtml(dom);
          return `<li class="site-limit-item">
            <img src="${logoUrl(dom)}" style="width:16px;height:16px;border-radius:3px" alt=""/>
            <span class="site-limit-domain">${safe}</span>
            <span class="site-limit-cap ${over ? "red" : ""}">${used}/${cap}m</span>
            <button data-d="${safe}" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:1.2rem">✕</button>
          </li>`;
        })
        .join("");
      ul.querySelectorAll("button").forEach((btn) =>
        btn.addEventListener("click", () => {
          chrome.storage.local.get("siteLimits", ({ siteLimits }) => {
            const u = { ...siteLimits };
            delete u[btn.dataset.d];
            chrome.storage.local.set({ siteLimits: u }, () =>
              renderSiteLimitList(u),
            );
          });
        }),
      );
    });
  }

  function setupSettingsHandlers() {
    const choices = document.querySelectorAll(".preferences button");
    choices.forEach((choice) => {
      choice.addEventListener("click", () => {
        choices.forEach((item) => item.setAttribute("aria-pressed", String(item === choice)));
        document.querySelectorAll(".preferences-page").forEach((page) => {
          page.classList.toggle("hidden", page.id !== choice.dataset.page);
        });
        document.querySelector(".stage-body").scrollTop = 0;
      });
    });
    const addIg = () => {
      const inp = document.getElementById("ignoreInput");
      const domain = normalizeDomain(inp?.value);
      if (!domain) return;
      chrome.storage.local.get("ignoreList", ({ ignoreList }) => {
        const list = ignoreList || [];
        if (list.includes(domain)) return;
        list.push(domain);
        chrome.storage.local.set({ ignoreList: list }, () => {
          inp.value = "";
          renderIgnoreList(list);
          renderSummary(current.format("ddd MMM DD YYYY"));
        });
      });
    };

    document.getElementById("addIgnore")?.addEventListener("click", addIg);
    document.getElementById("ignoreInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") addIg();
    });

    document
      .getElementById("badgeModeSelect")
      ?.addEventListener("change", (e) => {
        chrome.storage.local.set({ badgeMode: e.target.value });
      });

    document
      .getElementById("autoCatToggle")
      ?.addEventListener("change", (e) => {
        chrome.storage.local.set({ autoCategorize: e.target.checked }, () => {
          renderSettings();
          renderSummary(current.format("ddd MMM DD YYYY"));
        });
      });

    document
      .getElementById("pauseTrackingToggle")
      ?.addEventListener("change", (e) => {
        chrome.storage.local.set({ trackingPaused: e.target.checked }, () =>
          refreshLivePill(),
        );
      });
  }

  function renderSettings() {
    const today = current.format("ddd MMM DD YYYY");
    chrome.storage.local.get(
      [
        today,
        "ignoreList",
        "siteLabels",
        "dailyLimitHours",
        "badgeMode",
        "autoCategorize",
        "trackingPaused",
        "theme",
        "accentColor",
      ],
      (data) => {
        const tabData = data[today] || {};
        const siteLabels = data.siteLabels || {};
        const limitH = data.dailyLimitHours || 6;
        const autoCat = data.autoCategorize !== false;

        const sl = document.getElementById("dailyLimitSlider");
        if (sl) sl.value = limitH;
        const lv = document.getElementById("dailyLimitValue");
        if (lv) lv.textContent = `${limitH}h`;

        const bm = document.getElementById("badgeModeSelect");
        if (bm) bm.value = data.badgeMode || "time";
        const ac = document.getElementById("autoCatToggle");
        if (ac) ac.checked = autoCat;
        const pt = document.getElementById("pauseTrackingToggle");
        if (pt) pt.checked = !!data.trackingPaused;

        markActiveAppearance(
          data.theme || "light",
          data.accentColor || "indigo",
        );

        const days = getLastNDayKeys(30);
        chrome.storage.local.get(days, (dayData) => {
          const streak = computeStreakFromData(
            days,
            dayData,
            data.ignoreList || [],
            limitH * 3600000,
          );
          const sc = document.getElementById("streakCount");
          if (sc) sc.textContent = String(streak);
        });

        renderIgnoreList(data.ignoreList || []);
        renderSiteLabels(tabData, siteLabels, autoCat);
      },
    );
  }

  function renderIgnoreList(list) {
    const ul = document.getElementById("ignoreList");
    if (!ul) return;
    ul.innerHTML = list
      .map(
        (d) =>
          `<li class="tag-item"><span>${escapeHtml(d)}</span><button data-d="${escapeHtml(d)}" aria-label="Remove ${escapeHtml(d)}">✕</button></li>`,
      )
      .join("");
    ul.querySelectorAll("button").forEach((btn) =>
      btn.addEventListener("click", () => {
        chrome.storage.local.get("ignoreList", ({ ignoreList }) => {
          const u = (ignoreList || []).filter((x) => x !== btn.dataset.d);
          chrome.storage.local.set({ ignoreList: u }, () => {
            renderIgnoreList(u);
            renderSummary(current.format("ddd MMM DD YYYY"));
          });
        });
      }),
    );
  }

  function renderSiteLabels(tabData, savedLabels, autoCat) {
    const c = document.getElementById("siteLabels");
    if (!c) return;
    const domains = Object.keys(tabData).sort(
      (a, b) => (tabData[b]?.runtime || 0) - (tabData[a]?.runtime || 0),
    );
    if (!domains.length) {
      c.innerHTML = `<p style="color:var(--text-muted);font-size:1.2rem">No sites tracked for this day yet.</p>`;
      return;
    }
    c.innerHTML = domains
      .map((dom) => {
        const eff = getEffectiveLabel(dom, savedLabels, autoCat);
        const isAuto = autoCat && isSmartAutoLabel(dom, savedLabels);
        const safe = escapeHtml(dom);
        return `
        <div class="site-label-row">
          <img src="${logoUrl(dom)}" style="width:16px;height:16px;border-radius:3px" alt=""/>
          <span class="site-label-domain" title="${safe}">${safe}${isAuto ? ' <small style="color:var(--text-muted)">(auto)</small>' : ""}</span>
          <select class="label-select" data-domain="${safe}" aria-label="Productivity label for ${safe}">
            <option value="productive"  ${eff === "productive" ? "selected" : ""}>Productive</option>
            <option value="neutral"     ${eff === "neutral" ? "selected" : ""}>Neutral</option>
            <option value="distracting" ${eff === "distracting" ? "selected" : ""}>Distracting</option>
          </select>
        </div>`;
      })
      .join("");

    c.querySelectorAll(".label-select").forEach((sel) =>
      sel.addEventListener("change", () => {
        chrome.storage.local.get("siteLabels", ({ siteLabels }) => {
          const u = { ...(siteLabels || {}), [sel.dataset.domain]: sel.value };
          chrome.storage.local.set({ siteLabels: u }, () => {
            if (chrome.runtime.lastError) return;
            sel.closest(".site-label-row").querySelector("small")?.remove();
            renderSummary(current.format("ddd MMM DD YYYY"));
          });
        });
      }),
    );
  }

  function setupExport() {
    document.getElementById("exportCSV")?.addEventListener("click", () => {
      const keys = getLastNDayKeys(90).reverse();
      chrome.storage.local.get(keys, (data) => {
        let csv = "Date,Domain,Runtime (ms),Runtime (min),Sessions\n";
        keys.forEach((k) =>
          Object.entries(data[k] || {}).forEach(([dom, v]) => {
            csv += `"${k}","${dom.replace(/"/g, '""')}",${v.runtime || 0},${((v.runtime || 0) / 60000).toFixed(1)},${v.sessions || 1}\n`;
          }),
        );
        download("tab-tracker.csv", csv, "text/csv");
      });
    });

    document.getElementById("exportJSON")?.addEventListener("click", () => {
      const keys = getLastNDayKeys(90).reverse();
      chrome.storage.local.get(keys, (data) => {
        const out = {};
        keys.forEach((k) => {
          if (data[k]) out[k] = data[k];
        });
        download(
          "tab-tracker.json",
          JSON.stringify(out, null, 2),
          "application/json",
        );
      });
    });

    document.getElementById("clearAllData")?.addEventListener("click", () => {
      if (
        !confirm("Delete ALL browsing history and settings? Cannot be undone.")
      )
        return;
      chrome.storage.local.clear(() => {
        renderSummary(current.format("ddd MMM DD YYYY"));
        renderSettings();
      });
    });
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setupStorageSync() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.trackingPaused) refreshLivePill();
      if (changes.inboxNotifications) renderNotifications();
      if (changes.pomoStats) updatePomoDonePill(changes.pomoStats.newValue);
      if (changes.theme || changes.accentColor) {
        chrome.storage.local.get(
          ["theme", "accentColor"],
          ({ theme, accentColor }) => {
            applyAppearance(theme || "light", accentColor || "indigo");
            markActiveAppearance(theme || "light", accentColor || "indigo");
          },
        );
      }
      if (
        changes.siteLimits ||
        changes.blockSites ||
        changes.siteLabels ||
        changes.ignoreList ||
        changes.dailyLimitHours
      ) {
        const summaryPanel = document.getElementById("tab-summary");
        if (summaryPanel && !summaryPanel.classList.contains("hidden")) {
          renderSummary(current.format("ddd MMM DD YYYY"));
        }
      }
    });
  }

  function renderDayTimeline(hourlyDay, isToday) {
    const el = document.getElementById("dayTimeline");
    if (!el) return;
    const hours = hourlyDay || {};
    const nowHr = new Date().getHours();
    const vals = Array.from({ length: 24 }, (_, h) => hours[String(h).padStart(2, "0")] ?? hours[h] ?? 0);
    const peak = Math.max(...vals);
    const maxVal = Math.max(peak, 15 * 60000);
    document.getElementById("hourlyPeak").textContent = peak
      ? formatHourLabel(vals.indexOf(peak)) + " · " + fmtMsShort(peak)
      : "";

    el.innerHTML = vals
      .map((ms, h) => {
        const ratio = ms / maxVal;
        let cls = "day-timeline-seg";
        if (ms > 0) {
          cls +=
            ratio >= 0.6
              ? " active-high"
              : ratio >= 0.25
                ? " active-med"
                : " active-low";
        }
        if (isToday && h === nowHr) cls += " is-now";
        const duration = ms < 60000 ? fmtMs(ms) : fmtMsShort(ms);
        return `<span class="${cls}" style="height:${Math.max(8, ratio * 100)}%" title="${formatHourLabel(h)}: ${duration}"></span>`;
      })
      .join("");
  }

  function setupExtraFeatures() {
    document
      .getElementById("copySummaryBtn")
      ?.addEventListener("click", copyDailySummary);

    const breakSel = document.getElementById("breakReminderSelect");
    if (breakSel) {
      chrome.storage.local.get("breakReminderMin", ({ breakReminderMin }) => {
        breakSel.value = String(breakReminderMin || 0);
      });
      breakSel.addEventListener("change", () => {
        const val = parseInt(breakSel.value, 10) || 0;
        chrome.storage.local.set({ breakReminderMin: val }, () => {
          showQuickToast(
            val > 0
              ? `Break reminder set for every ${val}m`
              : "Break reminder turned off",
          );
        });
      });
    }
  }

  function copyDailySummary() {
    const key = current.format("ddd MMM DD YYYY");
    chrome.storage.local.get([key, "ignoreList"], (data) => {
      const tabData = data[key] || {};
      const ignored = data.ignoreList || [];
      const entries = Object.entries(tabData)
        .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
        .sort((a, b) => (b[1].runtime || 0) - (a[1].runtime || 0));

      const total = entries.reduce((s, [, v]) => s + (v.runtime || 0), 0);
      const top5 = entries
        .slice(0, 5)
        .map(([d, v], i) => `${i + 1}. ${d} — ${fmtMs(v.runtime || 0)}`)
        .join("\n");

      const text = `Tab Time Tracker (${dayLabel()})\nTotal: ${fmtMs(total)} across ${entries.length} sites\n${top5 || "No activity tracked."}`;
      navigator.clipboard?.writeText(text).then(
        () => showQuickToast("Daily summary copied ✓"),
        () => showQuickToast("Could not copy to clipboard"),
      );
    });
  }

  function showQuickToast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.remove("error");
    t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  const expandedNotifs = new Set();

  function setupNotifications() {
    const overlay = document.getElementById("notifOverlay");
    const openBtn = document.getElementById("notifBtn");
    const closeBtn = document.getElementById("notifClose");
    const markAllBtn = document.getElementById("notifMarkAll");
    const list = document.getElementById("notifList");

    const openDrawer = () => {
      if (!overlay) return;
      overlay.classList.remove("hidden");
      overlay.inert = false;
      renderNotifications();
    };

    const closeDrawer = () => {
      if (!overlay) return;
      overlay.classList.add("hidden");
      overlay.inert = true;
    };

    openBtn?.addEventListener("click", openDrawer);
    closeBtn?.addEventListener("click", closeDrawer);
    overlay?.addEventListener("click", (e) => {
      if (e.target === overlay) closeDrawer();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.classList.contains("hidden")) {
        closeDrawer();
      }
    });
    window.addEventListener("ttt:open-notifications", openDrawer);

    markAllBtn?.addEventListener("click", () => {
      chrome.storage.local.get("inboxNotifications", ({ inboxNotifications = [] }) => {
        const next = inboxNotifications.map((n) => ({ ...n, read: true }));
        chrome.storage.local.set({ inboxNotifications: next }, renderNotifications);
      });
    });

    list?.addEventListener("click", (e) => {
      const card = e.target.closest(".notif-card");
      if (!card) return;
      const id = card.dataset.id;

      if (e.target.closest(".notif-detail-toggle")) {
        if (expandedNotifs.has(id)) expandedNotifs.delete(id);
        else expandedNotifs.add(id);
        markNotifRead(id);
        return;
      }

      if (e.target.closest(".notif-dismiss-btn")) {
        chrome.storage.local.get(
          ["inboxNotifications", "dismissedNotifIds"],
          ({ inboxNotifications = [], dismissedNotifIds = [] }) => {
            const next = inboxNotifications.filter((n) => n.id !== id);
            const dismissed = dismissedNotifIds.includes(id)
              ? dismissedNotifIds
              : [...dismissedNotifIds, id].slice(-50);
            chrome.storage.local.set(
              { inboxNotifications: next, dismissedNotifIds: dismissed },
              renderNotifications,
            );
          },
        );
        return;
      }

      markNotifRead(id);
    });

    seedInitialNotifications().then(renderNotifications);
  }

  function markNotifRead(id) {
    chrome.storage.local.get("inboxNotifications", ({ inboxNotifications = [] }) => {
      let changed = false;
      const next = inboxNotifications.map((n) => {
        if (n.id === id && !n.read) {
          changed = true;
          return { ...n, read: true };
        }
        return n;
      });
      if (changed) {
        chrome.storage.local.set({ inboxNotifications: next }, renderNotifications);
      } else {
        renderNotifications();
      }
    });
  }

  async function seedInitialNotifications() {
    const { inboxNotifications } = await chrome.storage.local.get("inboxNotifications");
    if (Array.isArray(inboxNotifications) && inboxNotifications.length > 0) return;

    const ver = chrome.runtime.getManifest?.().version || "";
    const initial = [
      {
        id: `release_v${ver}`,
        category: "update",
        title: `Welcome to Tab Time Tracker v${ver}`,
        body: "A simpler layout with the most-used controls up front and advanced options tucked away.",
        details: [
          "Today shows your total time, top sites and productivity at a glance.",
          "Focus has the Pomodoro timer, site blocking and limits.",
          "Settings groups preferences by General, Sites, Widgets and Data & sync.",
        ],
        ts: Date.now(),
        read: false,
      },
      {
        id: "notice_privacy_local",
        category: "notice",
        title: "Privacy & Local Storage Notice",
        body: "All browsing activity stays 100% locally on your device unless you export or sync manually.",
        details: [
          "You can export CSV/JSON backups anytime from Settings → Your data.",
          "Use Quick Command (/) for fast keyboard actions like /focus 25 or /updates.",
        ],
        ts: Date.now() - 3600000,
        read: false,
      },
    ];
    await chrome.storage.local.set({ inboxNotifications: initial });
  }

  function renderNotifications() {
    const list = document.getElementById("notifList");
    const badge = document.getElementById("notifBadge");
    const unreadPill = document.getElementById("notifUnreadPill");

    chrome.storage.local.get("inboxNotifications", ({ inboxNotifications = [] }) => {
      const unreadCount = inboxNotifications.filter((n) => !n.read).length;

      if (badge) {
        badge.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
        badge.classList.toggle("hidden", unreadCount === 0);
      }
      if (unreadPill) {
        unreadPill.textContent = `${unreadCount} new`;
        unreadPill.classList.toggle("hidden", unreadCount === 0);
      }

      if (!list) return;
      const items = inboxNotifications;

      if (!items.length) {
        list.innerHTML = `<div class="notif-empty">No notifications yet.</div>`;
        return;
      }

      const tagLabel = { update: "Update", notice: "Notice", alert: "Alert" };
      list.innerHTML = items
        .map((n) => {
          const cat = n.category || "notice";
          const isOpen = expandedNotifs.has(n.id);
          const hasDetails = Array.isArray(n.details) && n.details.length > 0;
          const timeStr = n.ts ? dayjs(n.ts).format("MMM D, HH:mm") : "";
          return `
            <article class="notif-card ${n.read ? "" : "unread"}" data-id="${escapeHtml(n.id)}">
              <div class="notif-card-top">
                <span class="notif-tag ${escapeHtml(cat)}">${tagLabel[cat] || "Notice"}</span>
                <span class="notif-time">
                  ${n.read ? "" : '<span class="notif-unread-dot" title="Unread"></span>'}
                  ${escapeHtml(timeStr)}
                </span>
              </div>
              <div class="notif-title">${escapeHtml(n.title || "")}</div>
              <div class="notif-body">${escapeHtml(n.body || "")}</div>
              ${
                isOpen && hasDetails
                  ? `<div class="notif-details"><ul>${n.details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul></div>`
                  : ""
              }
              <div class="notif-card-foot">
                ${
                  hasDetails
                    ? `<button type="button" class="notif-detail-toggle">${isOpen ? "Hide details" : "View details"} <i aria-hidden="true" class="lucide-icon ${isOpen ? "lucide-chevron-up" : "lucide-chevron-down"}"></i></button>`
                    : "<span></span>"
                }
                <button type="button" class="notif-dismiss-btn" title="Dismiss">Dismiss</button>
              </div>
            </article>
          `;
        })
        .join("");
    });
  }

  function getEffectiveLimit(defaultHours, rule) {
    if (!rule || !rule.start || !rule.end || !rule.limitHours)
      return defaultHours;
    const now = new Date();
    const [sh, sm] = rule.start.split(":").map(Number);
    const [eh, em] = rule.end.split(":").map(Number);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (startMin <= endMin) {
      return nowMin >= startMin && nowMin < endMin
        ? rule.limitHours
        : defaultHours;
    }
    return nowMin >= startMin || nowMin < endMin
      ? rule.limitHours
      : defaultHours;
  }

  function findSiteLimit(domain, limits) {
    if (limits[domain]) return limits[domain];
    for (const [k, v] of Object.entries(limits)) {
      if (domainMatches(domain, k)) return v;
    }
    return 0;
  }

  function dayLabel() {
    if (current.isSame(dayjs(), "day")) return "Today";
    if (current.isSame(dayjs().subtract(1, "day"), "day")) return "Yesterday";
    return current.format("MMM D");
  }

  function formatHourLabel(h) {
    if (h === 0) return "12 AM";
    if (h === 12) return "12 PM";
    return h < 12 ? `${h} AM` : `${h - 12} PM`;
  }

  function fmtMs(ms) {
    const s = Math.floor(ms / 1000) % 60;
    const m = Math.floor(ms / 60000) % 60;
    const h = Math.floor(ms / 3600000);
    return (
      [h ? `${h}h` : "", m ? `${m}m` : "", `${s}s`].filter(Boolean).join(" ") ||
      "0s"
    );
  }

  function fmtMsShort(ms) {
    if (ms > 0 && ms < 60000) return fmtMs(ms);
    const m = Math.floor(ms / 60000) % 60;
    const h = Math.floor(ms / 3600000);
    return h ? `${h}h ${m}m` : `${m}m`;
  }

  function getLastNDayKeys(n) {
    return Array.from({ length: n }, (_, i) =>
      dayjs().subtract(i, "day").format("ddd MMM DD YYYY"),
    );
  }

  function logoUrl(d) {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=64`;
  }

  function escapeHtml(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }
});
