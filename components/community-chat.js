const INSFORGE_URL = "https://vkbj5uxb.us-west.insforge.app";
const INSFORGE_ANON_KEY =
  "anon_4285337ca8d3904b8d84cf1bc79c3ccbf85fc61d58c483119b6bf5d99f73ab35";

const ENDPOINT = `${INSFORGE_URL}/api/database/records/chat_messages`;
const DEV_RPC = `${INSFORGE_URL}/api/database/rpc/post_dev_message`;
const DEL_RPC = `${INSFORGE_URL}/api/database/rpc/delete_dev_message`;
const CLEAR_RPC = `${INSFORGE_URL}/api/database/rpc/clear_dev_chat`;
const HEADERS = {
  apikey: INSFORGE_ANON_KEY,
  Authorization: `Bearer ${INSFORGE_ANON_KEY}`,
  "Content-Type": "application/json",
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

export const CommunityChat = {
  room: "general",
  clientId: "",
  nickname: "",
  devPasscode: "",
  pollTimer: null,
  lastSig: "",
  initialized: false,

  async init() {
    if (this.initialized) return;
    this.initialized = true;

    const stored = await chrome.storage.local.get([
      "chatClientId",
      "chatNickname",
      "chatDevPasscode",
    ]);
    this.clientId =
      stored.chatClientId ||
      `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    this.nickname =
      stored.chatNickname || `User#${this.clientId.slice(-4).toUpperCase()}`;
    this.devPasscode = stored.chatDevPasscode || "";

    if (!stored.chatClientId || !stored.chatNickname) {
      await chrome.storage.local.set({
        chatClientId: this.clientId,
        chatNickname: this.nickname,
      });
    }

    const nickInput = document.getElementById("chatNickInput");
    if (nickInput) nickInput.value = this.nickname;

    document.getElementById("chatSaveNick")?.addEventListener("click", () => {
      this.saveNickname();
    });
    nickInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.saveNickname();
    });

    document.getElementById("chatRooms")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".chat-room-btn");
      if (!btn) return;
      this.room = btn.dataset.room || "general";
      document.querySelectorAll("#chatRooms .chat-room-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      this.lastSig = "";
      this.fetchMessages(true);
    });

    document.getElementById("chatSendBtn")?.addEventListener("click", () => {
      this.sendMessage();
    });
    document.getElementById("chatInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    document.getElementById("chatClearBtn")?.addEventListener("click", () => {
      this.clearRoom(this.room);
    });

    document.getElementById("chatMessages")?.addEventListener("click", (e) => {
      const delBtn = e.target.closest(".chat-del-btn");
      if (!delBtn) return;
      const id = Number(delBtn.dataset.id);
      if (id) this.deleteMessage(id);
    });

    this.syncDevControls();
  },

  syncDevControls() {
    const clearBtn = document.getElementById("chatClearBtn");
    if (clearBtn) clearBtn.classList.toggle("hidden", !this.devPasscode);
  },

  async saveNickname() {
    const inp = document.getElementById("chatNickInput");
    const val = (inp?.value || "").trim().slice(0, 24);
    if (!val) return;
    this.nickname = val;
    await chrome.storage.local.set({ chatNickname: val });
    this.setStatus(`Nickname saved as ${val}`);
  },

  startPolling() {
    this.init().then(() => {
      this.fetchMessages(true);
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => this.fetchMessages(false), 3000);
    });
  },

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  },

  setStatus(text, isErr = false) {
    const el = document.getElementById("chatStatus");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error", isErr);
  },

  async fetchMessages(forceScroll = false) {
    const box = document.getElementById("chatMessages");
    if (!box) return;
    try {
      const url = `${ENDPOINT}?room=eq.${encodeURIComponent(this.room)}&order=created_at.desc&limit=60`;
      const res = await fetch(url, { headers: HEADERS, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = (await res.json()).reverse();
      const sig = `${this.room}:${rows.length}:${rows[rows.length - 1]?.id || 0}`;
      if (sig === this.lastSig) return;

      const atBottom =
        forceScroll ||
        box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      this.lastSig = sig;

      if (!rows.length) {
        box.innerHTML = `<div class="chat-empty">No messages in #${esc(this.room)} yet. Say hello!</div>`;
        return;
      }

      box.innerHTML = rows
        .map((m) => {
          const mine = m.client_id === this.clientId;
          const time = m.created_at
            ? new Date(m.created_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "";
          const focusBadge =
            m.focus_mins > 0
              ? `<span class="chat-focus-pill">${m.focus_mins}m focus</span>`
              : "";
          const devBadge = m.is_dev
            ? `<span class="chat-dev-badge" title="Verified Extension Developer">DEV</span>`
            : "";
          const delBtn = this.devPasscode
            ? `<button type="button" class="chat-del-btn" data-id="${m.id}" title="Delete message" aria-label="Delete message"><i aria-hidden="true" class="lucide-icon lucide-trash"></i></button>`
            : "";
          return `
            <div class="chat-msg ${mine ? "mine" : ""} ${m.is_dev ? "is-dev" : ""}">
              <div class="chat-msg-meta">
                <span class="chat-nick">${esc(m.nickname || "User")}</span>
                ${devBadge}
                ${focusBadge}
                <span class="chat-time">${esc(time)}</span>
                ${delBtn}
              </div>
              <div class="chat-bubble">${esc(m.message || "")}</div>
            </div>
          `;
        })
        .join("");

      if (atBottom) box.scrollTop = box.scrollHeight;
      this.setStatus(
        this.devPasscode
          ? `DEV mode · #${this.room}`
          : `Connected · #${this.room}`,
      );
    } catch {
      this.setStatus("Offline — retrying…", true);
    }
  },

  async sendMessage() {
    const inp = document.getElementById("chatInput");
    const btn = document.getElementById("chatSendBtn");
    const text = (inp?.value || "").trim().slice(0, 500);
    if (!text) return;

    if (text.toLowerCase().startsWith("/devchat")) {
      const arg = text.slice(8).trim();
      if (!arg || arg.toLowerCase() === "off") {
        this.devPasscode = "";
        await chrome.storage.local.remove("chatDevPasscode");
        if (inp) inp.value = "";
        this.syncDevControls();
        this.lastSig = "";
        this.fetchMessages(false);
        this.setStatus(`Connected · #${this.room}`);
      } else {
        this.devPasscode = arg;
        await chrome.storage.local.set({ chatDevPasscode: arg });
        if (inp) inp.value = "";
        this.syncDevControls();
        this.lastSig = "";
        this.fetchMessages(false);
        this.setStatus(`DEV mode active · #${this.room}`);
      }
      return;
    }

    if (text.toLowerCase() === "/devclearall" && this.devPasscode) {
      if (inp) inp.value = "";
      await this.clearRoom("all");
      return;
    }

    if (btn) btn.disabled = true;
    try {
      const { pomoStats } = await chrome.storage.local.get("pomoStats");
      const today = new Date().toDateString();
      const focusMins =
        pomoStats?.dateKey === today ? pomoStats.focusMinutesToday || 0 : 0;

      let res;
      if (this.devPasscode) {
        res = await fetch(DEV_RPC, {
          method: "POST",
          headers: HEADERS,
          body: JSON.stringify({
            p_passcode: this.devPasscode,
            p_client_id: this.clientId,
            p_nickname: this.nickname || "Developer",
            p_room: this.room,
            p_message: text,
            p_focus_mins: focusMins,
          }),
        });
        if (!res.ok) {
          this.devPasscode = "";
          await chrome.storage.local.remove("chatDevPasscode");
          this.setStatus("Invalid developer passcode", true);
          return;
        }
      } else {
        res = await fetch(ENDPOINT, {
          method: "POST",
          headers: { ...HEADERS, Prefer: "return=representation" },
          body: JSON.stringify([
            {
              client_id: this.clientId,
              nickname: this.nickname || "User",
              room: this.room,
              message: text,
              focus_mins: focusMins,
              is_dev: false,
            },
          ]),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      if (inp) inp.value = "";
      this.lastSig = "";
      await this.fetchMessages(true);
    } catch {
      this.setStatus("Failed to send message", true);
    } finally {
      if (btn) btn.disabled = false;
      inp?.focus();
    }
  },

  async deleteMessage(id) {
    if (!this.devPasscode) return;
    try {
      const res = await fetch(DEL_RPC, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ p_passcode: this.devPasscode, p_id: id }),
      });
      if (!res.ok) {
        this.setStatus("Invalid developer passcode", true);
        return;
      }
      this.lastSig = "";
      await this.fetchMessages(false);
    } catch {
      this.setStatus("Failed to delete message", true);
    }
  },

  async clearRoom(roomTarget) {
    if (!this.devPasscode) return;
    const label = roomTarget === "all" ? "ALL chat rooms" : `#${roomTarget}`;
    if (!confirm(`Delete all messages in ${label}?`)) return;
    try {
      const res = await fetch(CLEAR_RPC, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ p_passcode: this.devPasscode, p_room: roomTarget }),
      });
      if (!res.ok) {
        this.setStatus("Invalid developer passcode", true);
        return;
      }
      this.lastSig = "";
      await this.fetchMessages(false);
      this.setStatus(`Cleared ${label}`);
    } catch {
      this.setStatus("Failed to clear chat", true);
    }
  },
};
