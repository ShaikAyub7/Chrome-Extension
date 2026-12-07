import {
  activateAppPass as activateInstalledAppPass,
  checkAppPass,
} from "../lib/app-pass-sdk/index.mjs";

export { manageAppPass } from "../lib/app-pass-sdk/index.mjs";

const edgeListingId = "aoecofhfffbfnkekppdgicmnfjmfdmoe";

export function usesEdgeListingId() {
  return chrome.runtime.id === edgeListingId;
}

export async function activateAppPass() {
  if (usesEdgeListingId()) return activateInstalledAppPass();
  await chrome.tabs.create({ url: `https://joinapppass.com/add/${edgeListingId}` });
}

let latestStatus;
let nextCheckAt = 0;
let retryAfter = 0;
let pendingCheck;
export async function getAppPassStatus({ refresh = false } = {}) {
  if (pendingCheck) return pendingCheck;
  const now = Date.now();
  if (now < retryAfter || (!refresh && now < nextCheckAt)) {
    return latestStatus;
  }

  pendingCheck = (async () => {
    const result = await checkAppPass().catch(() => ({ status: "unknown_error" }));
    switch (result.status) {
      case "ok":
        latestStatus = "active";
        break;
      case "no_apppass":
        latestStatus = "inactive";
        break;
      default:
        latestStatus = "unavailable";
    }
    if (result.status === "rate_limited") {
      retryAfter = Date.now() + (result.retryAfterSeconds || 60) * 1000;
    }
    nextCheckAt = Date.now() + (latestStatus === "unavailable" ? 10_000 : 60_000);
    return latestStatus;
  })();

  try {
    return await pendingCheck;
  } finally {
    pendingCheck = undefined;
  }
}
