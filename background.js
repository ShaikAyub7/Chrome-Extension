import { normalizeDomain, domainMatches } from "./components/smart-labels.js";

const HEARTBEAT_ALARM = "trackingHeartbeat";
const MIDNIGHT_ALARM = "midnight";
const POMO_ALARM = "pomoEnd";
const CALENDAR_ALARM = "calendarCheck";
const MAX_GAP_MS = 10 * 60 * 1000;

let memState = {
  initialized: false,
  activeDomain: null,
  activeTabId: null,
  lastTimestamp: 0,
  pausedByBlur: false,
  notifiedToday: null,
  perSiteNotified: {},
};

let intervalId = null;
let lockChain = Promise.resolve();
let lastPopupPing = 0;

function withLock(fn) {
  const next = lockChain.then(fn, fn);
  lockChain = next.catch(() => {});
  return next;
}

function todayKey() {
  return new Date().toDateString();
}

function getMidnight() {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function isTrackableUrl(url) {
  if (!url) return false;
  return url.startsWith("http://") || url.startsWith("https://");
}

function extractDomain(url) {
  if (!isTrackableUrl(url)) return null;
  try {
    const u = new URL(url);
    return u.hostname || null;
  } catch {
    return null;
  }
}

async function isBrowserFocused() {
  if (Date.now() - lastPopupPing < 3500) return true;
  try {
    if (chrome.runtime.getContexts) {
      const ctxs = await chrome.runtime.getContexts({
        contextTypes: ["POPUP"],
      });
      if (ctxs && ctxs.length > 0) return true;
    }
  } catch {}
  try {
    const wins = await chrome.windows.getAll({
      windowTypes: ["normal", "popup", "devtools", "app"],
    });
    return wins.some((w) => w.focused);
  } catch {
    return true;
  }
}

// ─── Session state persistence (survives MV3 service worker sleep) ───────────
async function ensureState() {
  if (memState.initialized) return memState;
  try {
    const res = await chrome.storage.session.get("trackingState");
    if (res?.trackingState) {
      memState = { ...memState, ...res.trackingState, initialized: true };
    } else {
      memState.initialized = true;
    }
  } catch {
    memState.initialized = true;
  }
  return memState;
}

async function saveState() {
  try {
    await chrome.storage.session.set({
      trackingState: {
        activeDomain: memState.activeDomain,
        activeTabId: memState.activeTabId,
        lastTimestamp: memState.lastTimestamp,
        pausedByBlur: memState.pausedByBlur,
        notifiedToday: memState.notifiedToday,
        perSiteNotified: memState.perSiteNotified,
      },
    });
  } catch {}
}

// ─── Effective limit (considers work-hours schedule) ──────────────────────────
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
  return nowMin >= startMin || nowMin < endMin ? rule.limitHours : defaultHours;
}

// ─── Core tracking flush (must run inside withLock) ──────────────────────────
async function flushRuntimeUnsafe(now = Date.now(), checkFocus = true) {
  await ensureState();
  if (!memState.activeDomain || !memState.lastTimestamp) {
    memState.lastTimestamp = now;
    await saveState();
    return;
  }

  if (checkFocus) {
    const focused = await isBrowserFocused();
    if (!focused) {
      memState.lastTimestamp = now;
      memState.pausedByBlur = true;
      await saveState();
      return;
    }
    memState.pausedByBlur = false;
  }

  const elapsed = now - memState.lastTimestamp;
  const domain = memState.activeDomain;
  memState.lastTimestamp = now;
  await saveState();

  if (elapsed <= 0 || elapsed > MAX_GAP_MS) return;

  const today = todayKey();
  const hourKey = String(new Date(now).getHours()).padStart(2, "0");

  const data = await chrome.storage.local.get([
    today,
    "hourlyUsage",
    "dailyLimitHours",
    "ignoreList",
    "siteLimits",
    "scheduleRule",
    "trackingPaused",
    "strictSiteLimits",
    "siteSnoozes",
    "focusMode",
    "badgeMode",
  ]);

  if (data.trackingPaused) {
    await updateBadge(data, 0);
    return;
  }

  const ignored = data.ignoreList || [];
  if (ignored.some((d) => domainMatches(domain, d))) {
    await updateBadge(data);
    return;
  }

  const tabData = data[today] || {};
  if (tabData[domain]) {
    tabData[domain].runtime = (tabData[domain].runtime || 0) + elapsed;
  } else {
    tabData[domain] = { runtime: elapsed, sessions: 1 };
  }

  // Update hourly usage (prune > 35 days old)
  const hourlyUsage = data.hourlyUsage || {};
  if (!hourlyUsage[today]) hourlyUsage[today] = {};
  hourlyUsage[today][hourKey] = (hourlyUsage[today][hourKey] || 0) + elapsed;

  const hourlyKeys = Object.keys(hourlyUsage);
  if (hourlyKeys.length > 40) {
    const cutoff = Date.now() - 36 * 86400000;
    for (const k of hourlyKeys) {
      const t = Date.parse(k);
      if (!Number.isNaN(t) && t < cutoff) delete hourlyUsage[k];
    }
  }

  await chrome.storage.local.set({ [today]: tabData, hourlyUsage });

  const limitHours = getEffectiveLimit(
    data.dailyLimitHours || 6,
    data.scheduleRule,
  );
  const totalRuntime = Object.entries(tabData)
    .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
    .reduce((s, [, v]) => s + (v.runtime || 0), 0);

  checkDailyLimit(totalRuntime, limitHours, today);
  const siteExceeded = checkPerSiteLimit(
    domain,
    tabData,
    data.siteLimits || {},
    today,
  );

  if (siteExceeded && data.strictSiteLimits && memState.activeTabId) {
    const snoozes = data.siteSnoozes || {};
    const norm = normalizeDomain(domain);
    if (!(snoozes[norm] && snoozes[norm] > now)) {
      const limitMin = findSiteLimit(domain, data.siteLimits || {});
      const usedMin = Math.floor(getSiteRuntime(domain, tabData) / 60000);
      redirectToBlocked(memState.activeTabId, {
        domain,
        reason: "limit",
        used: usedMin,
        limit: limitMin,
        url: `https://${domain}`,
      });
    }
  }

  await updateBadge({ ...data, [today]: tabData }, totalRuntime, limitHours);
}

function findSiteLimit(domain, limits) {
  if (limits[domain]) return limits[domain];
  for (const [k, v] of Object.entries(limits)) {
    if (domainMatches(domain, k)) return v;
  }
  return 0;
}

function getSiteRuntime(domain, tabData) {
  let total = 0;
  for (const [k, v] of Object.entries(tabData)) {
    if (domainMatches(domain, k)) total += v?.runtime || 0;
  }
  return total;
}

// ─── Notifications ───────────────────────────────────────────────────────────
function checkDailyLimit(totalMs, limitHours, today) {
  const limitMs = limitHours * 3600000;
  if (memState.notifiedToday === today || totalMs < limitMs) return;
  memState.notifiedToday = today;
  saveState();
  chrome.notifications.create("dailyLimit", {
    type: "basic",
    iconUrl: "images/image.png",
    title: "Daily Browsing Limit Reached",
    message: `You've reached your ${limitHours}h daily browsing limit. Time for a break!`,
    priority: 2,
  });
}

function checkPerSiteLimit(domain, tabData, limits, today) {
  const capMin = findSiteLimit(domain, limits);
  if (!capMin) return false;
  const runtimeMs = getSiteRuntime(domain, tabData);
  const capMs = capMin * 60000;
  if (runtimeMs < capMs) return false;

  const norm = normalizeDomain(domain);
  const notKey = `${norm}_${today}`;
  if (!memState.perSiteNotified[notKey]) {
    memState.perSiteNotified[notKey] = true;
    saveState();
    chrome.notifications.create(`site_${norm}`, {
      type: "basic",
      iconUrl: "images/image.png",
      title: `Time limit reached: ${norm}`,
      message: `You've hit your ${capMin}-minute daily cap for ${norm}.`,
      priority: 1,
    });
  }
  return true;
}

// ─── Toolbar Badge ───────────────────────────────────────────────────────────
async function updateBadge(
  cachedData = null,
  precomputedTotal = null,
  precomputedLimit = null,
) {
  try {
    const today = todayKey();
    const data =
      cachedData ||
      (await chrome.storage.local.get([
        today,
        "dailyLimitHours",
        "ignoreList",
        "scheduleRule",
        "trackingPaused",
        "focusMode",
        "badgeMode",
      ]));

    if (data.trackingPaused) {
      await chrome.action.setBadgeText({ text: "⏸" });
      await chrome.action.setBadgeBackgroundColor({ color: "#64748b" });
      return;
    }

    const fm = data.focusMode;
    if (fm?.active && fm.endTime && fm.endTime > Date.now()) {
      const remMin = Math.max(1, Math.ceil((fm.endTime - Date.now()) / 60000));
      await chrome.action.setBadgeText({ text: `${remMin}m` });
      await chrome.action.setBadgeBackgroundColor({ color: "#12945a" });
      return;
    }

    const mode = data.badgeMode || "time";
    if (mode === "off") {
      await chrome.action.setBadgeText({ text: "" });
      return;
    }

    const ignored = data.ignoreList || [];
    const tabData = data[today] || {};
    const totalMs =
      precomputedTotal !== null
        ? precomputedTotal
        : Object.entries(tabData)
            .filter(([d]) => !ignored.some((ig) => domainMatches(d, ig)))
            .reduce((s, [, v]) => s + (v.runtime || 0), 0);

    const limitHours =
      precomputedLimit ??
      getEffectiveLimit(data.dailyLimitHours || 6, data.scheduleRule);
    const limitMs = limitHours * 3600000;
    const pct = limitMs > 0 ? Math.round((totalMs / limitMs) * 100) : 0;

    let text = "";
    if (mode === "percent") {
      text = totalMs > 0 ? `${Math.min(pct, 999)}%` : "";
    } else {
      const totalMin = Math.floor(totalMs / 60000);
      if (totalMin >= 60) {
        text = `${(totalMin / 60).toFixed(1)}h`;
      } else if (totalMin > 0) {
        text = `${totalMin}m`;
      } else if (totalMs > 0) {
        text = "<1m";
      }
    }

    const color = pct >= 100 ? "#e5384a" : pct >= 75 ? "#d97706" : "#5b4bf0";
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color });
  } catch {}
}

// ─── Blocking (Focus Mode + Strict Per-Site Limits) ──────────────────────────
function redirectToBlocked(tabId, params) {
  if (!tabId) return;
  const qs = new URLSearchParams({
    domain: params.domain || "",
    reason: params.reason || "focus",
    used: String(params.used ?? ""),
    limit: String(params.limit ?? ""),
    url: params.url || "",
  });
  const blockedUrl = chrome.runtime.getURL(`blocked.html?${qs.toString()}`);
  chrome.tabs.update(tabId, { url: blockedUrl }).catch(() => {});
}

async function checkBlockingForTab(tabId, url) {
  if (!isTrackableUrl(url)) return false;
  const domain = extractDomain(url);
  if (!domain) return false;
  const norm = normalizeDomain(domain);
  const now = Date.now();
  const today = todayKey();

  const data = await chrome.storage.local.get([
    today,
    "focusMode",
    "blockSites",
    "siteLimits",
    "strictSiteLimits",
    "siteSnoozes",
  ]);

  const snoozes = data.siteSnoozes || {};
  if (snoozes[norm] && snoozes[norm] > now) return false;

  const fm = data.focusMode;
  if (fm?.active) {
    if (fm.endTime && now > fm.endTime) {
      await handleFocusComplete();
    } else {
      const blocked = fm.blocked || data.blockSites || [];
      if (blocked.some((b) => domainMatches(domain, b))) {
        redirectToBlocked(tabId, {
          domain,
          reason: fm.calendarTriggered ? "calendar" : "focus",
          url,
        });
        return true;
      }
    }
  }

  if (data.strictSiteLimits) {
    const capMin = findSiteLimit(domain, data.siteLimits || {});
    if (capMin > 0) {
      const tabData = data[today] || {};
      const usedMs = getSiteRuntime(domain, tabData);
      if (usedMs >= capMin * 60000) {
        redirectToBlocked(tabId, {
          domain,
          reason: "limit",
          used: Math.floor(usedMs / 60000),
          limit: capMin,
          url,
        });
        return true;
      }
    }
  }

  return false;
}

// ─── Session counting & active tab switching ─────────────────────────────────
async function incrementSessionUnsafe(domain) {
  const today = todayKey();
  const data = await chrome.storage.local.get([
    today,
    "ignoreList",
    "trackingPaused",
  ]);
  if (data.trackingPaused) return;
  if ((data.ignoreList || []).some((d) => domainMatches(domain, d))) return;

  const tabData = data[today] || {};
  if (tabData[domain]) {
    tabData[domain].sessions = (tabData[domain].sessions || 1) + 1;
  } else {
    tabData[domain] = { runtime: 0, sessions: 1 };
  }
  await chrome.storage.local.set({ [today]: tabData });
}

function startIntervalLoop() {
  if (intervalId) clearInterval(intervalId);
  intervalId = setInterval(() => {
    withLock(async () => {
      await ensureState();
      if (!memState.activeDomain) return;
      await flushRuntimeUnsafe(Date.now(), true);
    });
  }, 1000);
}

async function activateTabUnsafe(tab) {
  await ensureState();
  const now = Date.now();
  if (memState.activeDomain && !memState.pausedByBlur) {
    await flushRuntimeUnsafe(now, false);
  }
  memState.pausedByBlur = false;

  const url = tab?.url || tab?.pendingUrl || "";
  if (!tab || !isTrackableUrl(url)) {
    memState.activeDomain = null;
    memState.activeTabId = tab?.id || null;
    memState.lastTimestamp = now;
    await saveState();
    await updateBadge();
    return;
  }

  const blocked = await checkBlockingForTab(tab.id, url);
  if (blocked) {
    memState.activeDomain = null;
    memState.activeTabId = tab.id;
    memState.lastTimestamp = now;
    await saveState();
    return;
  }

  const domain = extractDomain(url);
  const prevDomain = memState.activeDomain;
  memState.activeDomain = domain;
  memState.activeTabId = tab.id;
  memState.lastTimestamp = now;
  await saveState();

  if (domain && domain !== prevDomain) {
    await incrementSessionUnsafe(domain);
  }
  startIntervalLoop();
  await updateBadge();
}

async function getCurrentActiveTab() {
  try {
    let [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (tab) return tab;
    const allActive = await chrome.tabs.query({ active: true });
    return (
      allActive.find((t) => isTrackableUrl(t.url || t.pendingUrl)) ||
      allActive[0] ||
      null
    );
  } catch {
    return null;
  }
}

function syncActiveTab() {
  return withLock(async () => {
    const tab = await getCurrentActiveTab();
    if (tab) await activateTabUnsafe(tab);
  });
}

// ─── Pomodoro completion in background ───────────────────────────────────────
async function handleFocusComplete() {
  const { focusMode, pomoStats } = await chrome.storage.local.get([
    "focusMode",
    "pomoStats",
  ]);
  if (!focusMode?.active) return;

  const today = todayKey();
  const prev = pomoStats || {
    dateKey: today,
    completedToday: 0,
    focusMinutesToday: 0,
    totalCompleted: 0,
  };
  const isSameDay = prev.dateKey === today;
  const mins = focusMode.durationMin || 25;

  const updatedStats = {
    dateKey: today,
    completedToday: (isSameDay ? prev.completedToday : 0) + 1,
    focusMinutesToday: (isSameDay ? prev.focusMinutesToday : 0) + mins,
    totalCompleted: (prev.totalCompleted || 0) + 1,
  };

  await chrome.storage.local.set({
    focusMode: { active: false, lastCompletedAt: Date.now() },
    pomoStats: updatedStats,
  });

  chrome.alarms.clear(POMO_ALARM);
  chrome.notifications.create("pomoComplete_" + Date.now(), {
    type: "basic",
    iconUrl: "images/image.png",
    title: "🎉 Focus Session Complete!",
    message: `Great work! You completed a ${mins}-minute focus session.`,
    priority: 2,
  });

  await updateBadge();
}

// ─── Chrome Event Listeners ──────────────────────────────────────────────────
chrome.tabs.onActivated.addListener((info) => {
  withLock(async () => {
    try {
      const tab = await chrome.tabs.get(info.tabId);
      await activateTabUnsafe(tab);
    } catch {}
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    withLock(async () => {
      const blocked = await checkBlockingForTab(tabId, changeInfo.url);
      if (blocked) return;
      if (tab?.active) await activateTabUnsafe(tab);
    });
    return;
  }
  if (changeInfo.status === "complete" && tab?.active) {
    withLock(async () => {
      await activateTabUnsafe(tab);
    });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  withLock(async () => {
    await ensureState();
    if (memState.activeTabId === tabId && memState.activeDomain) {
      await flushRuntimeUnsafe(Date.now(), false);
      memState.activeDomain = null;
      memState.activeTabId = null;
      await saveState();
    }
  });
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  withLock(async () => {
    await ensureState();
    const now = Date.now();
    if (windowId === chrome.windows.WINDOW_ID_NONE) {
      const focused = await isBrowserFocused();
      if (!focused) {
        if (memState.activeDomain && !memState.pausedByBlur) {
          await flushRuntimeUnsafe(now, false);
        }
        memState.pausedByBlur = true;
        memState.lastTimestamp = now;
        await saveState();
      }
    } else {
      try {
        const [tab] = await chrome.tabs.query({ active: true, windowId });
        if (tab) await activateTabUnsafe(tab);
      } catch {}
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "FLUSH_NOW") {
    lastPopupPing = Date.now();
    withLock(async () => {
      await ensureState();
      memState.pausedByBlur = false;
      if (memState.activeDomain) {
        await flushRuntimeUnsafe(Date.now(), false);
      } else {
        const tab = await getCurrentActiveTab();
        if (tab) await activateTabUnsafe(tab);
      }
    }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg?.type === "PAGE_ACTIVE" && sender?.tab?.active) {
    withLock(async () => {
      await ensureState();
      const focused = await isBrowserFocused();
      if (!focused) return;
      if (memState.activeDomain) {
        await flushRuntimeUnsafe(Date.now(), true);
      } else {
        await activateTabUnsafe(sender.tab);
      }
      startIntervalLoop();
    }).then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.focusMode) {
    const fm = changes.focusMode.newValue;
    if (fm?.active && fm.endTime) {
      chrome.alarms.create(POMO_ALARM, { when: fm.endTime });
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
        if (tabs[0]?.id && tabs[0]?.url)
          checkBlockingForTab(tabs[0].id, tabs[0].url);
      });
    } else {
      chrome.alarms.clear(POMO_ALARM);
    }
    updateBadge();
  }
  if (
    changes.badgeMode ||
    changes.trackingPaused ||
    changes.dailyLimitHours ||
    changes.scheduleRule
  ) {
    updateBadge();
  }
});

// ─── Alarms (never reset existing alarms on SW wakeup) ───────────────────────
async function ensureAlarms() {
  try {
    const hb = await chrome.alarms.get(HEARTBEAT_ALARM);
    if (!hb) {
      try {
        chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
      } catch {
        chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 1 });
      }
    }
    const mid = await chrome.alarms.get(MIDNIGHT_ALARM);
    if (!mid) {
      chrome.alarms.create(MIDNIGHT_ALARM, {
        when: getMidnight(),
        periodInMinutes: 1440,
      });
    }
    const cal = await chrome.alarms.get(CALENDAR_ALARM);
    if (!cal) {
      chrome.alarms.create(CALENDAR_ALARM, { periodInMinutes: 5 });
    }
  } catch {}
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) {
    withLock(async () => {
      await ensureState();
      if (memState.activeDomain) {
        await flushRuntimeUnsafe(Date.now(), true);
      } else {
        const tab = await getCurrentActiveTab();
        if (tab) await activateTabUnsafe(tab);
      }
    });
    return;
  }

  if (alarm.name === MIDNIGHT_ALARM) {
    withLock(async () => {
      await ensureState();
      memState.perSiteNotified = {};
      memState.notifiedToday = null;
      await saveState();
      await updateBadge();
    });
    return;
  }

  if (alarm.name === POMO_ALARM) {
    handleFocusComplete();
    return;
  }

  if (alarm.name === CALENDAR_ALARM) {
    chrome.storage.local.get(
      "calendarBlockEnabled",
      ({ calendarBlockEnabled }) => {
        if (!calendarBlockEnabled) return;
        chrome.runtime.sendMessage({ type: "CALENDAR_CHECK" }).catch(() => {});
      },
    );
  }
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarms();
  syncActiveTab();
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  syncActiveTab();
  updateBadge();
});

// Initialize on worker wake without resetting existing alarm schedules
ensureAlarms();
withLock(async () => {
  const st = await ensureState();
  if (!st.activeDomain) {
    const tab = await getCurrentActiveTab();
    if (tab) await activateTabUnsafe(tab);
  } else {
    // Flush any pending active gap since lastTimestamp, then resume 1s interval
    await flushRuntimeUnsafe(Date.now(), true);
    startIntervalLoop();
  }
  await updateBadge();
});
