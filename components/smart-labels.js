export const ACCENT_PRESETS = {
  indigo: { name: "Indigo", hex: "#5b4bf0", darkHex: "#8b7dff" },
  emerald: { name: "Emerald", hex: "#0d9488", darkHex: "#2dd4bf" },
  rose: { name: "Rose", hex: "#e11d48", darkHex: "#fb7185" },
  amber: { name: "Amber", hex: "#d97706", darkHex: "#fbbf24" },
  cyan: { name: "Cyan", hex: "#0284c7", darkHex: "#38bdf8" },
  violet: { name: "Violet", hex: "#7c3aed", darkHex: "#a78bfa" },
};

export const DEFAULT_PRODUCTIVE = [
  "github.com",
  "gitlab.com",
  "bitbucket.org",
  "stackoverflow.com",
  "developer.mozilla.org",
  "docs.python.org",
  "react.dev",
  "vuejs.org",
  "typescriptlang.org",
  "npmjs.com",
  "crates.io",
  "pypi.org",
  "leetcode.com",
  "hackerrank.com",
  "codeforces.com",
  "kaggle.com",
  "colab.research.google.com",
  "jupyter.org",
  "localhost",
  "127.0.0.1",
  "docs.google.com",
  "sheets.google.com",
  "slides.google.com",
  "drive.google.com",
  "notion.so",
  "linear.app",
  "jira.atlassian.com",
  "confluence.atlassian.com",
  "figma.com",
  "miro.com",
  "trello.com",
  "asana.com",
  "clickup.com",
  "slack.com",
  "teams.microsoft.com",
  "outlook.live.com",
  "outlook.office.com",
  "mail.google.com",
  "calendar.google.com",
  "coursera.org",
  "udemy.com",
  "edx.org",
  "khanacademy.org",
  "arxiv.org",
  "scholar.google.com",
  "wikipedia.org",
  "medium.com",
  "dev.to",
  "hashnode.com",
  "vercel.com",
  "netlify.com",
  "cloudflare.com",
  "console.cloud.google.com",
  "portal.azure.com",
  "aws.amazon.com",
  "chatgpt.com",
  "claude.ai",
  "gemini.google.com",
];

export const DEFAULT_DISTRACTING = [
  "youtube.com",
  "youtu.be",
  "twitch.tv",
  "netflix.com",
  "primevideo.com",
  "disneyplus.com",
  "hulu.com",
  "hotstar.com",
  "crunchyroll.com",
  "reddit.com",
  "old.reddit.com",
  "x.com",
  "twitter.com",
  "threads.net",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "snapchat.com",
  "pinterest.com",
  "tumblr.com",
  "9gag.com",
  "buzzfeed.com",
  "imgur.com",
  "discord.com",
  "web.whatsapp.com",
  "web.telegram.org",
  "store.steampowered.com",
  "chess.com",
  "lichess.org",
  "miniclip.com",
  "amazon.com",
  "amazon.in",
  "flipkart.com",
  "ebay.com",
  "aliexpress.com",
  "espn.com",
  "cricbuzz.com",
];

export function normalizeDomain(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[\/?#].*$/, "")
    .replace(/^www\./, "");
}

export function domainMatches(hostname, target) {
  const a = normalizeDomain(hostname);
  const b = normalizeDomain(target);
  if (!a || !b) return false;
  return a === b || a.endsWith("." + b);
}

export function getEffectiveLabel(
  domain,
  userLabels = {},
  autoCategorize = true,
) {
  const norm = normalizeDomain(domain);
  if (userLabels[domain]) return userLabels[domain];
  for (const [k, v] of Object.entries(userLabels)) {
    if (normalizeDomain(k) === norm) return v;
  }
  if (!autoCategorize) return "neutral";
  if (DEFAULT_PRODUCTIVE.some((d) => domainMatches(norm, d)))
    return "productive";
  if (DEFAULT_DISTRACTING.some((d) => domainMatches(norm, d)))
    return "distracting";
  return "neutral";
}

export function isSmartAutoLabel(domain, userLabels = {}) {
  const norm = normalizeDomain(domain);
  if (userLabels[domain]) return false;
  for (const k of Object.keys(userLabels)) {
    if (normalizeDomain(k) === norm) return false;
  }
  return (
    DEFAULT_PRODUCTIVE.some((d) => domainMatches(norm, d)) ||
    DEFAULT_DISTRACTING.some((d) => domainMatches(norm, d))
  );
}

export function applyAppearance(theme = "light", accentKey = "indigo") {
  let isDark = theme === "dark";
  if (theme === "auto") {
    isDark =
      window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "");

  const preset = ACCENT_PRESETS[accentKey] || ACCENT_PRESETS.indigo;
  const accent = isDark ? preset.darkHex : preset.hex;
  const root = document.documentElement.style;
  root.setProperty("--accent", accent);
  root.setProperty("--accent-stroke", accent);
  root.setProperty("--bar-fill", accent);
  root.setProperty(
    "--accent-light",
    `color-mix(in srgb, ${accent} ${isDark ? "18%" : "13%"}, transparent)`,
  );
  return isDark;
}

export function computeMilestones({
  streak,
  totalPomo,
  prodScore,
  trackedDays,
  todayMs,
  limitMs,
}) {
  return [
    {
      id: "first-day",
      icon: "lucide-sprout",
      title: "First Steps",
      desc: "Track browsing for 1 day",
      earned: trackedDays >= 1,
    },
    {
      id: "streak-3",
      icon: "lucide-flame",
      title: "3-Day Streak",
      desc: "Stay under daily limit 3 days in a row",
      earned: streak >= 3,
    },
    {
      id: "streak-7",
      icon: "lucide-crown",
      title: "Week Warrior",
      desc: "7-day under-limit streak",
      earned: streak >= 7,
    },
    {
      id: "focus-1",
      icon: "lucide-target",
      title: "Locked In",
      desc: "Complete 1 Pomodoro session",
      earned: totalPomo >= 1,
    },
    {
      id: "focus-10",
      icon: "lucide-zap",
      title: "Deep Worker",
      desc: "Complete 10 Pomodoro sessions",
      earned: totalPomo >= 10,
    },
    {
      id: "prod-60",
      icon: "lucide-gem",
      title: "High Signal",
      desc: "Reach 60%+ productivity score",
      earned: prodScore >= 60,
    },
    {
      id: "under-budget",
      icon: "lucide-shield-half",
      title: "Mindful Today",
      desc: "Tracked today and still under limit",
      earned: todayMs > 0 && todayMs <= limitMs,
    },
  ];
}
