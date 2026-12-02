// ═══════════════════════════════════════════════════════════════════════════
// SYNC — Cloud Sync (browser profile) + Import/Export Presets & Full Backups
// ═══════════════════════════════════════════════════════════════════════════

export const Sync = (() => {
  const SYNC_KEYS = [
    "dailyLimitHours", "blockSites", "siteLimits",
    "scheduleRule", "ignoreList", "siteLabels",
    "theme", "accentColor", "navbarStyle", "badgeMode",
    "strictSiteLimits", "autoCategorize", "cursorAlertEnabled",
  ];

  const PRESET_KEYS = [...SYNC_KEYS, "widgetConfig"];

  // ── Cloud Sync via chrome.storage.sync ──────────────────────────────────
  function syncToCloud() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(SYNC_KEYS, (localData) => {
        chrome.storage.sync.set(localData, () => {
          if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
          resolve();
        });
      });
    });
  }

  function syncFromCloud() {
    return new Promise((resolve, reject) => {
      chrome.storage.sync.get(SYNC_KEYS, (syncData) => {
        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
        const toWrite = Object.fromEntries(
          Object.entries(syncData).filter(([, v]) => v !== undefined)
        );
        if (Object.keys(toWrite).length === 0) return resolve(false);
        chrome.storage.local.set(toWrite, () => resolve(true));
      });
    });
  }

  // ── Preset Export / Import ──────────────────────────────────────────────
  async function exportPreset() {
    return new Promise((resolve) => {
      chrome.storage.local.get(PRESET_KEYS, (data) => {
        const settings = {};
        for (const k of PRESET_KEYS) {
          if (data[k] !== undefined) settings[k] = data[k];
        }
        const preset = {
          version: "2.0",
          type: "preset",
          exportedAt: new Date().toISOString(),
          settings,
        };
        triggerDownload(
          `ttt-preset-${new Date().toISOString().slice(0, 10)}.json`,
          JSON.stringify(preset, null, 2)
        );
        resolve();
      });
    });
  }

  async function exportFullBackup() {
    return new Promise((resolve) => {
      chrome.storage.local.get(null, (allData) => {
        const safe = { ...allData };
        delete safe.calTokens; // never export OAuth tokens
        const backup = {
          version: "2.0",
          type: "full-backup",
          exportedAt: new Date().toISOString(),
          data: safe,
        };
        triggerDownload(
          `ttt-backup-${new Date().toISOString().slice(0, 10)}.json`,
          JSON.stringify(backup, null, 2)
        );
        resolve();
      });
    });
  }

  function triggerDownload(filename, text) {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importPreset(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const parsed = JSON.parse(e.target.result);
          const payload = parsed.type === "full-backup" && parsed.data
            ? parsed.data
            : parsed.settings;
          if (!payload || typeof payload !== "object") {
            throw new Error("Invalid backup or preset format");
          }
          const toWrite = Object.fromEntries(
            Object.entries(payload).filter(([k, v]) => v !== undefined && k !== "calTokens")
          );
          chrome.storage.local.set(toWrite, () => resolve({ count: Object.keys(toWrite).length, type: parsed.type || "preset" }));
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = reject;
      reader.readAsText(file);
    });
  }

  // ── UI Panel ─────────────────────────────────────────────────────────────
  function renderSyncPanel(container) {
    container.innerHTML = `
      <div class="sync-panel">
        <div class="sync-row">
          <div class="sync-info">
            <div class="sync-title">Browser Profile Sync</div>
            <div class="sync-sub">Sync limits, blocklists &amp; preferences across Edge / Chrome devices</div>
          </div>
          <div class="sync-btn-group">
            <button class="btn-primary sync-up-btn" id="syncUpBtn">
              <i aria-hidden="true" class="lucide-icon lucide-cloud-upload"></i> Push
            </button>
            <button class="btn-secondary sync-down-btn" id="syncDownBtn">
              <i aria-hidden="true" class="lucide-icon lucide-cloud-download"></i> Pull
            </button>
          </div>
        </div>
        <div id="syncStatus" class="sync-status hidden"></div>

        <div class="divider"></div>

        <div class="card-label" style="margin: 12px 0 6px">
          <i aria-hidden="true" class="lucide-icon lucide-archive"></i> Presets &amp; Backups
        </div>
        <p class="card-hint">Export settings only, create a full history backup, or restore from JSON</p>
        <div class="preset-btn-row">
          <button class="btn-secondary" id="exportPresetBtn">
            <i aria-hidden="true" class="lucide-icon lucide-sliders-horizontal"></i> Export Preset
          </button>
          <button class="btn-primary" id="exportBackupBtn">
            <i aria-hidden="true" class="lucide-icon lucide-database"></i> Full Backup
          </button>
          <button class="btn-secondary" id="importPresetBtn">
            <i aria-hidden="true" class="lucide-icon lucide-file-up"></i> Restore / Import
          </button>
          <input type="file" id="presetFileInput" accept=".json" style="display:none" />
        </div>
        <div id="presetStatus" class="sync-status hidden"></div>
      </div>`;

    function showStatus(el, msg, type = "success") {
      el.textContent = msg;
      el.className = `sync-status ${type}`;
      el.classList.remove("hidden");
      setTimeout(() => el.classList.add("hidden"), 3000);
    }

    const syncStatus = container.querySelector("#syncStatus");
    const presetStatus = container.querySelector("#presetStatus");

    container.querySelector("#syncUpBtn")?.addEventListener("click", async () => {
      try {
        await syncToCloud();
        showStatus(syncStatus, "✓ Settings pushed to browser sync!", "success");
      } catch (e) {
        showStatus(syncStatus, `✗ Sync failed: ${e.message}`, "error");
      }
    });

    container.querySelector("#syncDownBtn")?.addEventListener("click", async () => {
      try {
        const had = await syncFromCloud();
        showStatus(
          syncStatus,
          had ? "✓ Settings pulled from sync!" : "No synced data found.",
          had ? "success" : "warning"
        );
        if (had) setTimeout(() => location.reload(), 1200);
      } catch (e) {
        showStatus(syncStatus, `✗ Pull failed: ${e.message}`, "error");
      }
    });

    container.querySelector("#exportPresetBtn")?.addEventListener("click", async () => {
      await exportPreset();
      showStatus(presetStatus, "✓ Settings preset exported!", "success");
    });

    container.querySelector("#exportBackupBtn")?.addEventListener("click", async () => {
      await exportFullBackup();
      showStatus(presetStatus, "✓ Full backup exported!", "success");
    });

    container.querySelector("#importPresetBtn")?.addEventListener("click", () => {
      container.querySelector("#presetFileInput").click();
    });

    container.querySelector("#presetFileInput")?.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const res = await importPreset(file);
        showStatus(
          presetStatus,
          `✓ Restored ${res.count} items (${res.type === "full-backup" ? "full backup" : "preset"})!`,
          "success"
        );
        setTimeout(() => location.reload(), 1200);
      } catch (err) {
        showStatus(presetStatus, `✗ Import failed: ${err.message}`, "error");
      }
    });
  }

  return { syncToCloud, syncFromCloud, exportPreset, exportFullBackup, importPreset, renderSyncPanel };
})();
