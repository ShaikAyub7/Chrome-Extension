const INSFORGE_URL = "https://vkbj5uxb.us-west.insforge.app";
const INSFORGE_ANON_KEY =
  "anon_4285337ca8d3904b8d84cf1bc79c3ccbf85fc61d58c483119b6bf5d99f73ab35";

const ENDPOINT = `${INSFORGE_URL}/api/database/records/chat_messages`;
const DEV_RPC = `${INSFORGE_URL}/api/database/rpc/post_dev_message`;
const DEL_RPC = `${INSFORGE_URL}/api/database/rpc/delete_dev_message`;
const CLEAR_RPC = `${INSFORGE_URL}/api/database/rpc/clear_dev_chat`;
const PRESENCE_RPC = `${INSFORGE_URL}/api/database/rpc/heartbeat_chat_presence`;
const RPC = `${INSFORGE_URL}/api/database/rpc`;
const PRESENCE_INTERVAL_MS = 10000;
const UNREAD_INTERVAL_MS = 10000;
const UNREAD_BADGE_LIMIT = 100;
const READ_KEYS = {
  general: "chatReadGeneral",
  focus: "chatReadFocus",
  tips: "chatReadTips",
};
const ROOM_DESCRIPTIONS = {
  general: "Introduce yourself or ask about Tab Time Tracker.",
  focus: "Share your goal, check in after a focus session, or encourage someone.",
  tips: "Share a habit, shortcut, or setup that helps you stay focused.",
};
const REPORT_REASONS = {
  spam: "Spam",
  harassment: "Harassment",
  personal_info: "Personal information",
  other: "Other guideline violation",
};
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

const byId = (id) => document.getElementById(id);

async function communityRpc(name, body, signal = AbortSignal.timeout(8000)) {
  const res = await fetch(`${RPC}/community_${name}`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const response = await res.json().catch(() => ({}));
    const error = new Error(`HTTP ${res.status}`);
    error.missing = res.status === 404;
    error.code = response.code;
    throw error;
  }
  return res.json();
}

export const CommunityChat = {
  room: "general",
  clientId: "",
  nickname: "",
  devPasscode: "",
  pollTimer: null,
  presenceTimer: null,
  pollingController: null,
  lastSig: "",
  initPromise: null,
  unreadRequest: 0,
  readThrough: {},
  memberKey: "",
  muted: [],
  rows: [],
  context: null,
  reports: null,
  reportId: null,
  engagement: false,
  feedRequest: 0,
  loadingRoom: null,
  connection: "",
  drafts: new Map(),
  pendingActions: new Set(),

  initialize() {
    this.initPromise ??= this.init().catch((error) => {
      this.initPromise = null;
      throw error;
    });
    return this.initPromise;
  },

  async init() {
    const stored = await navigator.locks.request("community-member", async () => {
      const profile = await chrome.storage.local.get([
        "chatClientId", "chatNickname", "chatDevPasscode", "communityMemberKey", "communityMuted",
      ]);
      profile.chatClientId ||= `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      profile.chatNickname ||= `User#${profile.chatClientId.slice(-4).toUpperCase()}`;
      profile.communityMemberKey ||= crypto.randomUUID();
      await chrome.storage.local.set({
        chatClientId: profile.chatClientId,
        chatNickname: profile.chatNickname,
        communityMemberKey: profile.communityMemberKey,
      });
      return profile;
    });
    this.clientId = stored.chatClientId;
    this.nickname = stored.chatNickname;
    this.devPasscode = stored.chatDevPasscode || "";
    this.memberKey = stored.communityMemberKey;
    this.muted = stored.communityMuted || [];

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
      if (this.room === btn.dataset.room && !this.reports) return;
      this.drafts.set(this.room, {
        text: byId("chatInput").value,
        share: byId("communityShareFocus").checked,
        context: this.context,
      });
      this.room = btn.dataset.room;
      document.querySelectorAll("#chatRooms .chat-room-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-pressed", String(b === btn));
      });
      byId("communityDescription").textContent = ROOM_DESCRIPTIONS[this.room];
      byId("communitySearch").value = "";
      const draft = this.drafts.get(this.room);
      byId("chatInput").value = draft?.text || "";
      byId("communityShareFocus").checked = Boolean(draft?.share);
      this.setContext(draft?.context || null);
      this.reports = null;
      this.syncDevControls();
      this.rows = [];
      this.lastSig = "";
      this.connection = "";
      this.renderPosts();
      this.setStatus("Loading channel…");
      this.fetchMessages(true);
    });

    byId("communityCompose").addEventListener("submit", (e) => {
      e.preventDefault();
      this.sendMessage();
    });
    byId("communitySearch").addEventListener("input", () => this.renderPosts());
    byId("communityCancel").addEventListener("click", () => this.setContext(null));
    byId("communityCheckinBtn").addEventListener("click", () => {
      this.setContext({ checkin: true });
      byId("chatInput").focus();
    });
    byId("communitySettingsBtn").addEventListener("click", (e) => {
      const opened = !byId("communitySettings").classList.toggle("hidden");
      e.currentTarget.setAttribute("aria-expanded", String(opened));
    });
    byId("communityMuted").addEventListener("click", (e) => {
      const button = e.target.closest("button[data-member]");
      if (button) this.setMuted(button.dataset.member, null);
    });

    document.getElementById("chatClearBtn")?.addEventListener("click", () => {
      this.clearRoom(this.room);
    });

    byId("chatMessages").addEventListener("click", (e) => this.handlePostAction(e));
    byId("communityReportCancel").addEventListener("click", () => byId("communityReportDialog").close());
    byId("communityReportForm").addEventListener("submit", (e) => {
      e.preventDefault();
      this.submitReport();
    });
    byId("communityReportsBtn").addEventListener("click", () => {
      if (this.reports) {
        this.reports = null;
        this.syncDevControls();
        this.renderPosts();
        this.fetchMessages(false);
      } else {
        this.loadReports();
      }
    });

    this.renderMuted();
    this.syncDevControls();
  },

  syncDevControls() {
    const clearBtn = document.getElementById("chatClearBtn");
    if (clearBtn) clearBtn.classList.toggle("hidden", !this.devPasscode || Boolean(this.reports));
    const reportsBtn = byId("communityReportsBtn");
    reportsBtn.classList.toggle("hidden", !this.devPasscode || !this.engagement);
    reportsBtn.setAttribute("aria-pressed", String(Boolean(this.reports)));
  },

  async saveNickname() {
    const inp = document.getElementById("chatNickInput");
    const val = (inp?.value || "").trim().slice(0, 24);
    if (!val) return;
    this.nickname = val;
    await chrome.storage.local.set({ chatNickname: val });
    this.setStatus(`Nickname saved as ${val}`);
  },

  watchUnread() {
    const badge = document.getElementById("chatUnreadBadge");
    if (!badge) return;
    const refresh = () => this.refreshUnread(badge);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.communityMuted) {
        this.muted = changes.communityMuted.newValue || [];
        this.renderMuted();
        if (this.pollingController) this.renderPosts();
      }
      if (changes.communityMuted || Object.values(READ_KEYS).some((key) => changes[key])) {
        refresh();
      }
    });
    refresh();
    setInterval(refresh, UNREAD_INTERVAL_MS);
  },

  async refreshUnread(badge) {
    const request = ++this.unreadRequest;

    try {
      await this.initialize();
      const stored = await chrome.storage.local.get(Object.values(READ_KEYS));
      const roomFilters = Object.entries(READ_KEYS).map(
        ([room, key]) => `and(room.eq.${room},id.gt.${stored[key] || 0})`,
      );
      const excluded = [this.clientId, ...this.muted.map(({ id }) => id)]
        .map((id) => `"${id.replace(/[\\"]/g, "\\$&")}"`);
      const params = new URLSearchParams({
        select: "id",
        or: `(${roomFilters.join(",")})`,
        client_id: `not.in.(${excluded.join(",")})`,
        limit: UNREAD_BADGE_LIMIT,
      });
      const res = await fetch(`${ENDPOINT}?${params}`, {
        headers: HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      if (request !== this.unreadRequest) return;

      const count = rows.length;
      const label = count >= UNREAD_BADGE_LIMIT ? `${UNREAD_BADGE_LIMIT - 1}+` : String(count);
      badge.textContent = label;
      badge.classList.toggle("hidden", count === 0);
      const button = badge.closest("button");
      button?.setAttribute("aria-label", count
        ? `Community, ${label} unread ${count === 1 ? "post" : "posts"}`
        : "Community");
    } catch {
      // Keep the last successful count during a connection or storage error.
    }
  },

  async markRoomRead(room, id) {
    const key = READ_KEYS[room];
    if (!key || !Number.isSafeInteger(id) || id <= (this.readThrough[room] || 0)) return;
    try {
      await navigator.locks.request(key, async () => {
        const stored = await chrome.storage.local.get(key);
        const lastRead = stored[key] || 0;
        if (id > lastRead) await chrome.storage.local.set({ [key]: id });
        this.readThrough[room] = Math.max(id, lastRead);
      });
    } catch {
      // The next message poll retries if the read position was not saved.
    }
  },

  async startPolling() {
    if (this.pollingController) return;
    const controller = new AbortController();
    this.pollingController = controller;
    this.connection = "";
    this.setOnlineCount("Checking who’s online…", true);

    try {
      await this.initialize();
      if (controller.signal.aborted) return;
      this.fetchMessages(true);
      this.pollTimer = setInterval(() => this.fetchMessages(false), 3000);
      this.refreshPresence(controller.signal);
    } catch {
      if (controller.signal.aborted) return;
      this.stopPolling();
      this.setStatus("Couldn’t connect to Community", true);
      this.setOnlineCount("Online count unavailable", true);
    }
  },

  stopPolling() {
    this.pollingController?.abort();
    this.pollingController = null;
    clearInterval(this.pollTimer);
    clearTimeout(this.presenceTimer);
    this.pollTimer = null;
    this.presenceTimer = null;
    this.loadingRoom = null;
  },

  setOnlineCount(text, unavailable = false) {
    const el = document.getElementById("chatOnlineCount");
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle("unavailable", unavailable);
  },

  async refreshPresence(signal) {
    try {
      const res = await fetch(PRESENCE_RPC, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ p_client_id: this.clientId }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(PRESENCE_INTERVAL_MS)]),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const count = await res.json();
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("Invalid online count");
      }
      if (!signal.aborted) {
        this.setOnlineCount(`${count} ${count === 1 ? "user" : "users"} online`);
      }
    } catch {
      if (!signal.aborted) this.setOnlineCount("Online count unavailable", true);
    }

    if (!signal.aborted) {
      this.presenceTimer = setTimeout(
        () => this.refreshPresence(signal),
        PRESENCE_INTERVAL_MS,
      );
    }
  },

  setStatus(text, isErr = false) {
    const el = document.getElementById("chatStatus");
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle("error", isErr);
  },

  async fetchMessages(forceScroll = false, refresh = false) {
    const room = this.room;
    const controller = this.pollingController;
    if (!controller || (this.loadingRoom === room && !forceScroll && !refresh)) return;
    const request = ++this.feedRequest;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    this.loadingRoom = room;
    try {
      let rows;
      let engagement = true;
      try {
        rows = await communityRpc("feed", { p_room: room, p_member_key: this.memberKey }, signal);
      } catch (error) {
        if (!error.missing) throw error;
        engagement = false;
        const url = `${ENDPOINT}?room=eq.${room}&order=created_at.desc,id.desc&limit=60`;
        const res = await fetch(url, { headers: HEADERS, cache: "no-store", signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        rows = (await res.json()).reverse();
      }
      if (request !== this.feedRequest || room !== this.room || controller !== this.pollingController) return;
      this.engagement = engagement;
      this.syncDevControls();
      if (rows.length && !this.reports && !byId("communitySearch").value.trim()) {
        this.markRoomRead(room, Math.max(...rows.map((message) => Number(message.id))));
      }
      const sig = JSON.stringify([engagement, this.devPasscode !== "", rows]);
      if (sig !== this.lastSig) {
        this.lastSig = sig;
        this.rows = rows;
        if (!this.reports) this.renderPosts(forceScroll);
      }
      if (this.connection !== "online") {
        this.connection = "online";
        this.setStatus(this.devPasscode ? "Moderator mode" : "Connected");
      }
    } catch {
      if (request === this.feedRequest && room === this.room && controller === this.pollingController) {
        this.connection = "offline";
        this.setStatus("Couldn’t load posts. Retrying…", true);
      }
    } finally {
      if (request === this.feedRequest) this.loadingRoom = null;
    }
  },

  setContext(context) {
    this.context = context;
    byId("communityContext").classList.toggle("hidden", !context);
    byId("communityContextLabel").textContent = context?.checkin
      ? "Posting a focus check-in"
      : context ? `Replying to ${context.nickname}` : "";
    byId("chatInput").placeholder = context?.checkin
      ? "Share your goal or progress…"
      : context ? "Write a public reply…" : "Write a public post…";
    byId("chatSendBtn").lastChild.textContent = context?.id ? " Reply" : " Post";
  },

  renderPosts(forceScroll = false) {
    const box = byId("chatMessages");
    byId("communityCheckin").classList.toggle("hidden", this.room !== "focus" || Boolean(this.reports));
    byId("communityCompose").classList.toggle("hidden", Boolean(this.reports));
    byId("communitySearch").classList.toggle("hidden", Boolean(this.reports));
    byId("communityDescription").textContent = this.reports
      ? "Reported posts awaiting review"
      : ROOM_DESCRIPTIONS[this.room];

    const search = byId("communitySearch").value.trim().toLocaleLowerCase();
    const muted = new Set(this.muted.map(({ id }) => id));
    const rows = this.reports || this.rows.filter((post) =>
      !muted.has(post.client_id) &&
      (!search || `${post.nickname} ${post.message}`.toLocaleLowerCase().includes(search)));
    const ids = new Set(rows.map((post) => String(post.id)));
    const previousLast = box.lastElementChild?.dataset.id;
    const appended = ids.has(previousLast) && previousLast !== String(rows.at(-1)?.id);
    const keepAtBottom = !this.reports && !search && (forceScroll ||
      (appended && box.scrollHeight - box.scrollTop - box.clientHeight < 60));
    const scrollTop = box.scrollTop;
    const top = box.getBoundingClientRect().top;
    const anchor = keepAtBottom ? null : [...box.children].find((child) =>
      ids.has(child.dataset.id) && child.getBoundingClientRect().bottom > top);
    const anchorTop = anchor?.getBoundingClientRect().top;
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const empty = this.reports ? "No posts awaiting review." : search
      ? "No matching recent posts." : this.room === "focus"
        ? "Share a focus goal to start the conversation." : "No posts to show in this channel.";
    box.innerHTML = rows.length
      ? rows.map((post) => this.reports
        ? this.renderReport(post)
        : this.renderPost(post, muted)).join("")
      : `<div class="chat-empty">${empty}</div>`;
    if (active) {
      const replacement = [...box.querySelectorAll("button[data-action]")].find((button) =>
        button.dataset.action === active.dataset.action &&
        button.closest("article").dataset.id === active.closest("article")?.dataset.id);
      replacement?.focus({ preventScroll: true });
    }
    if (keepAtBottom) {
      box.scrollTop = box.scrollHeight;
    } else {
      box.scrollTop = scrollTop;
      const replacement = anchor && [...box.children].find((child) => child.dataset.id === anchor.dataset.id);
      if (replacement) box.scrollTop += replacement.getBoundingClientRect().top - anchorTop;
    }
  },

  renderPost(post, muted) {
    const mine = post.client_id === this.clientId;
    const time = post.created_at
      ? new Date(post.created_at).toLocaleString([], {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      }) : "";
    const reply = post.reply && !muted.has(post.reply.client_id)
      ? `<div class="community-reply"><strong>${esc(post.reply.nickname)}</strong> ${esc(post.reply.message)}</div>`
      : "";
    return `
      <article class="chat-msg ${mine ? "mine" : ""} ${post.is_dev ? "is-dev" : ""}" data-id="${esc(post.id)}">
        <div class="chat-msg-meta">
          <span class="chat-nick">${esc(post.nickname || "Member")}</span>
          ${post.is_dev ? '<span class="chat-dev-badge">Developer</span>' : ""}
          ${post.checkin ? '<span class="chat-focus-pill">Focus check-in</span>' : ""}
          ${post.focus_mins > 0 ? `<span class="chat-focus-pill">${esc(post.focus_mins)}m focus</span>` : ""}
          <time datetime="${esc(post.created_at || "")}">${esc(time)}</time>
        </div>
        ${reply}
        <div class="chat-bubble">${esc(post.message || "")}</div>
        <div class="community-post-actions">
          ${this.engagement ? `
            <button type="button" data-action="reply">Reply</button>
            <button type="button" data-action="support" aria-pressed="${Boolean(post.supported)}">Support${post.support_count ? ` · ${esc(post.support_count)}` : ""}</button>
            ${mine ? "" : `<button type="button" data-action="report" ${post.reported ? "disabled" : ""}>${post.reported ? "Reported" : "Report"}</button>`}
          ` : ""}
          ${mine ? "" : '<button type="button" data-action="mute">Mute member</button>'}
          ${this.devPasscode || post.own_post ? '<button type="button" data-action="delete">Delete</button>' : ""}
        </div>
      </article>`;
  },

  renderReport(post) {
    return `
      <article class="chat-msg" data-id="${esc(post.id)}">
        <div class="chat-msg-meta"><strong>${esc(post.nickname)}</strong> · #${esc(post.room)}</div>
        <div class="chat-bubble">${esc(post.message)}</div>
        <div class="chat-msg-meta">${esc(post.total)} ${post.total === 1 ? "report" : "reports"} · ${post.reasons.map((reason) => esc(REPORT_REASONS[reason])).join(", ")}</div>
        <div class="community-post-actions">
          <button type="button" data-action="dismiss">Dismiss reports</button>
          <button type="button" data-action="delete">Delete post</button>
        </div>
      </article>`;
  },

  renderMuted() {
    byId("communityMuted").innerHTML = this.muted.length
      ? `Muted members ${this.muted.map(({ id, nickname }) =>
        `<button type="button" class="btn-secondary btn-sm" data-member="${esc(id)}">Unmute ${esc(nickname)}</button>`).join("")}`
      : "";
  },

  async setMuted(id, nickname) {
    try {
      await navigator.locks.request("community-muted", async () => {
        const { communityMuted = [] } = await chrome.storage.local.get("communityMuted");
        const muted = communityMuted.filter((member) => member.id !== id);
        if (nickname) muted.push({ id, nickname });
        await chrome.storage.local.set({ communityMuted: muted });
        this.muted = muted;
      });
      this.renderMuted();
      this.renderPosts();
      this.setStatus(nickname ? `Muted ${nickname}` : "Member unmuted");
    } catch {
      this.setStatus("Couldn’t update muted members", true);
    }
  },

  async handlePostAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const { action } = button.dataset;
    const postId = button.closest("article").dataset.id;
    const post = (this.reports || this.rows).find((row) => String(row.id) === postId);
    if (!post) return;
    const id = post.id;
    if (action === "reply") {
      this.setContext({ id, nickname: post.nickname || "Member" });
      byId("chatInput").focus();
    } else if (action === "mute") {
      this.setMuted(post.client_id, post.nickname || "Member");
    } else if (action === "report") {
      this.reportId = id;
      byId("communityReportForm").reset();
      byId("communityReportError").textContent = "";
      byId("communityReportDialog").showModal();
    } else if (action === "delete") {
      this.deleteMessage(post);
    } else if (action === "support" || action === "dismiss") {
      const key = `${action}:${id}`;
      if (this.pendingActions.has(key)) return;
      this.pendingActions.add(key);
      try {
        if (action === "support") {
          await communityRpc("support", { p_id: id, p_member_key: this.memberKey, p_active: !post.supported });
          await this.fetchMessages(false, true);
        } else {
          await communityRpc("dismiss_reports", { p_id: id, p_passcode: this.devPasscode, p_latest: post.latest });
          if (this.reports) await this.loadReports();
        }
      } catch {
        this.setStatus(action === "support" ? "Couldn’t update support" : "Couldn’t dismiss reports", true);
      } finally {
        this.pendingActions.delete(key);
      }
    }
  },

  async submitReport() {
    const button = byId("communityReportSubmit");
    if (button.disabled) return;
    button.disabled = true;
    byId("communityReportError").textContent = "";
    try {
      await communityRpc("report", {
        p_id: this.reportId,
        p_member_key: this.memberKey,
        p_reason: byId("communityReportReason").value,
      });
      byId("communityReportDialog").close();
      await this.fetchMessages(false, true);
      this.setStatus("Report sent");
    } catch {
      byId("communityReportError").textContent = "Couldn’t submit the report. Try again.";
    } finally {
      button.disabled = false;
    }
  },

  async loadReports() {
    const room = this.room;
    const passcode = this.devPasscode;
    const button = byId("communityReportsBtn");
    button.disabled = true;
    try {
      const reports = await communityRpc("reports_queue", { p_passcode: passcode });
      if (room !== this.room || passcode !== this.devPasscode) return;
      const opening = !this.reports;
      this.reports = reports;
      this.syncDevControls();
      this.renderPosts();
      if (opening) byId("chatMessages").scrollTop = 0;
    } catch {
      this.setStatus("Couldn’t open the moderator report queue", true);
    } finally {
      button.disabled = false;
    }
  },

  async sendMessage() {
    const inp = byId("chatInput");
    const btn = byId("chatSendBtn");
    const text = inp.value.trim();
    if (!text || btn.disabled) return;

    if (/^\/devchat(?:\s|$)/i.test(text)) {
      const arg = text.slice(8).trim();
      if (!arg || arg.toLowerCase() === "off") {
        this.devPasscode = "";
        await chrome.storage.local.remove("chatDevPasscode");
        this.reports = null;
        this.setStatus("Moderator mode off");
      } else {
        this.devPasscode = arg;
        await chrome.storage.local.set({ chatDevPasscode: arg });
        this.setStatus("Moderator mode on");
      }
      inp.value = "";
      this.syncDevControls();
      this.renderPosts();
      this.fetchMessages(false, true);
      return;
    }

    if (text.toLowerCase() === "/devclearall" && this.devPasscode) {
      if (inp) inp.value = "";
      await this.clearRoom("all");
      return;
    }

    const room = this.room;
    const context = this.context;
    const passcode = this.devPasscode;
    const share = byId("communityShareFocus");
    const includeMinutes = share.checked;
    btn.disabled = true;
    try {
      let focusMins = 0;
      if (includeMinutes) {
        const { pomoStats } = await chrome.storage.local.get("pomoStats");
        if (pomoStats?.dateKey === new Date().toDateString()) {
          focusMins = Math.max(0, Math.min(1440, Math.trunc(Number(pomoStats.focusMinutesToday) || 0)));
        }
      }
      if (this.engagement) {
        const payload = {
          p_member_key: this.memberKey,
          p_client_id: this.clientId,
          p_nickname: this.nickname,
          p_room: room,
          p_message: text,
          p_focus_mins: focusMins,
          p_reply_to: context?.id || null,
          p_checkin: Boolean(context?.checkin),
          p_passcode: passcode || null,
        };
        // Reuse the request ID if the outcome of the same submission was unknown.
        const signature = JSON.stringify({ ...payload, p_focus_mins: includeMinutes });
        if (this.pendingPost?.signature !== signature) {
          this.pendingPost = { signature, id: crypto.randomUUID(), focusMins };
        }
        await communityRpc("post", {
          ...payload, p_focus_mins: this.pendingPost.focusMins, p_request_id: this.pendingPost.id,
        });
        this.pendingPost = null;
      } else if (context?.id) {
        this.setStatus("Replies are temporarily unavailable", true);
        return;
      } else if (passcode) {
        const res = await fetch(DEV_RPC, {
          method: "POST",
          headers: HEADERS,
          body: JSON.stringify({
            p_passcode: passcode,
            p_client_id: this.clientId,
            p_nickname: this.nickname || "Developer",
            p_room: room,
            p_message: context?.checkin ? `Focus check-in: ${text.slice(0, 484)}` : text,
            p_focus_mins: focusMins,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const error = new Error(`HTTP ${res.status}`);
          if (res.status === 400) error.code = "42501";
          throw error;
        }
      } else {
        const res = await fetch(ENDPOINT, {
          method: "POST",
          headers: HEADERS,
          body: JSON.stringify([
            {
              client_id: this.clientId,
              nickname: this.nickname || "User",
              room,
              message: context?.checkin ? `Focus check-in: ${text.slice(0, 484)}` : text,
              focus_mins: focusMins,
              is_dev: false,
            },
          ]),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      if (this.room === room) {
        if (inp.value.trim() === text && this.context === context) {
          inp.value = "";
          share.checked = false;
          this.setContext(null);
        }
        await this.fetchMessages(true);
        this.setStatus("Posted");
      } else {
        this.drafts.delete(room);
      }
    } catch (error) {
      if (error.code === "42501" && passcode) {
        this.devPasscode = "";
        await chrome.storage.local.remove("chatDevPasscode");
        this.syncDevControls();
        this.renderPosts();
        this.setStatus("Invalid developer passcode", true);
      } else {
        this.setStatus(error.code === "22023" && context?.id
          ? "This post is no longer available. Cancel the reply to start a new post."
          : "Couldn’t send post", true);
      }
    } finally {
      btn.disabled = false;
    }
  },

  async deleteMessage(post) {
    const id = post.id;
    const key = `delete:${id}`;
    if (this.pendingActions.has(key)) return;
    const text = (post.message || "").trim();
    const preview = text.length > 100 ? `${text.slice(0, 100)}…` : text;
    if (!confirm(`Delete this post by ${post.nickname || "Member"}?\n\n${preview}`)) return;
    this.pendingActions.add(key);
    try {
      let removed;
      if (this.devPasscode) {
        const res = await fetch(DEL_RPC, {
          method: "POST",
          headers: HEADERS,
          body: JSON.stringify({ p_passcode: this.devPasscode, p_id: id }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        removed = await res.json() === 1;
      } else {
        removed = await communityRpc("delete_own", { p_id: id, p_member_key: this.memberKey });
      }
      if (this.reports) await this.loadReports();
      await this.fetchMessages(false, true);
      this.setStatus(removed ? "Post deleted" : "Post was already removed");
    } catch {
      this.setStatus("Couldn’t delete post", true);
    } finally {
      this.pendingActions.delete(key);
    }
  },

  async clearRoom(roomTarget) {
    if (!this.devPasscode) return;
    const label = roomTarget === "all" ? "all channels" : `#${roomTarget}`;
    if (!confirm(`Delete all posts in ${label}?`)) return;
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
      if (this.reports) await this.loadReports();
      await this.fetchMessages(false, true);
      this.setStatus(`Cleared ${label}`);
    } catch {
      this.setStatus("Couldn’t clear channel", true);
    }
  },
};
