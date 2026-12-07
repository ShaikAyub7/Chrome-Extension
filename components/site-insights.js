import { domainMatches, normalizeDomain } from "./smart-labels.js";

export function buildSiteInsights(data, currentKeys, previousKeys) {
  const sites = new Map();
  const ignored = data.ignoreList || [];

  function collect(keys, current) {
    keys.forEach((key, index) => {
      for (const [hostname, entry] of Object.entries(data[key] || {})) {
        if (ignored.some((site) => domainMatches(hostname, site))) continue;
        const domain = normalizeDomain(hostname);
        if (!domain) continue;
        if (!sites.has(domain)) {
          sites.set(domain, {
            domain, currentMs: 0, previousMs: 0, sessions: 0,
            dailyMs: new Array(currentKeys.length).fill(0),
          });
        }
        const site = sites.get(domain);
        const runtime = entry.runtime || 0;
        if (current) {
          site.currentMs += runtime;
          site.sessions += entry.sessions || 1;
          site.dailyMs[index] += runtime;
        } else {
          site.previousMs += runtime;
        }
      }
    });
  }

  collect(currentKeys, true);
  collect(previousKeys, false);
  return [...sites.values()]
    .filter((site) => site.currentMs > 0 || site.previousMs > 0)
    .sort((a, b) => b.currentMs - a.currentMs || b.previousMs - a.previousMs);
}
