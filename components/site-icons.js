import { brands } from "./site-brands.js";
import { normalizeDomain } from "./smart-labels.js";

function browserIcon(host) {
  const url = new URL(chrome.runtime.getURL("_favicon/"));
  url.searchParams.set("pageUrl", "https://" + host + "/");
  url.searchParams.set("size", "32");
  return url.href;
}

export function logoUrl(domain) {
  const host = normalizeDomain(domain).replace(/\.$/, "");
  // Match the most specific brand first, e.g. mail.google.com before google.com.
  const parts = host.split(".");
  while (parts.length > 1) {
    const key = parts.join(".");
    if (Object.hasOwn(brands, key)) {
      return chrome.runtime.getURL("lib/simple-icons/" + brands[key] + ".svg") +
        "?host=" + encodeURIComponent(host);
    }
    parts.shift();
  }
  return browserIcon(host);
}

export function handleIconError({ target }) {
  if (target.tagName !== "IMG" || !target.src) return;
  const url = new URL(target.src);
  if (url.pathname.startsWith("/lib/simple-icons/")) {
    target.src = browserIcon(url.searchParams.get("host"));
    return;
  }
  if (url.pathname !== "/_favicon/") return;
  const host = normalizeDomain(url.searchParams.get("pageUrl"));
  const letter = host.match(/[a-z0-9]/i)?.[0].toUpperCase() || "?";
  let hue = 0;
  for (const char of host) hue = (hue * 31 + char.charCodeAt(0)) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="8" fill="hsl(${hue},45%,36%)"/>
    <text x="16" y="22" text-anchor="middle" font-family="Arial,sans-serif"
      font-size="17" font-weight="700" fill="white">${letter}</text></svg>`;
  target.src = "data:image/svg+xml," + encodeURIComponent(svg);
}
