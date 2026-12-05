(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, res));
  const set = (o) => new Promise((res) => chrome.storage.local.set(o, res));
  const dayKey = (d) => d.format("ddd MMM DD YYYY");

  const cleanDomain = (v) =>
    (v || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/[\/?#].*$/, "")
      .replace(/^www\./, "");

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

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle("error", isError);
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function refresh() {
    const ci = $("#calendarInput");
    const d = dayjs($("#selectedDate").textContent);
    if (!ci || isNaN(d.valueOf())) return;
    ci.value = d.format("YYYY-MM-DD");
    ci.dispatchEvent(new Event("change"));
  }

  const TABS = {
    today: "summary",
    summary: "summary",
    trends: "analytics",
    analytics: "analytics",
    focus: "focus",
    chat: "chat",
    settings: "settings",
  };

  const ACCENTS = new Set([
    "indigo",
    "emerald",
    "rose",
    "amber",
    "cyan",
    "violet",
  ]);
  const needsDomain = new Set([
    "block",
    "unblock",
    "limit",
    "unlimit",
    "ignore",
  ]);

  const EXAMPLES = [
    ["block youtube.com", "add to focus blocklist"],
    ["limit reddit.com 30", "30 min/day cap"],
    ["focus 25", "start a focus session"],
    ["pause", "pause or resume tracking"],
    ["dashboard", "open full dashboard"],
    ["daily 5", "daily limit = 5h"],
    ["accent emerald", "change accent color"],
    ["dark", "switch theme (light / dark / auto)"],
    ["updates", "open updates & notices"],
    ["export csv", "download data"],
  ];

  function parse(input) {
    const [verbRaw, ...rest] = input.trim().split(/\s+/);
    const verb = (verbRaw || "").toLowerCase();
    if (!verb) return null;

    if (TABS[verb])
      return { text: `Open <b>${verb}</b>`, run: () => goTab(TABS[verb]) };
    if (
      verb === "updates" ||
      verb === "notifications" ||
      verb === "notices" ||
      verb === "inbox"
    ) {
      return {
        text: "Open <b>Updates &amp; Notices</b>",
        run: () => window.dispatchEvent(new CustomEvent("ttt:open-notifications")),
      };
    }
    if (verb === "dev" || verb === "broadcast") {
      return {
        text: "Open <b>Developer Broadcast</b>",
        run: () => window.dispatchEvent(new CustomEvent("ttt:open-dev-broadcast")),
      };
    }
    if (verb === "navbar") {
      const style = (rest[0] || "").toLowerCase();
      if (style === "modern" || style === "classic") {
        return {
          text: `Switch navbar to <b>${style}</b>`,
          run: () => set({ navbarStyle: style }).then(() => toast(`Navbar: ${style}`)),
        };
      }
      return { error: "navbar modern · classic" };
    }
    if (verb === "dashboard" || verb === "dash") {
      return {
        text: "Open <b>Full Dashboard</b>",
        run: () =>
          chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }),
      };
    }
    if (verb === "go") {
      const t = TABS[(rest[0] || "").toLowerCase()];
      return t
        ? { text: `Open <b>${rest[0]}</b>`, run: () => goTab(t) }
        : { error: "go summary · trends · focus · settings" };
    }
    if (verb === "dark" || verb === "light" || verb === "auto") {
      return {
        text: `Switch theme to <b>${verb}</b>`,
        run: () => setTheme(verb),
      };
    }
    if (verb === "pause" || verb === "resume") {
      const p = verb === "pause";
      return {
        text: p ? "<b>Pause</b> tab tracking" : "<b>Resume</b> tab tracking",
        run: async () => {
          await set({ trackingPaused: p });
          toast(p ? "Tracking paused" : "Tracking resumed");
        },
      };
    }
    if (verb === "strict") {
      const v = (rest[0] || "").toLowerCase();
      if (v !== "on" && v !== "off") return { error: "strict on · strict off" };
      const on = v === "on";
      return {
        text: `Turn strict site limits <b>${v}</b>`,
        run: async () => {
          await set({ strictSiteLimits: on });
          const tog = $("#strictLimitToggle");
          if (tog) tog.checked = on;
          toast(`Strict limits ${v}`);
        },
      };
    }
    if (verb === "badge") {
      const m = (rest[0] || "").toLowerCase();
      const map = {
        time: "time",
        pct: "percent",
        percent: "percent",
        off: "off",
      };
      if (!map[m]) return { error: "badge time · badge pct · badge off" };
      return {
        text: `Set toolbar badge to <b>${m}</b>`,
        run: async () => {
          await set({ badgeMode: map[m] });
          const sel = $("#badgeModeSelect");
          if (sel) sel.value = map[m];
          toast(`Badge: ${m}`);
        },
      };
    }
    if (verb === "accent") {
      const a = (rest[0] || "").toLowerCase();
      if (!ACCENTS.has(a))
        return { error: `accent ${[...ACCENTS].join(" · ")}` };
      return {
        text: `Set accent color to <b>${a}</b>`,
        run: async () => {
          await set({ accentColor: a });
          toast(`Accent: ${a}`);
        },
      };
    }
    if (verb === "export") {
      const f = (rest[0] || "").toLowerCase();
      return f === "csv" || f === "json"
        ? {
            text: `Export <b>${f.toUpperCase()}</b>`,
            run: () => $(`#export${f.toUpperCase()}`)?.click(),
          }
        : { error: "export csv · export json" };
    }
    if (verb === "daily") {
      const h = parseInt(rest[0], 10);
      return h >= 1 && h <= 16
        ? { text: `Set daily limit to <b>${h}h</b>`, run: () => setDaily(h) }
        : { error: "daily <1–16 hours>" };
    }
    if (verb === "focus") {
      const m = parseInt(rest[0], 10) || 25;
      const clamped = Math.min(Math.max(m, 15), 60);
      const snap = [15, 25, 45, 60].reduce((a, b) =>
        Math.abs(b - clamped) < Math.abs(a - clamped) ? b : a,
      );
      return {
        text: `Start a <b>${snap}m</b> focus session`,
        run: () => startFocus(snap),
      };
    }

    if (needsDomain.has(verb)) {
      const d = cleanDomain(rest[0]);
      if (!d) return { error: `${verb} <site>` };
      if (verb === "limit") {
        const min = parseInt(rest[1], 10);
        if (!(min >= 1 && min <= 480))
          return { error: "limit <site> <1–480 minutes>" };
        return {
          text: `Cap <b>${d}</b> at <b>${min} min</b>/day`,
          run: () => setLimit(d, min),
        };
      }
      if (verb === "block")
        return {
          text: `Block <b>${d}</b> during focus`,
          run: () => toggleList("blockSites", d, true, "Blocked"),
        };
      if (verb === "unblock")
        return {
          text: `Unblock <b>${d}</b>`,
          run: () => toggleList("blockSites", d, false, "Unblocked"),
        };
      if (verb === "ignore")
        return {
          text: `Stop tracking <b>${d}</b>`,
          run: () => toggleList("ignoreList", d, true, "Ignored").then(refresh),
        };
      if (verb === "unlimit")
        return {
          text: `Remove limit for <b>${d}</b>`,
          run: () => setLimit(d, 0),
        };
    }
    return { error: "Unknown command — try one of the examples below" };
  }

  function goTab(tab) {
    $(`.tab-btn[data-tab="${tab}"]`)?.click();
  }
  async function setTheme(mode) {
    await set({ theme: mode });
    toast(`Theme: ${mode}`);
  }
  function setDaily(h) {
    const s = $("#dailyLimitSlider");
    if (s) {
      s.value = h;
      s.dispatchEvent(new Event("input"));
    } else {
      set({ dailyLimitHours: h });
    }
    toast(`Daily limit: ${h}h`);
  }
  async function setLimit(domain, min) {
    const { siteLimits } = await get("siteLimits");
    const u = { ...(siteLimits || {}) };
    if (min) u[domain] = min;
    else delete u[domain];
    await set({ siteLimits: u });
    toast(min ? `${domain} capped at ${min}m` : `Limit removed for ${domain}`);
  }
  async function toggleList(key, domain, add, verbed) {
    const data = await get(key);
    let list = Array.isArray(data[key]) ? data[key] : [];
    list = list.filter((x) => cleanDomain(x) !== domain);
    if (add) list.push(domain);
    const update = { [key]: list };
    if (key === "blockSites") {
      const { focusMode } = await get("focusMode");
      if (focusMode?.active) update.focusMode = { ...focusMode, blocked: list };
    }
    await set(update);
    toast(`${verbed} ${domain}`);
  }
  function startFocus(m) {
    goTab("focus");
    const preset = $(`.pomo-preset[data-min="${m}"]`);
    if (preset) preset.click();
    if (!$("#pomoTimer")?.classList.contains("running"))
      $("#pomoStart")?.click();
  }

  const overlay = $("#cmdOverlay");
  const input = $("#cmdInput");
  const preview = $("#cmdPreview");
  const list = $("#cmdList");
  let todayDomains = [];
  let selectedIdx = -1;

  async function open() {
    overlay.classList.remove("hidden");
    overlay.inert = false;
    input.value = "";
    selectedIdx = -1;
    render();
    input.focus();
    const key = dayKey(dayjs());
    const data = await get(key);
    todayDomains = Object.keys(data[key] || {});
    render();
  }
  function close() {
    if (overlay.contains(document.activeElement)) {
      $("#cmdTrigger")?.focus({ preventScroll: true });
    }
    overlay.inert = true;
    overlay.classList.add("hidden");
  }

  function fill(text) {
    input.value = text;
    selectedIdx = -1;
    input.focus();
    render();
  }

  function updateSelection() {
    const items = [...list.querySelectorAll(".cmd-item")];
    items.forEach((el, i) =>
      el.classList.toggle("selected", i === selectedIdx),
    );
    if (selectedIdx >= 0 && items[selectedIdx]) {
      items[selectedIdx].scrollIntoView({ block: "nearest" });
    }
  }

  function render() {
    const val = input.value;
    const parsed = parse(val);
    preview.classList.toggle("err", !!parsed?.error);
    preview.innerHTML = !val.trim()
      ? "Type a command and press <b>Enter</b> · <span style='color:var(--text-muted)'>↑↓ to browse</span>"
      : parsed?.error
        ? parsed.error
        : `↵ ${parsed.text}`;

    const parts = val.split(/\s+/);
    const verb = (parts[0] || "").toLowerCase();
    if (needsDomain.has(verb) && parts.length === 2) {
      const q = parts[1].toLowerCase();
      const hits = todayDomains
        .map((d) => cleanDomain(d))
        .filter((d, i, arr) => d && arr.indexOf(d) === i)
        .filter((d) => d.includes(q) && d !== q)
        .slice(0, 6);
      list.innerHTML = hits
        .map(
          (d) =>
            `<button class="cmd-item" data-fill="${verb} ${d}${verb === "limit" ? " " : ""}"><code>${d}</code><span>seen today</span></button>`,
        )
        .join("");
    } else if (!val.trim()) {
      list.innerHTML = EXAMPLES.map(
        ([c, d]) =>
          `<button class="cmd-item" data-fill="${c}"><code>${c}</code><span>${d}</span></button>`,
      ).join("");
    } else {
      list.innerHTML = "";
    }
    selectedIdx = -1;
  }

  async function execute() {
    const items = [...list.querySelectorAll(".cmd-item")];
    if (selectedIdx >= 0 && items[selectedIdx]) {
      const cmd = items[selectedIdx].dataset.fill;
      const p = parse(cmd);
      if (p && !p.error && !cmd.endsWith(" ")) {
        close();
        await p.run();
        return;
      }
      fill(cmd);
      return;
    }

    const parsed = parse(input.value);
    if (!parsed) return;
    if (parsed.error) return toast(parsed.error, true);
    close();
    await parsed.run();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#cmdTrigger")?.addEventListener("click", open);
    overlay?.addEventListener("mousedown", (e) => {
      if (e.target === overlay) close();
    });
    input?.addEventListener("input", render);
    list?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-fill]");
      if (b) fill(b.dataset.fill);
    });

    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(
        document.activeElement?.tagName,
      );
      const isOpen = !overlay.classList.contains("hidden");
      if (e.key === "Escape" && isOpen) return close();
      if (isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const items = list.querySelectorAll(".cmd-item");
        if (!items.length) return;
        e.preventDefault();
        selectedIdx =
          e.key === "ArrowDown"
            ? (selectedIdx + 1) % items.length
            : (selectedIdx - 1 + items.length) % items.length;
        return updateSelection();
      }
      if (e.key === "Enter" && isOpen) {
        e.preventDefault();
        return execute();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        return isOpen ? close() : open();
      }
      if (e.key === "/" && !typing && !isOpen) {
        e.preventDefault();
        open();
      }
    });

    const v = $("#versionLabel");
    if (v)
      v.textContent = `Tab Time Tracker v${chrome.runtime.getManifest().version}`;

    setupDateNav();
    setupRowActions();
  });

  function setupDateNav() {
    const label = $("#dateLabel");
    const prev = $("#prevDay");
    const next = $("#nextDay");
    const sel = $("#selectedDate");

    function sync() {
      const d = dayjs(sel.textContent);
      if (!sel.textContent || isNaN(d.valueOf())) return;
      const today = dayjs();
      const diff = today.startOf("day").diff(d.startOf("day"), "day");
      label.textContent =
        diff === 0 ? "Today" : diff === 1 ? "Yesterday" : d.format("MMM D");
      next.disabled = diff <= 0;
    }
    new MutationObserver(sync).observe(sel, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    sync();

    const step = (n) => {
      const d = dayjs(sel.textContent).add(n, "day");
      if (d.isAfter(dayjs(), "day")) return;
      const ci = $("#calendarInput");
      ci.value = d.format("YYYY-MM-DD");
      ci.dispatchEvent(new Event("change"));
    };
    prev?.addEventListener("click", () => step(-1));
    next?.addEventListener("click", () => step(1));
  }

  function setupRowActions() {
    const listEl = $("#tabUrls");
    if (!listEl) return;
    let openDomain = null;

    const domainOf = (box) => {
      if (box.dataset.domain) return box.dataset.domain;
      const a = box.querySelector(".site-domain a");
      try {
        return a ? new URL(a.href).hostname : null;
      } catch {
        return null;
      }
    };

    async function openRow(box, domain) {
      listEl.querySelectorAll(".site-usage-box.open").forEach((b) => {
        b.classList.remove("open");
        b.querySelector(".row-actions")?.remove();
      });
      const norm = cleanDomain(domain);
      const st = await get([
        "siteLimits",
        "blockSites",
        "ignoreList",
        "siteLabels",
      ]);
      const cap = (st.siteLimits || {})[domain] ?? (st.siteLimits || {})[norm];
      const blocked = (st.blockSites || []).some(
        (b) => cleanDomain(b) === norm,
      );
      const label =
        (st.siteLabels || {})[domain] ||
        (st.siteLabels || {})[norm] ||
        "neutral";
      const btn = (act, v, text, on, cls = "") =>
        `<button class="ra-btn ${cls} ${on ? "on" : ""}" data-act="${act}" data-v="${v}">${text}</button>`;

      const html = `
        <div class="row-actions">
          <div class="ra-group"><span class="ra-label">Limit</span>
            ${[15, 30, 45, 60].map((m) => btn("limit", m, m === 60 ? "1h" : `${m}m`, cap === m)).join("")}
            ${btn("limit", 0, "None", !cap)}
          </div>
          <div class="ra-group"><span class="ra-label">Mark</span>
            ${["productive", "neutral", "distracting"].map((l) => btn("label", l, l[0].toUpperCase() + l.slice(1), label === l)).join("")}
          </div>
          <div class="ra-group"><span class="ra-label">Site</span>
            ${btn("block", "", blocked ? "Blocked ✓" : "Block in focus", blocked, "danger")}
            ${btn("ignore", "", "Ignore", false, "danger")}
          </div>
        </div>`;
      box.classList.add("open");
      box.insertAdjacentHTML("beforeend", html);
    }

    listEl.addEventListener("click", async (e) => {
      const ab = e.target.closest(".ra-btn");
      if (ab) {
        const box = ab.closest(".site-usage-box");
        const domain = domainOf(box);
        const norm = cleanDomain(domain);
        const { act, v } = ab.dataset;
        if (act === "limit") await setLimit(norm, parseInt(v, 10));
        if (act === "label") {
          const { siteLabels } = await get("siteLabels");
          await set({ siteLabels: { ...(siteLabels || {}), [domain]: v } });
          toast(`${norm} marked ${v}`);
        }
        if (act === "block") {
          const { blockSites } = await get("blockSites");
          const isOn = (blockSites || []).some((b) => cleanDomain(b) === norm);
          await toggleList(
            "blockSites",
            norm,
            !isOn,
            isOn ? "Unblocked" : "Blocked",
          );
        }
        if (act === "ignore") {
          openDomain = null;
          await toggleList("ignoreList", norm, true, "Ignored");
          return refresh();
        }
        await openRow(box, domain);
        return;
      }

      if (e.target.closest("a, .drag-handle, .row-actions")) return;
      const box = e.target.closest(".site-usage-box");
      if (!box) return;
      const domain = domainOf(box);
      if (!domain) return;
      if (openDomain === domain) {
        openDomain = null;
        box.classList.remove("open");
        box.querySelector(".row-actions")?.remove();
      } else {
        openDomain = domain;
        await openRow(box, domain);
      }
    });

    new MutationObserver(() => {
      if (!openDomain) return;
      const box = [...listEl.querySelectorAll(".site-usage-box")].find(
        (b) => domainOf(b) === openDomain,
      );
      if (box && !box.classList.contains("open")) openRow(box, openDomain);
    }).observe(listEl, { childList: true });
  }
})();
