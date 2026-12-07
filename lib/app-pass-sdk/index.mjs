// src/index.ts
var urlBase = "https://joinapppass.com";
async function checkStatus() {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const headers = {
        extensionid: chrome.runtime.id,
        "Content-Type": "application/json"
      };
      const response = await fetch(`${urlBase}/api/check-app-pass`, {
        method: "GET",
        headers,
        credentials: "include"
        // Include cookies for authentication
      });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        console.warn("App pass status check was rate limited");
        return {
          status: "rate_limited",
          message: "Too many App Pass checks from this network. Try again shortly.",
          retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : void 0
        };
      }
      if (response.ok || response.status < 500 && response.status >= 400) {
        let data;
        try {
          data = await response.json();
        } catch {
          console.error("App pass status response was not JSON:", response.status);
          return {
            status: "unknown_error",
            message: "Unexpected response from server"
          };
        }
        return {
          status: data.status || "unknown_error",
          message: data.message,
          email: data.email,
          appPassToken: data.appPassToken
        };
      } else {
        console.error(
          `App pass status check failed (attempt ${attempt}/${maxAttempts}):`,
          response.status,
          response.statusText
        );
      }
    } catch (error) {
      console.error(`Error checking app pass status (attempt ${attempt}/${maxAttempts}):`, error);
    }
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 1e3));
    }
  }
  console.error("App pass status check failed after all retry attempts");
  return { status: "unknown_error", message: "Failed to connect to server" };
}
async function checkAppPass() {
  const res = await checkStatus();
  return res;
}
async function activateAppPass() {
  const res = await checkStatus();
  await chrome.tabs.create({
    url: `${urlBase}/add/${encodeURIComponent(chrome.runtime.id)}`
  });
  return res;
}
async function manageAppPass() {
  await chrome.tabs.create({
    url: `${urlBase}/mypass`
  });
}
export {
  activateAppPass,
  checkAppPass,
  manageAppPass
};
