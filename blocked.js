import { applyAppearance, normalizeDomain } from "./components/smart-labels.js";

const QUOTES = [
  "Where attention goes, energy flows.",
  "Deep work is the superpower of the 21st century.",
  "Protect your focus like your most valuable asset — because it is.",
  "A few minutes of distraction can cost twenty minutes of flow.",
  "Future you will thank present you for closing this tab.",
];

const params = new URLSearchParams(location.search);
const domain = params.get("domain") || "this site";
const reason = params.get("reason") || "focus";
const used = params.get("used");
const limit = params.get("limit");
const targetUrl =
  params.get("url") || (domain !== "this site" ? `https://${domain}` : "");

document.getElementById("blockedDomain").textContent =
  normalizeDomain(domain) || domain;
document.getElementById("blockedQuote").textContent =
  `"${QUOTES[Math.floor(Math.random() * QUOTES.length)]}"`;

const orb = document.getElementById("shieldOrb");
const badge = document.getElementById("blockedReasonBadge");
const msg = document.getElementById("blockedMsg");
const timerPill = document.getElementById("blockedTimerPill");
const countdown = document.getElementById("blockedCountdown");

if (reason === "limit") {
  orb.classList.add("limit");
  orb.innerHTML = '<i aria-hidden="true" class="lucide-icon lucide-hourglass"></i>';
  badge.innerHTML =
    '<i aria-hidden="true" class="lucide-icon lucide-gauge"></i> Daily Site Cap Reached';
  msg.textContent =
    used && limit
      ? `You've spent ${used}m on ${normalizeDomain(domain)} today (limit: ${limit}m).`
      : `You've reached your daily time limit for ${normalizeDomain(domain)}.`;
} else if (reason === "weekly") {
  badge.innerHTML =
    '<i aria-hidden="true" class="lucide-icon lucide-calendar-check"></i> Weekly Block Active';
  msg.textContent = "This site is on your focus list and you’re inside your scheduled blocking hours.";
} else if (reason === "calendar") {
  badge.innerHTML =
    '<i aria-hidden="true" class="lucide-icon lucide-calendar-check"></i> Calendar Meeting Focus';
  msg.textContent =
    "Distracting sites are automatically blocked during your scheduled event.";
} else {
  badge.innerHTML =
    '<i aria-hidden="true" class="lucide-icon lucide-crosshair"></i> Focus Session Active';
  msg.textContent = "Stay locked in. This site is on your focus blocklist.";
}

chrome.storage.local.get(
  ["theme", "accentColor", "focusMode"],
  ({ theme, accentColor, focusMode }) => {
    applyAppearance(theme || "light", accentColor || "indigo");

    if (focusMode?.active && focusMode.endTime && (reason === "focus" || reason === "calendar")) {
      timerPill.classList.remove("hidden");
      const tick = () => {
        const rem = Math.max(0, focusMode.endTime - Date.now());
        if (rem === 0) {
          countdown.textContent = "Done!";
          return;
        }
        const m = Math.floor(rem / 60000);
        const s = Math.floor((rem % 60000) / 1000);
        countdown.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      };
      tick();
      setInterval(tick, 1000);
    }
  },
);

document.getElementById("openDashBtn").addEventListener("click", () => {
  location.href = chrome.runtime.getURL("dashboard.html");
});

document.getElementById("closeTabBtn").addEventListener("click", () => {
  chrome.tabs.getCurrent((tab) => {
    if (tab?.id) chrome.tabs.remove(tab.id);
    else window.close();
  });
});

document.getElementById("snoozeBtn").addEventListener("click", async () => {
  const norm = normalizeDomain(domain);
  const { siteSnoozes } = await chrome.storage.local.get("siteSnoozes");
  const updated = { ...(siteSnoozes || {}), [norm]: Date.now() + 5 * 60000 };
  await chrome.storage.local.set({ siteSnoozes: updated });
  if (
    targetUrl &&
    (targetUrl.startsWith("http://") || targetUrl.startsWith("https://"))
  ) {
    location.href = targetUrl;
  } else {
    history.back();
  }
});
