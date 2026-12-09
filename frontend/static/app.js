/* ============================================================
   Darts — home prototype (vanilla JS, no build step)
   ============================================================ */
(() => {
  "use strict";

  /* ---------- icons ---------- */
  const ICON = {
    chevron:
      '<svg class="od-icon" style="--od-icon-size:1rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    trash:
      '<svg class="od-icon" style="--od-icon-size:1.05rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12"/></svg>',
    target:
      '<svg class="od-icon" style="--od-icon-size:2rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>',
    trophy:
      '<svg class="od-icon" style="--od-icon-size:2rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v4a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/><path d="M12 13v4M8 21h8M9 21v-2h6v2"/></svg>',
    check:
      '<svg class="od-icon" style="--od-icon-size:1.5rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>',
    cross:
      '<svg class="od-icon" style="--od-icon-size:1.5rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  };

  /* ---------- data ---------- */
  const LEGACY_SEED_PLAYER_IDS = new Set(["gerwen", "wright", "price", "smith"]);
  const LEGACY_SEED_RECENT_KEYS = new Set([
    "Today · 14:20|01 · 501|van Gerwen won 3–2",
    "Today · 12:05|Cricket|Wright won 2–1",
    "Yesterday|Practice · Target|18 hits",
    "Yesterday|Practice · Checkout|Cleared",
    "Fri 16 Oct|01 · 301|van Gerwen won 2–1",
    "Thu 15 Oct|Practice · Target|11 hits",
    "Thu 15 Oct|01 · 501|Price won 3–1",
  ]);

  const DIFFICULTIES = [
    { id: "beginner", label: "Beginner", rank: 1, desc: "Loose grouping, misses doubles" },
    { id: "casual", label: "Casual", rank: 2, desc: "Finds singles, occasional treble" },
    { id: "steady", label: "Steady", rank: 3, desc: "Reliable scoring, closes methodically" },
    { id: "sharp", label: "Sharp", rank: 4, desc: "Heavy T20 scoring, confident doubles" },
    { id: "expert", label: "Expert", rank: 5, desc: "Pinpoint trebles, clinical checkouts" },
  ];

  const LOCAL_OPPONENTS = DIFFICULTIES.map((d) => ({
    id: d.id, label: d.label, rank: d.rank, desc: d.desc, difficulty: d.id,
  }));

  const LEN_LABEL = { 1: "Single", 3: "Best of 3", 5: "Best of 5", 7: "Best of 7" };

  /* ---------- repositories ---------- */
  /* The UI only talks to `repo`. Swap the adapter for an HTTP client that
     implements the same get/put/remove contract when the backend lands. */
  const PROFILES_KEY = "od.darts.profiles";
  const LEGACY_KEYS = { players: "od.darts.players", active: "od.darts.active", recent: "od.darts.recent", profile: "od.darts.profile" };
  const DATA_RESOURCES = ["players", "active", "recent"];
  const scopedKey = (id, resource) => `od.darts.u.${id}.${resource}`;
  const TOMBSTONE_KEY = "od.darts.deletedProfiles";

  function readTombstones() {
    try {
      const raw = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : []);
    } catch { return new Set(); }
  }
  function writeTombstones(ids) {
    try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify([...ids])); } catch {}
  }

  const scopedDirtyKey = (id, resource) => `${scopedKey(id, resource)}.dirty`;
  function isScopedDirty(id, resource) {
    try { return localStorage.getItem(scopedDirtyKey(id, resource)) === "1"; } catch { return false; }
  }
  function markScopedDirty(id, resource) {
    try { localStorage.setItem(scopedDirtyKey(id, resource), "1"); } catch {}
  }
  function clearScopedDirty(id, resource) {
    try { localStorage.removeItem(scopedDirtyKey(id, resource)); } catch {}
  }

  function createStorageAdapter(keyFor) {
    let writes = Promise.resolve();
    const write = (resource, value) => {
      try { localStorage.setItem(keyFor(resource), JSON.stringify(value)); } catch {}
    };
    return {
      has: (resource) => {
        try { return localStorage.getItem(keyFor(resource)) !== null; } catch { return false; }
      },
      read: (resource) => {
        try {
          const raw = localStorage.getItem(keyFor(resource));
          return raw === null ? null : JSON.parse(raw);
        } catch { return null; }
      },
      write,
      remove: (resource) => {
        try { localStorage.removeItem(keyFor(resource)); } catch {}
      },
      persist(resource, value) {
        writes = writes.then(() => write(resource, value), () => write(resource, value));
        return writes.catch(() => {});
      },
      flush: () => writes.catch(() => {}),
    };
  }

  function createRepository(adapter) {
    const repository = {
      players: { list: () => adapter.read("players"), save: (list) => adapter.persist("players", list) },
      activeGames: { list: () => adapter.read("active"), save: (list) => adapter.persist("active", list) },
      recentResults: { list: () => adapter.read("recent"), save: (list) => adapter.persist("recent", list) },
    };
    repository.hydrate = async () => {
      const load = (resource) => (adapter.load ? adapter.load(resource) : repository[resource === "active" ? "activeGames" : resource === "recent" ? "recentResults" : "players"].list());
      const [players, active, recent] = await Promise.all([
        load("players"),
        load("active"),
        load("recent"),
      ]);
      return { players, active, recent };
    };
    repository.clear = async () => {
      DATA_RESOURCES.forEach((resource) => adapter.remove(resource));
      await adapter.flush();
    };
    repository.flush = () => adapter.flush();
    return repository;
  }

  /* ---------- backend sync ---------- */
  const API_BASE = "/api";
  const profileURL = (id) => `/profiles/${encodeURIComponent(id)}`;

  async function apiJSON(path, options = {}) {
    const init = { ...options, headers: { Accept: "application/json", ...(options.headers || {}) } };
    if (options.body && !init.headers["Content-Type"]) init.headers["Content-Type"] = "application/json";
    const res = await fetch(API_BASE + path, init);
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const payload = await res.json();
        if (payload && payload.error) message = payload.error;
      } catch {}
      throw new Error(message);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  let syncStatus = "idle";
  function renderSyncStatus() {
    const chip = $("#sync-status");
    if (!chip) return;
    const labels = { idle: "Local", loading: "Loading", saving: "Saving", saved: "Synced", offline: "Offline" };
    chip.dataset.state = syncStatus;
    chip.querySelector(".syncchip__label").textContent = labels[syncStatus] || "Local";
    chip.title = syncStatus === "offline"
      ? "Backend unreachable — changes are saved on this device and will retry."
      : syncStatus === "saved" ? "All changes saved to the backend." : "Syncing with the backend…";
  }
  function setSyncStatus(next) {
    syncStatus = next;
    renderSyncStatus();
  }

  function sanitizeScopedValue(resource, value) {
    if (!Array.isArray(value)) return [];
    if (resource === "players") {
      return value.filter((p) => p && !LEGACY_SEED_PLAYER_IDS.has(String(p.id)));
    }
    if (resource === "active") {
      return value.filter((g) => g && !String(g.id || "").startsWith("seed-"));
    }
    if (resource === "recent") {
      return value.filter((r) => r && !LEGACY_SEED_RECENT_KEYS.has(`${r.when}|${r.type}|${r.result}`));
    }
    return value;
  }

  function scopedDataForUpload(profileId) {
    const scoped = createStorageAdapter((resource) => scopedKey(profileId, resource));
    const out = {};
    for (const resource of DATA_RESOURCES) {
      const value = scoped.read(resource);
      if (Array.isArray(value)) out[resource] = sanitizeScopedValue(resource, value);
    }
    return out;
  }

  async function pushDirtyScopedData(profileId) {
    const scoped = createStorageAdapter((resource) => scopedKey(profileId, resource));
    for (const resource of DATA_RESOURCES) {
      if (!isScopedDirty(profileId, resource)) continue;
      const value = scoped.read(resource);
      if (value === null) { clearScopedDirty(profileId, resource); continue; }
      try {
        await apiJSON(`${profileURL(profileId)}/data/${resource}`, { method: "PUT", body: JSON.stringify(value) });
        clearScopedDirty(profileId, resource);
      } catch {
        setSyncStatus("offline");
        return false;
      }
    }
    return true;
  }

  function createRemoteStorageAdapter(profileId) {
    const local = createStorageAdapter((resource) => scopedKey(profileId, resource));
    const resourceURL = (resource) => `${profileURL(profileId)}/data/${resource}`;
    let timer = null;
    let flushing = null;
    let queued = false;

    async function push() {
      setSyncStatus("saving");
      for (const resource of DATA_RESOURCES) {
        if (!isScopedDirty(profileId, resource)) continue;
        const value = local.read(resource);
        if (value === null) { clearScopedDirty(profileId, resource); continue; }
        try {
          await apiJSON(resourceURL(resource), { method: "PUT", body: JSON.stringify(value) });
          clearScopedDirty(profileId, resource);
        } catch {
          setSyncStatus("offline");
          return false;
        }
      }
      setSyncStatus("saved");
      return true;
    }

    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; flush(); }, 450);
    }

    function flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (flushing) { queued = true; return flushing; }
      flushing = push().finally(() => {
        flushing = null;
        if (queued) { queued = false; schedule(); }
      });
      return flushing;
    }

    return {
      has: local.has,
      read: local.read,
      write: local.write,
      remove(resource) {
        local.remove(resource);
        clearScopedDirty(profileId, resource);
      },
      persist(resource, value) {
        local.write(resource, value);
        markScopedDirty(profileId, resource);
        schedule();
        return Promise.resolve();
      },
      flush,
      async load(resource) {
        const localValue = local.read(resource);
        if (isScopedDirty(profileId, resource)) {
          if (localValue === null) { clearScopedDirty(profileId, resource); return null; }
          try {
            setSyncStatus("saving");
            await apiJSON(resourceURL(resource), { method: "PUT", body: JSON.stringify(localValue) });
            clearScopedDirty(profileId, resource);
            setSyncStatus("saved");
            return localValue;
          } catch {
            setSyncStatus("offline");
            return localValue;
          }
        }
        try {
          setSyncStatus("loading");
          const value = await apiJSON(resourceURL(resource));
          if (Array.isArray(value)) {
            local.write(resource, value);
            setSyncStatus("saved");
            return value;
          }
        } catch {}
        setSyncStatus("offline");
        return localValue;
      },
    };
  }

  function createRepositoryFor(profileId) {
    return createRepository(createRemoteStorageAdapter(profileId));
  }

  const profilesAdapter = createStorageAdapter(() => PROFILES_KEY);
  const legacyAdapter = createStorageAdapter((resource) => LEGACY_KEYS[resource]);

  let repo = null;

  /* ---------- state ---------- */
  let players = [];
  let opponents = LOCAL_OPPONENTS.slice();
  let state = {
    mode: "match",
    game: "01",
    score: 501,
    len: 1,
    practice: "target",
    darts: 21,
    atwMarks: 1,
    pAtwMarks: 1,
    pBobs: { hard: false, reverse: false, even: false },
    slots: [
      { source: "known", playerId: null, difficulty: "steady" },
      { source: "ai", playerId: null, difficulty: "sharp" },
    ],
    firstThrower: 0,
  };

  let active = [];
  function normalizeRecentTimestamps(rows, now = Date.now()) {
    let changed = false;
    const next = rows.map((row, idx) => {
      if (Number.isFinite(row.at) && row.at > 0) return row;
      changed = true;
      return { ...row, at: now - idx * 6 * 60 * 60 * 1000 };
    });
    return { rows: next, changed };
  }
  let recent = [];

  /* play view state — games live on the backend; this is view state only */
  let playId = null;
  let playMatch = null;
  let playGameIndex = 0;
  let playMult = 1;
  let playMsg = "";
  let pendingVisitMsg = "";
  let goHomeAfterSheet = false;
  let aiTimer = null;
  let aiPlay = null;
  let pendingAiFinal = null;
  /* active matches fetched from the backend for the home list */
  let matchList = [];

  /* view state: "home" | "hub" | "stats" */
  let view = "home";
  let booted = false;
  let appLoading = false;

  function setAppLoading(on) {
    appLoading = on;
    const el = $("#app-loading");
    if (el) el.hidden = !on;
  }

  /* practice hub quick start */
  let hubMode = "target";
  let hubDarts = 21;
  let hubAtwMarks = 1;
  let hubBobs = { hard: false, reverse: false, even: false };

  /* profile identity (display name shown in greeting, chip, and profile page) */
  let profiles = { list: [], activeId: null };
  let profile = { name: "Player", initials: "P" };
  let profileToken = 0;
  let profilesFromStorage = false;
  let profileSyncTimer = null;

  const activeProfile = () => profiles.list.find((p) => p.id === profiles.activeId) || profiles.list[0] || null;
  const newProfileId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  function normalizeProfileRecord(p) {
    if (!p || typeof p !== "object" || !p.id) return null;
    const name = String(p.name || "Player").replace(/\s+/g, " ").trim().slice(0, 40) || "Player";
    return { id: String(p.id), name, initials: p.initials || initialsOf(name) };
  }

  async function pushProfiles() {
    if (!profiles.list.length) return false;
    try {
      for (const p of profiles.list) {
        await apiJSON("/profiles", { method: "POST", body: JSON.stringify({ id: p.id, name: p.name, initials: p.initials }) });
        await apiJSON(profileURL(p.id), { method: "PATCH", body: JSON.stringify({ name: p.name, initials: p.initials }) });
      }
      if (profiles.activeId) {
        await apiJSON("/profiles/active", { method: "PUT", body: JSON.stringify({ activeId: profiles.activeId }) });
      }
      setSyncStatus("saved");
      return true;
    } catch {
      setSyncStatus("offline");
      return false;
    }
  }

  function scheduleProfileSync() {
    if (profileSyncTimer) clearTimeout(profileSyncTimer);
    profileSyncTimer = setTimeout(() => { profileSyncTimer = null; pushProfiles(); }, 600);
  }

  async function saveProfiles() {
    await profilesAdapter.persist("profiles", profiles);
    scheduleProfileSync();
  }

  async function loadProfiles() {
    const saved = await profilesAdapter.read("profiles");
    if (saved && Array.isArray(saved.list) && saved.list.length) {
      const list = saved.list.map(normalizeProfileRecord).filter(Boolean);
      if (list.length) {
        profilesFromStorage = true;
        profiles = { list, activeId: saved.activeId };
        if (!list.some((p) => p.id === profiles.activeId)) profiles.activeId = list[0].id;
        return;
      }
    }

    /* first run on this build: bring the single legacy profile forward */
    const legacyProfile = await legacyAdapter.read("profile");
    const legacyName = legacyProfile && typeof legacyProfile.name === "string" && legacyProfile.name.trim()
      ? legacyProfile.name.trim() : "Player";
    const record = {
      id: "default", name: legacyName,
      initials: (legacyProfile && legacyProfile.initials) || initialsOf(legacyName),
    };
    profiles = { list: [record], activeId: record.id };

    const scoped = createStorageAdapter((resource) => scopedKey(record.id, resource));
    for (const resource of DATA_RESOURCES) {
      if (scoped.has(resource) || !legacyAdapter.has(resource)) continue;
      const value = await legacyAdapter.read(resource);
      if (value !== null) scoped.write(resource, value);
    }
    await profilesAdapter.persist("profiles", profiles);
  }

  async function syncProfiles() {
    setSyncStatus("loading");
    const tombstones = readTombstones();
    try {
      for (const id of tombstones) {
        try { await apiJSON(profileURL(id), { method: "DELETE" }); } catch {}
      }

      const fetchList = async () => {
        const remote = await apiJSON("/profiles");
        const raw = remote && Array.isArray(remote.list) ? remote.list : [];
        const list = raw.map(normalizeProfileRecord).filter((p) => p && !tombstones.has(p.id));
        return { list, activeId: remote && remote.activeId };
      };

      let remote = await fetchList();
      const localList = profiles.list.filter((p) => !tombstones.has(p.id));
      const shouldImportMissing = profilesFromStorage || remote.list.length === 0;
      const missing = shouldImportMissing ? localList.filter((p) => !remote.list.some((r) => r.id === p.id)) : [];
      if (missing.length) {
        const data = {};
        for (const p of missing) data[p.id] = scopedDataForUpload(p.id);
        await apiJSON("/import/local", {
          method: "POST",
          body: JSON.stringify({ profiles: { list: missing, activeId: profiles.activeId }, data }),
        });
        remote = await fetchList();
      }

      if (remote.list.length) {
        const merged = remote.list.map((rp) => localList.find((lp) => lp.id === rp.id) || rp);
        const localActive = profiles.activeId;
        const activeId = merged.some((p) => p.id === localActive)
          ? localActive
          : (merged.some((p) => p.id === remote.activeId) ? remote.activeId : merged[0].id);
        profiles = { list: merged, activeId };
      }
      await profilesAdapter.persist("profiles", profiles);

      const remoteIds = new Set(remote.list.map((p) => p.id));
      let tombstonesChanged = false;
      for (const id of [...tombstones]) {
        if (!remoteIds.has(id)) { tombstones.delete(id); tombstonesChanged = true; }
      }
      if (tombstonesChanged) writeTombstones(tombstones);

      await pushProfiles();
      for (const p of profiles.list) {
        if (!(await pushDirtyScopedData(p.id))) break;
      }
    } catch {
      setSyncStatus("offline");
    }
  }

  async function hydrate(targetRepo = repo, profileId = profiles.activeId, token = null) {
    const saved = await targetRepo.hydrate();
    if (token !== null && token !== profileToken) return false;
    players = Array.isArray(saved.players) ? saved.players : [];
    /* the registry only holds practice drills now — matches live on the
       backend and are listed through refreshMatches() */
    active = (Array.isArray(saved.active) ? saved.active : [])
      .filter((g) => g && g.kind === "practice" && g.id && g.state);
    recent = Array.isArray(saved.recent) ? saved.recent : [];
    const stamped = normalizeRecentTimestamps(recent);
    recent = stamped.rows;
    if (stamped.changed) targetRepo.recentResults.save(recent);
    active.forEach((g) => {
      if (g.practice === "checkout") {
        const p = (((g.state || {}).players) || [])[0] || {};
        const recomputed = x01VisitCount(p.history || [], p.score === 0);
        g.visits = Math.max(Number(g.visits) || 0, recomputed);
      }
    });
    state.slots.forEach((slot) => {
      if (slot.source === "known" && !playerById(slot.playerId)) {
        slot.playerId = players[0] ? players[0].id : null;
      }
    });
    await refreshMatches();
    return true;
  }

  /* ---------- helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const targetName = (t) => (t === "SB" ? "Single bull" : t === "DB" ? "Double bull" : t);
  const playerById = (id) => players.find((p) => p.id === id);
  const diffById = (id) => opponents.find((d) => d.id === id);
  const defaultOpponent = () => opponents[Math.min(2, opponents.length - 1)] || opponents[0] || LOCAL_OPPONENTS[2];

  function applyOpponents(list) {
    if (!Array.isArray(list) || !list.length) return;
    opponents = list;
    state.slots.forEach((slot) => {
      if (slot.source === "ai" && !diffById(slot.difficulty)) slot.difficulty = defaultOpponent().id;
    });
  }

  async function hydrateOpponents() {
    try {
      applyOpponents(await opponent.listOpponents());
      if (booted) { renderSlots(); renderFirstThrower(); }
    } catch {}
  }
  const initialsOf = (name) =>
    name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

  function timeAgo(ts) {
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.round(hrs / 24);
    if (days < 7) return `${days}d ago`;
    if (days < 30) return `${Math.round(days / 7)}w ago`;
    if (days < 365) return `${Math.round(days / 30)}mo ago`;
    return `${Math.round(days / 365)}y ago`;
  }

  /* "When" labels are computed from the row's stored timestamp at render time;
     r.when is only a fallback for legacy rows that never got an `at` stamp. */
  function whenLabel(r) {
    if (r && Number.isFinite(r.at) && r.at > 0) return timeAgo(r.at);
    return (r && r.when) || "—";
  }

  function toast(msg) {
    const box = $("#toaster");
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span class="toast__dot" aria-hidden="true"></span><span>${esc(msg)}</span>`;
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add("is-in"));
    setTimeout(() => {
      el.classList.remove("is-in");
      setTimeout(() => el.remove(), 250);
    }, 2600);
  }

  /* ---------- new-version detection ---------- */
  /* The frontend image bakes a version.json at build time (frontend/Dockerfile,
     fed by build-push-darts.sh). Poll it and prompt for a reload when a newer
     deploy lands, so an open tab doesn't sit on a stale UI. The prompt is
     click-to-reload on purpose: a game may be in progress and we never want to
     yank the screen mid-throw. */
  const UPDATE_POLL_MS = 5 * 60 * 1000;
  let deployedVersion = null;    // { version, builtAt } for this page load baseline
  let updatePromptShown = false;
  let lastUpdateCheckAt = 0;

  async function fetchDeployedVersion() {
    const res = await fetch("version.json", { cache: "no-store" });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") || "";
    if (!type.includes("application/json")) return null; // SPA fallback served index.html
    const data = await res.json();
    if (!data || typeof data.version !== "string" || !data.version) return null;
    return { version: data.version, builtAt: (typeof data.builtAt === "string" && data.builtAt) ? data.builtAt : null };
  }

  function showUpdatePrompt() {
    if (updatePromptShown) return;
    updatePromptShown = true;
    const box = $("#toaster");
    const el = document.createElement("div");
    el.className = "toast toast--update";
    el.setAttribute("role", "alert");
    el.innerHTML = '<span class="toast__dot" aria-hidden="true"></span>' +
      "<span>A new version is available.</span>" +
      '<button type="button" class="btn btn--primary toast__action">Reload</button>';
    el.querySelector(".toast__action").addEventListener("click", () => window.location.reload());
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add("is-in"));
  }

  async function checkForUpdate() {
    if (updatePromptShown) return;
    lastUpdateCheckAt = Date.now();
    let verInfo = null;
    try { verInfo = await fetchDeployedVersion(); } catch { return; } // offline, or version.json not deployed
    if (!verInfo) return;
    if (deployedVersion === null) { deployedVersion = verInfo; return; } // first read is the baseline
    if (verInfo.version !== deployedVersion.version) showUpdatePrompt();
  }

  function startUpdateWatch() {
    checkForUpdate();
    setInterval(checkForUpdate, UPDATE_POLL_MS);
    /* Re-check when the tab/PWA returns to the foreground, throttled. */
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastUpdateCheckAt < 60 * 1000) return;
      checkForUpdate();
    });
  }

  /* ---------- segmented controls ---------- */
  function bindSegGroup(container, attr, onPick, forceDefault) {
    container.addEventListener("click", (e) => {
      const btn = e.target.closest(`[${attr}]`);
      if (!btn || !container.contains(btn)) return;
      $$(`[${attr}]`, container).forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      onPick(btn.getAttribute(attr), btn);
    });
    if (forceDefault) onPick(forceDefault);
  }

  /* Toggle-chip groups (Bob's 27 option rules): each chip flips its own
     key in the options object and keeps its pressed state in sync. */
  function bindToggleGroup(attr, options) {
    const btns = $$(`[${attr}]`);
    if (!btns.length) return;
    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute(attr);
        options[key] = !options[key];
        btn.classList.toggle("is-active", options[key]);
        btn.setAttribute("aria-pressed", String(options[key]));
      });
    });
  }

  /* ---------- player slots ---------- */
  function slotDisplay(slot, i) {
    if (slot.source === "ai") {
      const d = diffById(slot.difficulty) || defaultOpponent();
      return { initials: "AI", name: `AI · ${d.label}`, isAi: true };
    }
    const p = playerById(slot.playerId);
    if (!p) return { initials: "+", name: "Choose player", isAi: false };
    return { initials: p.initials || initialsOf(p.name), name: p.short || p.name, isAi: false };
  }

  function renderSlots() {
    const wrap = $("#slots");
    wrap.innerHTML = state.slots.map((slot, i) => {
      const d = slotDisplay(slot, i);
      const knownBody = `
        <div class="chips">
          ${players.map((p) => `
            <button type="button" class="chip ${slot.source === "known" && slot.playerId === p.id ? "is-active" : ""}"
              data-slot="${i}" data-pick="${p.id}">${esc(p.short || p.name)}</button>
          `).join("")}
          <button type="button" class="chip chip--add" data-slot="${i}" data-add="1">+ New player</button>
        </div>`;
      const aiBody = `
        <div class="diffs" data-slot="${i}">
          ${opponents.map((df) => `
            <button type="button" class="diff ${slot.difficulty === df.id ? "is-active" : ""}"
              data-slot="${i}" data-diff="${df.id}" aria-pressed="${slot.difficulty === df.id}">
              <span class="diff__body">
                <span class="diff__label">${esc(df.label)}</span>
                <span class="diff__desc">${esc(df.desc)}</span>
              </span>
              <span class="diff__pips" aria-hidden="true">
                ${[1, 2, 3, 4, 5].map((n) => `<span class="pip ${n <= df.rank ? "pip--on" : ""}"></span>`).join("")}
              </span>
            </button>
          `).join("")}
        </div>`;

      return `
        <div class="slot" data-slotcard="${i}">
          <div class="slot__top">
            <span class="slot__avatar ${d.isAi ? "slot__avatar--ai" : ""}">${esc(d.initials)}</span>
            <span class="slot__meta">
              <span class="slot__role">Player ${i + 1}</span>
              <span class="slot__name">${esc(d.name)}</span>
            </span>
          </div>
          <div class="seg slot__source" role="group" aria-label="Player ${i + 1} opponent type">
            <button type="button" class="seg__btn ${slot.source === "known" ? "is-active" : ""}"
              data-slot="${i}" data-src="known" aria-pressed="${slot.source === "known"}">Human</button>
            <button type="button" class="seg__btn ${slot.source === "ai" ? "is-active" : ""}"
              data-slot="${i}" data-src="ai" aria-pressed="${slot.source === "ai"}">AI opponent</button>
          </div>
          <div class="slot__body">${slot.source === "ai" ? aiBody : knownBody}</div>
        </div>`;
    }).join("");
  }

  function renderFirstThrower() {
    const wrap = $("#firstthrow");
    wrap.innerHTML = state.slots.map((slot, i) => {
      const d = slotDisplay(slot, i);
      return `<button type="button" class="chip ${state.firstThrower === i ? "is-active" : ""}"
        data-first="${i}">${esc(d.name)}</button>`;
    }).join("");
  }

  /* ---------- active games ---------- */
  /* Practice drills keep a local registry entry (their backend session has
     no list endpoint); matches come from GET /matches with full state. */
  function matchCardRow(m) {
    const scores = m.game_scores || {};
    return {
      kind: "match",
      id: m.id,
      game: m.type,
      starting: m.starting_score,
      marksPer: (m.current_game_state && m.current_game_state.marks_per) || 1,
      len: m.total_games,
      legsWon: (m.players || []).map((p) => scores[p.id] || 0),
      players: (m.players || []).map((p) => ({ name: p.name })),
      startedAt: Date.parse(m.created_at) || Date.now(),
      state: m,
    };
  }

  async function refreshMatches() {
    try {
      const rows = await apiJSON("/matches");
      const list = Array.isArray(rows) ? rows : [];
      const actives = list.filter((r) => r && r.status === "active" && r.id);
      const states = await Promise.all(actives.map((r) =>
        apiJSON(`/matches/${encodeURIComponent(r.id)}`).then((x) => x && x.match).catch(() => null)));
      matchList = states.filter(Boolean).map(matchCardRow);
    } catch {
      matchList = [];
    }
  }

  const activeRows = () =>
    [...active, ...matchList].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));

  const checkoutDartsUsed = (s) => {
    const p = s && s.players && s.players[0];
    if (!p) return 0;
    return (p.history || []).length + (p.turn_darts || []).length;
  };

  function activeMeta(g) {
    if (g.kind === "practice") {
      const s = g.state || {};
      if (g.practice === "target") {
        return { title: `Target practice · ${targetName(s.target)}`, meta: `${s.done || 0} / ${s.darts} darts`, fill: ((s.done || 0) / (s.darts || 1)) * 100 };
      }
      if (g.practice === "checkout") {
        const darts = checkoutDartsUsed(s);
        return { title: `Checkout practice · ${g.score}`, meta: `${darts} darts used`, fill: Math.min(100, (darts / 3) * 100) };
      }
      if (g.practice === "x01") {
        const remaining = s.remaining != null ? s.remaining : 301;
        return {
          title: `301 drill · ${remaining} left`,
          meta: `${s.darts || 0} darts · ${s.visits || 0} visits`,
          fill: ((301 - remaining) / 301) * 100,
        };
      }
      if (g.practice === "atw") {
        return {
          title: `ATW drill · ${Number(s.marks_per) === 3 ? "3 marks" : "1 mark"}`,
          meta: `At ${s.target} · ${s.darts || 0} darts`,
          fill: ((s.progress || 0) / 21) * 100,
        };
      }
      if (g.practice === "cricket") {
        return {
          title: "Cricket drill · clear the board",
          meta: `${s.closed || 0}/7 closed · ${s.visits || 0} visits · ${s.darts || 0} darts`,
          fill: ((s.closed || 0) / 7) * 100,
        };
      }
      if (g.practice === "bobs27") {
        const stations = s.stations || 21;
        return {
          title: `Bob's 27 · score ${s.score || 0}`,
          meta: `At ${s.target || "—"} · ${s.progress || 0} / ${stations} stations`,
          fill: ((s.progress || 0) / stations) * 100,
        };
      }
      return { title: "Practice session", meta: "", fill: 0 };
    }
    const firstTo = Math.ceil(g.len / 2);
    const played = g.legsWon[0] + g.legsWon[1];
    const total = firstTo * 2 - 1;
    const label = g.game === "cricket" ? "Cricket" : g.game === "atw" ? `Around the world${Number(g.marksPer) === 3 ? " · 3 marks" : ""}` : `01 · ${g.starting}`;
    const legText = g.len === 1 ? `${label} · In progress` : `${label} · Leg ${g.legsWon[0] + g.legsWon[1] + 1}`;
    return {
      title: `${g.players[0].name} vs ${g.players[1].name}`,
      meta: legText,
      score: `${g.legsWon[0]}–${g.legsWon[1]}`,
      fill: (played / total) * 100,
    };
  }

  const badgeOf = (g) => {
    if (g.kind === "practice") {
      return g.practice === "target" ? "Target"
        : g.practice === "checkout" ? "Checkout"
          : g.practice === "x01" ? "301"
            : g.practice === "atw" ? "ATW"
              : g.practice === "bobs27" ? "Bob's 27"
                : "Cricket";
    }
    return g.game === "cricket" ? "Cricket" : g.game === "atw" ? "Around the world" : `01 · ${g.starting}`;
  };

  function activeCardHtml(g) {
    const m = activeMeta(g);
    const score = "score" in m
      ? `<span class="active-card__score od-nowrap">${esc(m.score)}</span>` : "";
    return `
      <article class="active-card" data-id="${g.id}">
        <div class="active-card__top">
          <span class="badge badge--live">${esc(badgeOf(g))}</span>
          ${score}
        </div>
        <div class="od-stack" style="--od-gap:2px">
          <h3 class="od-truncate" style="font-size:var(--fs-sm);color:var(--text-strong)">${esc(m.title)}</h3>
          <span class="active-card__meta" style="font-size:var(--fs-xs);color:var(--muted)">${esc(m.meta)} · started ${timeAgo(g.startedAt)}</span>
        </div>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(m.fill)}" aria-label="Progress">
          <div class="progress__fill" style="width:${Math.max(4, Math.min(100, m.fill))}%"></div>
        </div>
        <div class="active-card__foot">
          <button type="button" class="btn btn--ghost" data-resume="${g.id}">Resume ${ICON.chevron}</button>
          <button type="button" class="iconbtn iconbtn--danger" data-discard="${g.id}" aria-label="Discard this game">${ICON.trash}</button>
        </div>
      </article>`;
  }

  function emptyActiveHtml(title, body) {
    return `
      <div class="empty">
        <span class="empty__icon">${ICON.target}</span>
        <span class="empty__title">${esc(title)}</span>
        <span class="empty__body">${esc(body)}</span>
      </div>`;
  }

  function renderActive() {
    const wrap = $("#active-list");
    const count = $("#active-count");
    const rows = activeRows();
    count.hidden = rows.length === 0;
    count.textContent = `${rows.length} live`;

    if (rows.length === 0) {
      wrap.innerHTML = emptyActiveHtml(
        "Nothing on the board",
        "Start a match or a practice above — anything you leave unfinished shows up here so you can pick it straight back up."
      );
      return;
    }

    wrap.innerHTML = rows.map(activeCardHtml).join("");
  }

  /* hub: practice-only active list */
  function renderHubActive() {
    const wrap = $("#hub-active-list");
    const count = $("#hub-active-count");
    if (!wrap || !count) return;
    const practiceActive = active.filter((g) => g.kind === "practice");
    count.hidden = practiceActive.length === 0;
    count.textContent = `${practiceActive.length} live`;

    if (practiceActive.length === 0) {
      wrap.innerHTML = emptyActiveHtml(
        "No practice running",
        "Start a session with Quick start — anything you leave unfinished shows up here to pick straight back up."
      );
      return;
    }

    wrap.innerHTML = practiceActive.map(activeCardHtml).join("");
  }

  /* ---------- recent results ---------- */
  const HOME_RECENT_LIMIT = 10;

  function resultRowHtml(r, idx) {
    let matchup;
    if (r.a) {
      const aWin = r.winner === "a";
      matchup = `<span class="${aWin ? "win" : ""}">${esc(r.a)}</span> <span style="color:var(--faint)">vs</span> <span class="${!aWin ? "win" : ""}">${esc(r.b)}</span>`;
    } else {
      matchup = esc(r.label);
    }
    return `
        <tr class="rtable__row rtable__row--click" data-result-idx="${idx}" tabindex="0" role="button" aria-label="View details for ${esc(r.type)} ${esc(r.result)}">
          <td class="cell-when" data-label="When">${esc(whenLabel(r))}</td>
          <td class="cell-type" data-label="Type">${esc(r.type)}</td>
          <td class="cell-matchup" data-label="Matchup">${matchup}</td>
          <td class="cell-result" data-label="Result">${esc(r.result)}</td>
          <td class="cell-stat" data-label="Key stat">${esc(r.stat)}</td>
        </tr>`;
  }

  function renderRecent() {
    const body = $("#recent-body");
    if (!body) return;
    const rows = recent.slice(0, HOME_RECENT_LIMIT);
    body.innerHTML = rows.map((r, i) => resultRowHtml(r, i)).join("");
    const empty = $("#recent-empty");
    const wrap = $("#recent-wrap");
    const viewAll = $("#recent-view-all");
    if (empty) empty.hidden = recent.length > 0;
    if (wrap) wrap.hidden = recent.length === 0;
    if (viewAll) viewAll.hidden = recent.length === 0;
  }

  function renderResultsPage() {
    const body = $("#results-body");
    if (!body) return;
    $("#results-count").textContent = recent.length ? `${recent.length} result${recent.length === 1 ? "" : "s"}` : "";
    $("#results-empty").hidden = recent.length > 0;
    $("#results-wrap").hidden = recent.length === 0;
    $("#results-sub").textContent = recent.length
      ? `${recent.length} saved result${recent.length === 1 ? "" : "s"} for this profile. Tap one to see the details.`
      : "Every match and practice session saved to this profile.";
    body.innerHTML = recent.map((r, i) => resultRowHtml(r, i)).join("");
  }

  function resultWhenText(r) {
    if (r && Number.isFinite(r.at)) {
      const d = new Date(r.at);
      if (!Number.isNaN(d.getTime())) {
        return `${timeAgo(r.at)} · ${d.toLocaleString()}`;
      }
    }
    return (r && r.when) || "—";
  }

  function summaryRowsHtml(rows) {
    return `<dl class="summary">${rows.map(([k, v]) => `
        <div class="summary__row"><dt>${esc(k)}</dt><dd>${esc(String(v ?? "—"))}</dd></div>`).join("")}</dl>`;
  }

  function practiceDetailRows(r) {
    const rows = [
      ["When", resultWhenText(r)],
      ["Type", r.type || "Practice"],
      ["Session", r.label || "—"],
      ["Result", r.result || "—"],
      ["Key stat", r.stat || "—"],
    ];
    if (r.x01) {
      const x = r.x01;
      rows.push(["Starting score", x.starting ?? 301]);
      rows.push(["Darts thrown", x.darts ?? "—"]);
      rows.push(["Visits", x.visits ?? "—"]);
      rows.push(["3-dart avg", Number.isFinite(x.avg3) ? x.avg3.toFixed(1) : "—"]);
      rows.push(["1-dart avg", Number.isFinite(x.avg1) ? x.avg1.toFixed(2) : "—"]);
      rows.push(["Busts", x.busts ?? "—"]);
      rows.push(["0-score visits", x.zero_visits ?? "—"]);
      rows.push(["Checked out", x.cleared ? "Yes" : "No"]);
    } else if (r.bob) {
      const b = r.bob;
      const rate = b.darts ? Math.round((b.hits / b.darts) * 100) : null;
      rows.push(["Final score", b.score ?? "—"]);
      rows.push(["Accuracy", rate === null ? "—" : `${rate}% (${b.hits || 0}/${b.darts || 0} darts)`]);
      rows.push(["Eliminated", b.eliminated ? "Yes" : "No"]);
      const doubles = b.doubles || {};
      const hit = Object.entries(doubles).filter(([, v]) => (v.hits || 0) > 0).map(([k, v]) => `${bobsDoubleLabel(k)} ${v.hits}/${v.darts}`);
      const miss = Object.entries(doubles).filter(([, v]) => (v.darts || 0) > 0 && (v.hits || 0) === 0).map(([k]) => bobsDoubleLabel(k));
      if (hit.length) rows.push(["Doubles hit", hit.join(", ")]);
      if (miss.length) rows.push(["No hits on", miss.join(", ")]);
    } else if (r.cricket) {
      const c = r.cricket;
      rows.push(["Darts thrown", c.darts ?? "—"]);
      rows.push(["Visits", c.visits ?? "—"]);
      rows.push(["Marks", c.marks ?? "—"]);
      rows.push(["MPR", Number.isFinite(c.mpr) ? c.mpr.toFixed(2) : "—"]);
    } else if (r.atw) {
      const a = r.atw;
      const rate = a.darts ? Math.round((a.hits / a.darts) * 100) : null;
      rows.push(["Darts thrown", a.darts ?? "—"]);
      rows.push(["Visits", a.visits ?? "—"]);
      rows.push(["Hits", a.hits ?? "—"]);
      rows.push(["Hit rate", rate === null ? "—" : `${rate}%`]);
      rows.push(["Rounds at bull", a.bull_rounds ?? "—"]);
    }
    return rows;
  }

  function matchDetailRows(r) {
    return [
      ["When", resultWhenText(r)],
      ["Type", r.type || "Match"],
      ["Players", r.a && r.b ? `${r.a} vs ${r.b}` : "—"],
      ["Result", r.result || "—"],
      ["Key stat", r.stat || "—"],
    ];
  }

  /* Deleting a saved result removes the row from the profile's recent list
     and, best effort, the backend record behind it: the match (which cascades
     to its games) or the persisted practice-drill session. The row stays
     deleted even if the backend call fails — the record may already be gone. */
  async function deleteSavedResult(idx) {
    const r = recent[idx];
    if (!r) return;
    recent.splice(idx, 1);
    repo.recentResults.save(recent);
    const cleanup = [];
    if (r.matchId) cleanup.push(apiJSON(`/matches/${encodeURIComponent(r.matchId)}`, { method: "DELETE" }).catch(() => {}));
    if (r.practiceId) cleanup.push(apiJSON(`/practice/sessions/${encodeURIComponent(r.practiceId)}`, { method: "DELETE" }).catch(() => {}));
    await Promise.allSettled(cleanup);
    renderRecent();
    renderResultsPage();
    renderHub();
    renderHomeStats();
    if (view === "stats") renderStats();
    toast("Result deleted");
  }

  async function openResultDetail(idx) {
    const r = recent[idx];
    if (!r) return;
    const isMatch = !!(r.a && r.b);
    const title = isMatch ? (r.type || "Match") : (r.type || "Practice");
    const baseRows = isMatch ? matchDetailRows(r) : practiceDetailRows(r);
    const bodyId = `result-detail-${Date.now()}`;

    openSheet(title, `
      ${summaryRowsHtml(baseRows)}
      <div id="${bodyId}">${r.matchId ? '<p class="note">Loading match details…</p>' : ""}</div>
      <button type="button" class="btn btn--danger btn--block" id="result-detail-delete">Delete result</button>
      <button type="button" class="btn btn--ghost btn--block" id="result-detail-close">Close</button>`);

    const closeBtn = $("#result-detail-close");
    if (closeBtn) closeBtn.addEventListener("click", closeSheet);

    /* two-tap confirm so a stray tap can't wipe a result */
    const delBtn = $("#result-detail-delete");
    if (delBtn) delBtn.addEventListener("click", () => {
      if (delBtn.dataset.confirm !== "1") {
        delBtn.dataset.confirm = "1";
        delBtn.textContent = "Tap again to confirm delete";
        return;
      }
      closeSheet();
      deleteSavedResult(idx);
    });

    if (!r.matchId) return;
    const target = document.getElementById(bodyId);
    if (!target) return;
    try {
      const [resp, stats] = await Promise.all([
        apiJSON(`/matches/${encodeURIComponent(r.matchId)}`),
        apiJSON(`/matches/${encodeURIComponent(r.matchId)}/stats`).catch(() => null),
      ]);
      if (!target.isConnected) return;
      const match = resp && resp.match;
      if (!match) {
        target.innerHTML = `<p class="note">Saved match details are no longer available.</p>`;
        return;
      }
      const playerById = new Map((match.players || []).map((p) => [p.id, p]));
      const scoreLine = (match.players || []).map((p) => `${p.name} ${(match.game_scores || {})[p.id] || 0}`).join(" · ");
      const winner = match.winner_id ? (playerById.get(match.winner_id)?.name || "Winner") : null;
      const legs = Array.isArray(match.leg_history) ? match.leg_history : [];
      const extra = [
        ["Format", `${match.type === "x01" ? `01 · ${match.starting_score || 501}` : match.type === "cricket" ? "Cricket" : match.type === "atw" ? "Around the world" : (match.type || "Match")}${match.total_games > 1 ? ` · Best of ${match.total_games}` : ""}`],
        ["Match score", scoreLine || "—"],
        ["Legs played", legs.length ? String(legs.length) : (match.total_games ? String(match.total_games) : "—")],
        ["Status", match.status || "—"],
      ];
      if (winner) extra.push(["Winner", winner]);

      const playerRows = (match.players || []).map((p) => {
        const totals = (stats && stats.totals && stats.totals[p.id]) || {};
        const avg = stats && stats.averages && Number.isFinite(stats.averages[p.id]) ? stats.averages[p.id] : null;
        const mpr = stats && stats.mpr && Number.isFinite(stats.mpr[p.id]) ? stats.mpr[p.id] : null;
        const darts = totals.darts || 0;
        if (match.type === "cricket") {
          return [p.name, `${(mpr || 0).toFixed(2)} MPR · ${darts} darts`];
        }
        if (match.type === "atw") {
          const atw = (stats && stats.atw && stats.atw[p.id]) || null;
          if (atw && atw.darts) {
            const rate = ((atw.hits / atw.darts) * 100).toFixed(0);
            return [p.name, `${rate}% hits · ${atw.hits}/${atw.darts} darts · ${atw.visits || 0} visits`];
          }
          return [p.name, `${darts} darts`];
        }
        return [p.name, `${(avg || 0).toFixed(1)} avg · ${darts} darts`];
      });

      const legLines = legs.map((leg, i) => {
        const legWinner = leg.winner_id ? (playerById.get(leg.winner_id)?.name || "Winner") : "No winner";
        const parts = [];
        if (leg.points && typeof leg.points === "object") {
          const pts = Object.entries(leg.points).map(([pid, v]) => `${playerById.get(pid)?.name || "Player"}: ${v} pts`);
          if (pts.length) parts.push(pts.join(", "));
        }
        if (leg.marks && typeof leg.marks === "object") {
          const m = Object.entries(leg.marks).map(([pid, v]) => `${playerById.get(pid)?.name || "Player"}: ${v} marks`);
          if (m.length) parts.push(m.join(", "));
        }
        return [`Leg ${i + 1}`, [legWinner, ...parts].join(" · ")];
      });

      target.innerHTML = `
        <p class="note" style="margin-top:var(--s3)">Match details</p>
        ${summaryRowsHtml(extra)}
        ${playerRows.length ? `<p class="note" style="margin-top:var(--s3)">Player stats</p>${summaryRowsHtml(playerRows)}` : ""}
        ${legLines.length ? `<p class="note" style="margin-top:var(--s3)">Legs</p>${summaryRowsHtml(legLines)}` : ""}`;
    } catch (err) {
      if (!target.isConnected) return;
      target.innerHTML = `<p class="note">Could not load match details. ${esc(err && err.message ? err.message : "")}</p>`;
    }
  }

  function renderHomeStats() {
    const matches = matchRows();
    const avgs = matches.map(avgOf).filter((n) => n !== null);
    const matchCount = avgs.length;
    const bestAvg = matchCount ? Math.max(...avgs) : null;
    const checkouts = recent.map(clearDartsOf).filter((n) => n !== null);
    const bestCheckout = checkouts.length ? Math.min(...checkouts) : null;
    const checkoutRow = bestCheckout === null ? null : recent.find((r) => clearDartsOf(r) === bestCheckout);

    const avgEl = $("#home-avg");
    if (avgEl) avgEl.textContent = bestAvg === null ? "—" : bestAvg.toFixed(1);
    const avgNote = $("#home-avg-note");
    if (avgNote) avgNote.textContent = bestAvg === null
      ? "No matches yet"
      : `${matchCount} match${matchCount === 1 ? "" : "es"}`;

    const checkoutEl = $("#home-checkout");
    if (checkoutEl) checkoutEl.innerHTML = bestCheckout === null
      ? "—" : `${bestCheckout}<span class="stat__unit">${bestCheckout === 1 ? "dart" : "darts"}</span>`;
    const checkoutNote = $("#home-checkout-note");
    if (checkoutNote) checkoutNote.textContent = checkoutRow
      ? `${checkoutRow.label || checkoutRow.type} · ${whenLabel(checkoutRow)}` : "No checkouts yet";

    const resultsEl = $("#home-results");
    if (resultsEl) resultsEl.textContent = String(recent.length);
    const resultsNote = $("#home-results-note");
    if (resultsNote) resultsNote.textContent = recent.length ? "Matches and practice" : "Start a session";

    const sub = $("#home-sub");
    if (sub) {
      if (bestAvg !== null) {
        sub.innerHTML = `Your best 3-dart average is <strong>${bestAvg.toFixed(1)}</strong> across ${matchCount} match${matchCount === 1 ? "" : "es"}. Keep the run going.`;
      } else if (recent.length) {
        sub.textContent = `${recent.length} result${recent.length === 1 ? "" : "s"} logged for this profile. Finish an 01 match to build a 3-dart average.`;
      } else {
        sub.textContent = "No results yet for this profile. Start a match or practice session to build your history.";
      }
    }
  }

  function renderHome() {
    renderHomeStats();
    renderActive();
    renderRecent();
  }

  /* ---------- practice hub ---------- */
  const typeOf = (r) => String(r.type || "");
  const is01 = (r) => /^01 · /.test(typeOf(r));
  const pctOf = (r) => {
    const m = /(\d+)\s*%/.exec(String(r.stat));
    return m ? Number(m[1]) : null;
  };
  const practiceRows = () => recent.filter((r) => typeOf(r).startsWith("Practice"));
  const matchRows = () => recent.filter((r) => r.a && r.b);
  const avgOf = (r) => {
    if (!is01(r)) return null;
    const m = /([\d.]+)\s*avg/i.exec(String(r.stat));
    return m ? Number(m[1]) : null;
  };
  const rateOf = (r) => (typeOf(r) === "Practice · Target" ? pctOf(r) : null);
  const atwRateOf = (r) => (typeOf(r) === "Around the world" ? pctOf(r) : null);
  /* Cricket MPR covers matches and the solo drill: match rows carry it in
     the stat string, drill sessions log a structured `cricket` tally. Rows
     from older builds without the tally are skipped. */
  const cricketMprOf = (r) => {
    if (typeOf(r) === "Cricket") {
      const m = /([\d.]+)\s*MPR/i.exec(String(r.stat));
      return m ? Number(m[1]) : null;
    }
    if (typeOf(r) === "Practice · Cricket") {
      return r.cricket && Number.isFinite(r.cricket.mpr) ? r.cricket.mpr : null;
    }
    return null;
  };
  const checkoutDartsOf = (r) => {
    const m = /(\d+)\s*dart/.exec(String(r.stat));
    return typeOf(r) === "Practice · Checkout" && m ? Number(m[1]) : null;
  };
  const clearDartsOf = (r) => (r.result === "Cleared" ? checkoutDartsOf(r) : null);

  /* Bob's 27 history records carry a structured `bob` payload: final score,
     hits/darts for accuracy, and a per-double tally for the hit/miss lists. */
  const bobsRows = () => practiceRows().filter((r) => typeOf(r) === "Practice · Bob's 27");
  const bobsScoreOf = (r) => (r.bob && Number.isFinite(r.bob.score) ? r.bob.score : null);
  const bobsAccOf = (r) => (r.bob && r.bob.darts ? (r.bob.hits / r.bob.darts) * 100 : null);
  const bobsHitsOf = (r) => (r.bob && Number.isFinite(r.bob.hits) ? r.bob.hits : null);

  /* 301 drill history records carry a structured `x01` payload: the session's
     3-/1-dart averages plus visits, busts, and 0-score visits. */
  const x01Rows = () => practiceRows().filter((r) => typeOf(r) === "Practice · 301");
  const x01Avg3Of = (r) => (r.x01 && Number.isFinite(r.x01.avg3) ? r.x01.avg3 : null);
  const x01Avg1Of = (r) => (r.x01 && Number.isFinite(r.x01.avg1) ? r.x01.avg1 : null);
  const bobsDoubleLabel = (k) => (String(k) === "25" ? "Double bull" : `D${k}`);

  function bobsDoubleTally(rows) {
    const tally = {};
    rows.forEach((r) => {
      const doubles = (r.bob && r.bob.doubles) || {};
      Object.keys(doubles).forEach((k) => {
        const v = doubles[k] || {};
        const hits = Number(v.hits) || 0;
        const darts = Number(v.darts) || 0;
        if (!darts) return;
        const row = tally[k] || (tally[k] = { hits: 0, darts: 0 });
        row.hits += hits;
        row.darts += darts;
      });
    });
    return tally;
  }

  function bobsDoubleListHtml(entries, fmt) {
    if (!entries.length) return `<li class="bobsdoubles__empty">Nothing logged yet</li>`;
    return entries
      .map(([k, v]) => `<li class="bobsdoubles__row"><span class="bobsdoubles__seg">${esc(bobsDoubleLabel(k))}</span><span class="bobsdoubles__val">${fmt(v)}</span></li>`)
      .join("");
  }

  function renderHubRecent() {
    if (!$("#hub-recent-body")) return;
    const rows = practiceRows().map((r) => ({ r, idx: recent.indexOf(r) })).filter((x) => x.idx >= 0);
    $("#hub-recent-empty").hidden = rows.length > 0;
    $("#hub-recent-wrap").hidden = rows.length === 0;
    $("#hub-recent-body").innerHTML = rows.map(({ r, idx }) => `
        <tr class="rtable__row rtable__row--click" data-result-idx="${idx}" tabindex="0" role="button" aria-label="View details for ${esc(r.type)} ${esc(r.result)}">
          <td class="cell-when" data-label="When">${esc(whenLabel(r))}</td>
          <td class="cell-type" data-label="Mode">${esc(String(r.type).replace(/^Practice · /, ""))}</td>
          <td class="cell-matchup" data-label="Session">${esc(r.label)}</td>
          <td class="cell-result" data-label="Result">${esc(r.result)}</td>
          <td class="cell-stat" data-label="Key stat">${esc(r.stat)}</td>
        </tr>`).join("");
  }

  function renderHubBests() {
    if (!$("#best-hit")) return;
    const rows = practiceRows();
    let bestRate = null, bestRateFrom = "";
    let fastest = null, fastestFrom = "";
    rows.forEach((r) => {
      const v = rateOf(r);
      if (v !== null && (bestRate === null || v > bestRate)) {
        bestRate = v;
        bestRateFrom = `${r.label} · ${whenLabel(r)}`;
      }
      const d = clearDartsOf(r);
      if (d !== null && (fastest === null || d < fastest)) {
        fastest = d;
        fastestFrom = `${r.label} · ${whenLabel(r)}`;
      }
    });

    $("#best-hit").innerHTML = bestRate === null
      ? "—" : `${bestRate}<span class="stat__unit">%</span>`;
    $("#best-hit-note").textContent = bestRate === null ? "No sessions yet" : bestRateFrom;

    $("#best-checkout").innerHTML = fastest === null
      ? "—" : `${fastest}<span class="stat__unit">${fastest === 1 ? "dart" : "darts"}</span>`;
    $("#best-checkout-note").textContent = fastest === null ? "No sessions yet" : fastestFrom;

    $("#best-sessions").textContent = String(rows.length);
    $("#best-sessions-note").textContent = rows.length ? "In your recent results" : "Finish one to start the count";
  }

  function renderHub() {
    renderHubActive();
    renderHubRecent();
    renderHubBests();
  }

  /* ---------- profile ---------- */
  function applyProfileChrome() {
    const name = profile.name || "Player";
    const initials = profile.initials || initialsOf(name);
    const hero = $("#hero-title");
    if (hero) hero.textContent = `Good evening, ${name}`;
    const chipName = $("#pf-chip-name");
    if (chipName) chipName.textContent = name;
    const chipBadge = $("#pf-chip-badge");
    if (chipBadge) chipBadge.textContent = initials;
  }

  function renderProfile() {
    if (!$("#pf-avatar")) return;
    const name = profile.name || "Player";
    $("#pf-avatar").textContent = profile.initials || initialsOf(name);
    $("#stats-title").textContent = name;
    const total = players.length;
    $("#pf-sub").textContent =
      `${total} player${total === 1 ? "" : "s"} · ${recent.length} result${recent.length === 1 ? "" : "s"} logged`;
  }

  const cleanProfileName = (value) => String(value || "").trim().replace(/\s+/g, " ").slice(0, 40);

  function profileNameError(name, exceptId = null) {
    if (!name) return "Enter a display name.";
    if (profiles.list.some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase())) {
      return "That name is already in use.";
    }
    return "";
  }

  function showProfileNameError(input, errorId, message) {
    const error = $(`#${errorId}`);
    if (error) { error.textContent = message; error.hidden = false; }
    if (input) input.focus();
  }

  function clearProfileNameError(input, errorId) {
    const error = $(`#${errorId}`);
    if (error) { error.hidden = true; error.textContent = ""; }
    if (input) input.removeAttribute("aria-invalid");
  }

  async function purgeProfileData(id) {
    if (repo) await repo.flush();
    const tombstones = readTombstones();
    tombstones.add(id);
    writeTombstones(tombstones);
    try { await apiJSON(profileURL(id), { method: "DELETE" }); } catch {}
    const scoped = createStorageAdapter((resource) => scopedKey(id, resource));
    DATA_RESOURCES.forEach((resource) => scoped.remove(resource));
    await scoped.flush();
    if (id === "default") {
      ["players", "active", "recent", "profile"].forEach((resource) => legacyAdapter.remove(resource));
      await legacyAdapter.flush();
    }
  }

  async function activateProfile(id, { persist = true, message = "" } = {}) {
    const next = profiles.list.find((p) => p.id === id);
    if (!next) return false;
    if (playId) {
      toast("Finish or leave this game before switching profiles.");
      return false;
    }
    const token = ++profileToken;
    profiles.activeId = next.id;
    if (persist) {
      await saveProfiles();
      try {
        await apiJSON("/profiles", { method: "POST", body: JSON.stringify({ id: next.id, name: next.name, initials: next.initials }) });
      } catch {}
    }
    if (repo) await repo.flush();
    const nextRepo = createRepositoryFor(next.id);
    repo = nextRepo;
    const ready = await hydrate(nextRepo, next.id, token);
    setAppLoading(false);
    if (!ready || token !== profileToken) return false;

    profile = next;
    applyProfileChrome();
    renderSlots();
    renderFirstThrower();
    if (view === "home") renderHome();
    else if (view === "hub") renderHub();
    else { renderStats(); renderProfile(); }
    if (message) toast(message);
    return true;
  }

  function openProfileSwitcher() {
    if (playId) {
      toast("Finish or leave this game before switching profiles.");
      return;
    }
    const rows = profiles.list.map((p) => {
      const isActive = p.id === profiles.activeId;
      const initials = p.initials || initialsOf(p.name);
      return `
        <div class="profilerow ${isActive ? "is-active" : ""}">
          <button type="button" class="profilerow__main" data-switch-profile="${esc(p.id)}"
            aria-current="${isActive ? "true" : "false"}">
            <span class="profilerow__avatar">${esc(initials)}</span>
            <span class="profilerow__body">
              <span class="profilerow__name">${esc(p.name)}</span>
              <span class="profilerow__meta">${isActive ? "Current profile" : "Switch to this profile"}</span>
            </span>
            ${isActive ? `<span class="profilerow__check" aria-hidden="true">${ICON.check}</span>` : ""}
          </button>
          ${profiles.list.length > 1 ? `
            <button type="button" class="iconbtn iconbtn--danger profilerow__del" data-delete-profile="${esc(p.id)}"
              aria-label="Delete ${esc(p.name)}">${ICON.trash}</button>` : ""}
        </div>`;
    }).join("");

    openSheet("Profiles", `
      <p class="note">Each profile keeps its own sessions, results, and added players.</p>
      <div class="proflist">${rows}</div>
      <button type="button" class="btn btn--ghost btn--block" id="pf-add">+ Add profile</button>
      <div class="sheet__actions">
        <button type="button" class="btn btn--ghost" id="pf-switch-close">Close</button>
        <button type="button" class="btn btn--primary" id="pf-view-stats">Profile &amp; stats</button>
      </div>`);

    $$("[data-switch-profile]", $("#sheet-body")).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-switch-profile");
        if (id === profiles.activeId) { closeSheet(); return; }
        const next = profiles.list.find((p) => p.id === id);
        btn.disabled = true;
        const switched = await activateProfile(id, { message: `Now playing as ${next ? next.name : "this profile"}` });
        if (switched) closeSheet();
        else btn.disabled = false;
      });
    });
    $$("[data-delete-profile]", $("#sheet-body")).forEach((btn) => {
      btn.addEventListener("click", () => openDeleteProfile(btn.getAttribute("data-delete-profile")));
    });
    $("#pf-add").addEventListener("click", openNewProfile);
    $("#pf-switch-close").addEventListener("click", closeSheet);
    $("#pf-view-stats").addEventListener("click", () => {
      closeSheet();
      if (view !== "stats") location.hash = "#/stats";
    });
    const focusRow = $(".profilerow.is-active .profilerow__main") || $(".profilerow__main");
    if (focusRow) setTimeout(() => { if (!$("#sheet").hidden) focusRow.focus(); }, 240);
  }

  function openNewProfile() {
    openSheet("New profile", `
      <p class="note">Each profile keeps its own sessions, results, and added players.</p>
      <div class="field">
        <label class="field__label" for="pf-name-input">Display name</label>
        <input class="input" id="pf-name-input" type="text" value="" autocomplete="off" maxlength="40">
        <span class="field__hint field__hint--error" id="pf-name-error" hidden></span>
      </div>
      <div class="sheet__actions">
        <button type="button" class="btn btn--ghost" id="pf-create-cancel">Cancel</button>
        <button type="button" class="btn btn--primary" id="pf-create-save">Create profile</button>
      </div>`);
    const input = $("#pf-name-input");
    setTimeout(() => input.focus(), 240);
    input.addEventListener("input", () => clearProfileNameError(input, "pf-name-error"));
    const create = async () => {
      const name = cleanProfileName(input.value);
      const error = profileNameError(name);
      if (error) { showProfileNameError(input, "pf-name-error", error); return; }
      const record = { id: newProfileId(), name, initials: initialsOf(name) };
      profiles.list.push(record);
      $("#pf-create-save").disabled = true;
      const switched = await activateProfile(record.id, { message: `Now playing as ${name}` });
      if (switched) closeSheet();
      else {
        profiles.list = profiles.list.filter((p) => p.id !== record.id);
        await saveProfiles();
        $("#pf-create-save").disabled = false;
      }
    };
    $("#pf-create-save").addEventListener("click", create);
    $("#pf-create-cancel").addEventListener("click", openProfileSwitcher);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") create(); });
  }

  function openDeleteProfile(id) {
    const record = profiles.list.find((p) => p.id === id);
    if (!record) return;
    if (profiles.list.length <= 1) { toast("Keep at least one profile."); return; }
    openSheet("Delete profile?", `
      <p class="note">Delete <strong>${esc(record.name)}</strong>? This removes their sessions, results, and added players from this device. This can't be undone.</p>
      <div class="sheet__actions">
        <button type="button" class="btn btn--ghost" id="pf-del-cancel">Cancel</button>
        <button type="button" class="btn btn--danger" id="pf-del-confirm">Delete profile</button>
      </div>`);
    $("#pf-del-cancel").addEventListener("click", openProfileSwitcher);
    $("#pf-del-confirm").addEventListener("click", async () => {
      const wasActive = profiles.activeId === id;
      profiles.list = profiles.list.filter((p) => p.id !== id);
      const next = wasActive ? profiles.list[0] : activeProfile();
      profiles.activeId = next.id;
      $("#pf-del-confirm").disabled = true;
      await saveProfiles();
      await purgeProfileData(id);
      if (wasActive) {
        const switched = await activateProfile(next.id, { persist: false, message: `Now playing as ${next.name}` });
        if (switched) closeSheet();
      } else {
        toast("Profile deleted");
        openProfileSwitcher();
      }
    });
  }

  function openRenameProfile() {
    const current = activeProfile();
    if (!current) return;
    openSheet("Edit display name", `
      <p class="note">This name shows in the greeting, profile chip, and profile page for this profile.</p>
      <div class="field">
        <label class="field__label" for="rename-input">Display name</label>
        <input class="input" id="rename-input" type="text" value="${esc(current.name)}" autocomplete="off" maxlength="40">
        <span class="field__hint field__hint--error" id="rename-error" hidden></span>
      </div>
      <div class="sheet__actions">
        <button type="button" class="btn btn--ghost" id="rename-cancel">Cancel</button>
        <button type="button" class="btn btn--primary" id="rename-save">Save name</button>
      </div>`);
    const input = $("#rename-input");
    setTimeout(() => { input.focus(); input.select(); }, 240);
    input.addEventListener("input", () => clearProfileNameError(input, "rename-error"));
    const save = async () => {
      const name = cleanProfileName(input.value);
      const error = profileNameError(name, current.id);
      if (error) { showProfileNameError(input, "rename-error", error); return; }
      current.name = name;
      current.initials = initialsOf(name);
      profile = current;
      await saveProfiles();
      applyProfileChrome();
      renderProfile();
      if (view === "home") renderHome();
      closeSheet();
      toast("Name updated");
    };
    $("#rename-save").addEventListener("click", save);
    $("#rename-cancel").addEventListener("click", closeSheet);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  }

  /* ---------- stats ---------- */
  const statValues = (rows, fn) => rows
    .map((r) => ({ r, v: fn(r) }))
    .filter((x) => Number.isFinite(x.v));
  const statBest = (rows, fn) => {
    const values = statValues(rows, fn).map((x) => x.v);
    return values.length ? Math.max(...values) : null;
  };
  const statMean = (rows, fn) => {
    const values = statValues(rows, fn).map((x) => x.v);
    return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  };
  const fmt1 = (value) => (Number.isFinite(value) ? value.toFixed(1) : "—");
  const fmt2 = (value) => (Number.isFinite(value) ? value.toFixed(2) : "—");
  const fmtPct = (value) => (Number.isFinite(value) ? `${Math.round(value)}%` : "—");

  const monthDay = (at) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const fullDate = (at) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const chartLabel = (r) => String(r.label || r.type || "Session");

  function trendChartHtml(rows, valueOf, opts = {}) {
    const points = statValues(rows, valueOf)
      .map(({ r, v }, idx) => ({
        r, v,
        at: Number.isFinite(r.at) ? r.at : Date.now() - idx * 6 * 60 * 60 * 1000,
      }))
      .sort((a, b) => a.at - b.at);
    if (!points.length) return { count: 0, html: "" };
    const format = opts.format || ((v) => String(v));
    const axisFormat = opts.axisFormat || format;
    const values = points.map((p) => p.v);
    let lo, hi;
    if (opts.scale === "percent") {
      lo = 0;
      hi = 100;
    } else {
      lo = Math.min(...values);
      hi = Math.max(...values);
      const pad = lo === hi ? Math.max(Math.abs(lo) * 0.1, 1) : (hi - lo) * 0.15;
      // Only clamp at zero when the data never goes below it — Bob's 27
      // scores can sink negative in soft mode.
      lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad;
      hi += pad;
    }
    const W = 320, H = 132, L = 34, R = 8, T = 12, B = 24;
    const plotW = W - L - R;
    const plotH = H - T - B;
    const first = points[0].at;
    const last = points[points.length - 1].at;
    const span = last - first;
    const xOf = (i) => {
      if (points.length === 1) return L + plotW / 2;
      if (span > 0) return L + ((points[i].at - first) / span) * plotW;
      return L + (i / (points.length - 1)) * plotW;
    };
    const yOf = (v) => T + (1 - (v - lo) / (hi - lo)) * plotH;
    const coords = points.map((p, i) => ({ x: xOf(i), y: yOf(p.v), p }));
    const line = coords.map((c, i) => `${i ? "L" : "M"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
    const area = coords.length > 1
      ? `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${(T + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(T + plotH).toFixed(1)} Z`
      : "";
    const grid = [0, 0.5, 1].map((t) => {
      const v = hi - (hi - lo) * t;
      const y = yOf(v);
      return `<line class="trend__grid" x1="${L}" y1="${y.toFixed(1)}" x2="${W - R}" y2="${y.toFixed(1)}"></line>
        <text class="trend__axis" x="${L - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${esc(axisFormat(v))}</text>`;
    }).join("");
    const dots = coords.map((c, i) => {
      const isLatest = i === coords.length - 1;
      const extra = opts.dotClassOf ? opts.dotClassOf(c.p.r) : "";
      const value = format(c.p.v);
      return `<circle class="trend__dot${isLatest ? " trend__dot--latest" : ""}${extra ? ` ${extra}` : ""}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isLatest ? 4 : 3}" tabindex="-1"><title>${esc(`${chartLabel(c.p.r)} · ${fullDate(c.p.at)} · ${value}`)}</title></circle>`;
    }).join("");
    const firstLabel = monthDay(first);
    const lastLabel = monthDay(last);
    const range = firstLabel === lastLabel ? firstLabel : `${firstLabel} – ${lastLabel}`;
    const xLabels = points.length === 1
      ? `<text class="trend__axis" x="${(L + plotW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(firstLabel)}</text>`
      : `<text class="trend__axis" x="${L}" y="${H - 6}" text-anchor="start">${esc(firstLabel)}</text>
         <text class="trend__axis" x="${W - R}" y="${H - 6}" text-anchor="end">${esc(lastLabel)}</text>`;
    const latest = points[points.length - 1];
    const aria = `${opts.title || "Trend"} over ${points.length} ${points.length === 1 ? "session" : "sessions"} from ${range}. Latest ${format(latest.v)}.`;
    return {
      count: points.length,
      html: `
      <div class="trend__meta"><span>${points.length} ${points.length === 1 ? "session" : "sessions"} · latest ${esc(format(latest.v))}</span><span>${esc(range)}</span></div>
      <svg class="trend__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
        ${grid}
        ${area ? `<path class="trend__area" d="${area}"></path>` : ""}
        ${coords.length > 1 ? `<path class="trend__line" d="${line}"></path>` : ""}
        ${dots}
        ${xLabels}
      </svg>`,
    };
  }

  function renderStats() {
    if (!$("#stats-match-detail")) return;
    const matches = matchRows();
    const practice = practiceRows();

    /* summary strip */
    $("#st-matches").textContent = String(matches.length);
    $("#st-matches-note").textContent = matches.length ? "01, Cricket and Around the world" : "Finish one to start the count";
    $("#st-practice").textContent = String(practice.length);
    $("#st-practice-note").textContent = practice.length ? "Target, Checkout, 301, ATW, Cricket and Bob's 27" : "Finish one to start the count";

    let bestAvg = null, bestAvgFrom = "";
    matches.forEach((r) => {
      const a = avgOf(r);
      if (a !== null && (bestAvg === null || a > bestAvg)) {
        bestAvg = a;
        bestAvgFrom = `${whenLabel(r)} · ${r.type}`;
      }
    });
    $("#st-avg").textContent = bestAvg === null ? "—" : bestAvg.toFixed(1);
    $("#st-avg-note").textContent = bestAvg === null ? "No 01 games yet" : bestAvgFrom;

    let bestRate = null, bestRateFrom = "";
    practice.forEach((r) => {
      const v = rateOf(r);
      if (v !== null && (bestRate === null || v > bestRate)) {
        bestRate = v;
        bestRateFrom = `${r.label} · ${whenLabel(r)}`;
      }
    });
    $("#st-rate").textContent = bestRate === null ? "—" : `${bestRate}%`;
    $("#st-rate-note").textContent = bestRate === null ? "No Target sessions yet" : bestRateFrom;

    renderStatsSection("match");
    renderStatsSection("practice");
    syncStatsTabs();
  }

  const statsState = { tab: "match", mode: { match: "01", practice: "target" } };

  function statsWhen(r) {
    return r && Number.isFinite(r.at) ? fullDate(r.at) : whenLabel(r);
  }
  function statsMatchup(r) {
    if (!r) return "—";
    if (r.a && r.b) return `${r.a} vs ${r.b}`;
    return r.label || "—";
  }
  function statsModes(tab) {
    const matches = matchRows();
    const practice = practiceRows();
    if (tab === "match") {
      return [
        {
          id: "01", label: "01", desc: "X01 matches (101/301/501)", rows: matches.filter(is01),
          metrics(rows) {
            const last = rows.length ? avgOf(rows[0]) : null;
            return [
              { label: "Matches", value: String(rows.length) },
              { label: "Best avg", value: fmt1(statBest(rows, avgOf)) },
              { label: "Average avg", value: fmt1(statMean(rows, avgOf)) },
              { label: "Latest avg", value: last !== null ? last.toFixed(1) : "—" },
            ];
          },
          chart: { valueOf: avgOf, opts: { format: (v) => v.toFixed(1), title: "01 3-dart average" }, hint: "Plotted by completion date, oldest to newest." },
          columns: ["When", "Matchup", "Result", "3-dart avg"],
          row(r) { return [statsWhen(r), statsMatchup(r), r.result || "—", (avgOf(r) !== null ? avgOf(r).toFixed(1) : (r.stat || "—"))]; },
          emptyTitle: "No 01 matches yet",
          emptyBody: "Finish an 01 match to see your average trend and match history.",
        },
        {
          id: "cricket", label: "Cricket", desc: "Cricket matches", rows: matches.filter((r) => typeOf(r) === "Cricket"),
          metrics(rows) {
            const last = rows.length ? cricketMprOf(rows[0]) : null;
            return [
              { label: "Matches", value: String(rows.length) },
              { label: "Best MPR", value: fmt2(statBest(rows, cricketMprOf)) },
              { label: "Average MPR", value: fmt2(statMean(rows, cricketMprOf)) },
              { label: "Latest MPR", value: last !== null ? last.toFixed(2) : "—" },
            ];
          },
          chart: { valueOf: cricketMprOf, opts: { format: (v) => v.toFixed(2), title: "Cricket marks per round" }, hint: "Marks per round by completion date, oldest to newest." },
          columns: ["When", "Matchup", "Result", "MPR"],
          row(r) { const v = cricketMprOf(r); return [statsWhen(r), statsMatchup(r), r.result || "—", v !== null ? v.toFixed(2) : (r.stat || "—")]; },
          emptyTitle: "No Cricket matches yet",
          emptyBody: "Finish a Cricket match to see your marks-per-round trend and history.",
        },
        {
          id: "atw", label: "Around the World", desc: "Around the World matches", rows: matches.filter((r) => typeOf(r) === "Around the world"),
          metrics(rows) {
            const tallied = rows.filter((r) => r.atw);
            const totals = tallied.reduce((acc, r) => ({
              visits: acc.visits + Number(r.atw.visits || 0),
              darts: acc.darts + Number(r.atw.darts || 0),
              hits: acc.hits + Number(r.atw.hits || 0),
              bull: acc.bull + Number(r.atw.bull_rounds || 0),
            }), { visits: 0, darts: 0, hits: 0, bull: 0 });
            return [
              { label: "Matches", value: String(rows.length) },
              { label: "Best hit rate", value: fmtPct(statBest(rows, atwRateOf)) },
              { label: "Avg hit rate", value: fmtPct(statMean(rows, atwRateOf)) },
              { label: "Visits (logged)", value: tallied.length ? String(totals.visits) : "—" },
              { label: "Accuracy (logged)", value: totals.darts ? fmtPct((totals.hits / totals.darts) * 100) : "—" },
              { label: "Rounds at bull", value: tallied.length ? String(totals.bull) : "—" },
            ];
          },
          metricsClass: "stats-metrics--3",
          chart: { valueOf: atwRateOf, opts: { format: fmtPct, axisFormat: (v) => `${Math.round(v)}%`, scale: "percent", title: "Around the World hit rate" }, hint: "Hit rate by completion date, oldest to newest." },
          columns: ["When", "Matchup", "Result", "Hit rate"],
          row(r) { const v = atwRateOf(r); return [statsWhen(r), statsMatchup(r), r.result || "—", v !== null ? fmtPct(v) : (r.stat || "—")]; },
          emptyTitle: "No Around the World matches yet",
          emptyBody: "Finish an Around the World race to see your hit-rate trend and history.",
        },
      ];
    }

    const atwDrills = recent.filter((r) => typeOf(r) === "Practice · ATW");
    return [
      {
        id: "target", label: "Target", desc: "Target practice sessions", rows: practice.filter((r) => typeOf(r) === "Practice · Target"),
        metrics(rows) {
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Best hit rate", value: fmtPct(statBest(rows, rateOf)) },
            { label: "Avg hit rate", value: fmtPct(statMean(rows, rateOf)) },
            { label: "Last session", value: rows.length ? (rateOf(rows[0]) !== null ? fmtPct(rateOf(rows[0])) : "—") : "—" },
          ];
        },
        chart: { valueOf: rateOf, opts: { format: fmtPct, axisFormat: (v) => `${Math.round(v)}%`, scale: "percent", title: "Target hit rate" }, hint: "Session hit rate by completion date, oldest to newest." },
        columns: ["When", "Target", "Result", "Hit rate"],
        row(r) { const v = rateOf(r); return [statsWhen(r), r.label || "—", r.result || "—", v !== null ? fmtPct(v) : (r.stat || "—")]; },
        emptyTitle: "No Target sessions yet",
        emptyBody: "Finish a target practice session to see your hit-rate trend and history.",
      },
      {
        id: "checkout", label: "Checkout", desc: "Checkout practice sessions", rows: practice.filter((r) => typeOf(r) === "Practice · Checkout"),
        metrics(rows) {
          const cleared = rows.filter((r) => r.result === "Cleared");
          const clearDarts = statValues(cleared, clearDartsOf);
          const fastest = clearDarts.length ? clearDarts.reduce((best, x) => (x.v < best.v ? x : best)) : null;
          const avgDarts = clearDarts.length ? (clearDarts.reduce((sum, x) => sum + x.v, 0) / clearDarts.length) : null;
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Cleared", value: String(cleared.length) },
            { label: "Clear rate", value: rows.length ? fmtPct((cleared.length / rows.length) * 100) : "—" },
            { label: "Fastest clear", value: fastest ? `${fastest.v} ${fastest.v === 1 ? "dart" : "darts"}` : "—" },
            { label: "Avg darts (clears)", value: avgDarts !== null ? `${fmt1(avgDarts)}` : "—" },
            { label: "Stopped", value: String(rows.length - cleared.length) },
          ];
        },
        metricsClass: "stats-metrics--3",
        chart: { valueOf: checkoutDartsOf, opts: { format: (v) => `${Math.round(v)} ${Math.round(v) === 1 ? "dart" : "darts"}`, axisFormat: (v) => String(Math.round(v)), title: "Checkout darts used", dotClassOf: (r) => (r.result === "Cleared" ? "" : "trend__dot--miss") }, hint: "Darts used per attempt; amber points stopped short." },
        columns: ["When", "Target", "Result", "Darts"],
        row(r) { const v = checkoutDartsOf(r); return [statsWhen(r), r.label || "—", r.result || "—", v !== null ? String(v) : (r.stat || "—")]; },
        emptyTitle: "No Checkout sessions yet",
        emptyBody: "Finish a checkout practice session to see your clear rate, trend, and history.",
      },
      {
        id: "x01", label: "301", desc: "301 practice drill", rows: x01Rows(),
        metrics(rows) {
          const totals = rows.reduce((acc, r) => {
            const d = r.x01 || {};
            return {
              visits: acc.visits + (Number(d.visits) || 0),
              busts: acc.busts + (Number(d.busts) || 0),
              zeros: acc.zeros + (Number(d.zero_visits) || 0),
            };
          }, { visits: 0, busts: 0, zeros: 0 });
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Best 3-dart avg", value: fmt1(statBest(rows, x01Avg3Of)) },
            { label: "Avg 3-dart avg", value: fmt1(statMean(rows, x01Avg3Of)) },
            { label: "Avg 1-dart avg", value: fmt1(statMean(rows, x01Avg1Of)) },
            { label: "Visits", value: String(totals.visits) },
            { label: "Busts", value: String(totals.busts) },
            { label: "0-score visits", value: String(totals.zeros) },
            { label: "Cleared", value: String(rows.filter((r) => r.x01 && r.x01.cleared).length) },
          ];
        },
        chart: { valueOf: x01Avg3Of, opts: { format: (v) => v.toFixed(1), title: "301 drill 3-dart average" }, hint: "3-dart average by completion date, oldest to newest." },
        columns: ["When", "Result", "3-dart avg", "Darts", "Busts"],
        row(r) {
          const d = r.x01 || {};
          return [statsWhen(r), r.result || "—", Number.isFinite(d.avg3) ? d.avg3.toFixed(1) : "—", d.darts != null ? String(d.darts) : "—", d.busts != null ? String(d.busts) : "—"];
        },
        emptyTitle: "No 301 sessions yet",
        emptyBody: "Finish a 301 drill to see your averages, busts, and session history.",
      },
      {
        id: "cricket", label: "Cricket", desc: "Cricket practice drill", rows: practice.filter((r) => typeOf(r) === "Practice · Cricket"),
        metrics(rows) {
          const mprs = statValues(rows, cricketMprOf).map((x) => x.v);
          const totals = rows.reduce((acc, r) => {
            const c = r.cricket || {};
            return { darts: acc.darts + (Number(c.darts) || 0), visits: acc.visits + (Number(c.visits) || 0), marks: acc.marks + (Number(c.marks) || 0) };
          }, { darts: 0, visits: 0, marks: 0 });
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Best MPR", value: fmt2(statBest(rows, cricketMprOf)) },
            { label: "Avg MPR", value: fmt2(statMean(rows, cricketMprOf)) },
            { label: "Total marks", value: String(totals.marks) },
            { label: "Total darts", value: String(totals.darts) },
            { label: "Total visits", value: String(totals.visits) },
          ];
        },
        metricsClass: "stats-metrics--3",
        chart: { valueOf: cricketMprOf, opts: { format: (v) => v.toFixed(2), title: "Cricket drill marks per round" }, hint: "Marks per round by completion date, oldest to newest." },
        columns: ["When", "Result", "MPR", "Darts", "Visits"],
        row(r) {
          const c = r.cricket || {};
          const mpr = cricketMprOf(r);
          return [statsWhen(r), r.result || "—", mpr !== null ? mpr.toFixed(2) : "—", c.darts != null ? String(c.darts) : "—", c.visits != null ? String(c.visits) : "—"];
        },
        emptyTitle: "No Cricket drill sessions yet",
        emptyBody: "Finish a Cricket drill to see your marks-per-round trend and history.",
      },
      {
        id: "atw", label: "Around the World", desc: "Around the World practice drill", rows: atwDrills,
        metrics(rows) {
          const totals = rows.reduce((acc, r) => {
            const a = r.atw || {};
            return {
              visits: acc.visits + (Number(a.visits) || 0),
              darts: acc.darts + (Number(a.darts) || 0),
              hits: acc.hits + (Number(a.hits) || 0),
              bull: acc.bull + (Number(a.bull_rounds) || 0),
            };
          }, { visits: 0, darts: 0, hits: 0, bull: 0 });
          const hitRate = (r) => (r.atw && r.atw.darts ? (r.atw.hits / r.atw.darts) * 100 : null);
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Accuracy", value: totals.darts ? fmtPct((totals.hits / totals.darts) * 100) : "—" },
            { label: "Visits", value: String(totals.visits) },
            { label: "Rounds at bull", value: String(totals.bull) },
            { label: "Best hit rate", value: fmtPct(statBest(rows, hitRate)) },
            { label: "Avg hit rate", value: fmtPct(statMean(rows, hitRate)) },
          ];
        },
        metricsClass: "stats-metrics--3",
        chart: { valueOf: (r) => (r.atw && r.atw.darts ? (r.atw.hits / r.atw.darts) * 100 : null), opts: { format: fmtPct, axisFormat: (v) => `${Math.round(v)}%`, scale: "percent", title: "ATW drill hit rate" }, hint: "Hit rate by completion date, oldest to newest." },
        columns: ["When", "Mode", "Result", "Darts", "Visits", "Hit rate"],
        row(r) {
          const a = r.atw || {};
          const rate = a.darts ? fmtPct((a.hits / a.darts) * 100) : "—";
          return [statsWhen(r), r.label || "—", r.result || "—", a.darts != null ? String(a.darts) : "—", a.visits != null ? String(a.visits) : "—", rate];
        },
        emptyTitle: "No ATW drill sessions yet",
        emptyBody: "Finish an Around the World drill to see your accuracy trend and history.",
      },
      {
        id: "bobs27", label: "Bob's 27", desc: "Bob's 27 doubles drill", rows: bobsRows(),
        metrics(rows) {
          const best = statBest(rows, bobsScoreOf);
          return [
            { label: "Sessions", value: String(rows.length) },
            { label: "Best score", value: best === null ? "—" : String(Math.round(best)) },
            { label: "Avg accuracy", value: fmtPct(statMean(rows, bobsAccOf)) },
            { label: "Avg hits / game", value: fmt1(statMean(rows, bobsHitsOf)) },
          ];
        },
        chart: { valueOf: bobsScoreOf, opts: { format: (v) => `${Math.round(v)} pts`, axisFormat: (v) => String(Math.round(v)), title: "Bob's 27 final score" }, hint: "Final score by completion date, oldest to newest." },
        columns: ["When", "Mode", "Result", "Score", "Accuracy"],
        row(r) {
          const b = r.bob || {};
          const acc = b.darts ? fmtPct((b.hits / b.darts) * 100) : "—";
          return [statsWhen(r), r.label || "—", r.result || "—", b.score != null ? String(b.score) : "—", acc];
        },
        extra(rows) { return bobsDoublesHtml(rows); },
        emptyTitle: "No Bob's 27 sessions yet",
        emptyBody: "Finish a Bob's 27 run to see your score trend, doubles breakdown, and history.",
      },
    ];
  }

  function bobsDoublesHtml(rows) {
    const tally = bobsDoubleTally(rows);
    const entries = Object.entries(tally);
    if (!entries.length) return "";
    const mostHit = entries
      .filter(([, v]) => v.hits > 0)
      .sort((a, b) => b[1].hits - a[1].hits || (b[1].hits / b[1].darts) - (a[1].hits / a[1].darts) || a[0] - b[0])
      .slice(0, 5);
    const mostMissed = entries
      .filter(([, v]) => v.darts - v.hits > 0)
      .sort((a, b) => (b[1].darts - b[1].hits) - (a[1].darts - a[1].hits) || (a[1].hits / a[1].darts) - (b[1].hits / b[1].darts) || a[0] - b[0])
      .slice(0, 5);
    return `
      <div class="stats-block">
        <h4 class="stats-block__title">Doubles breakdown</h4>
        <div class="bobsdoubles">
          <div class="bobsdoubles__col">
            <h4 class="bobsdoubles__title">Most hit doubles</h4>
            <ul class="bobsdoubles__list">${bobsDoubleListHtml(mostHit, (v) => `${v.hits} / ${v.darts} (${Math.round((v.hits / v.darts) * 100)}%)`)}</ul>
          </div>
          <div class="bobsdoubles__col">
            <h4 class="bobsdoubles__title">Most missed doubles</h4>
            <ul class="bobsdoubles__list">${bobsDoubleListHtml(mostMissed, (v) => { const n = v.darts - v.hits; return `${n} miss${n === 1 ? "" : "es"} / ${v.darts}`; })}</ul>
          </div>
        </div>
      </div>`;
  }

  function renderStatsSection(tab) {
    const modes = statsModes(tab);
    const nav = $(`#stats-${tab}-nav`);
    const detail = $(`#stats-${tab}-detail`);
    if (!nav || !detail) return;

    // keep selected mode valid
    if (!modes.find((m) => m.id === statsState.mode[tab])) {
      statsState.mode[tab] = modes[0] ? modes[0].id : null;
    }
    const selected = modes.find((m) => m.id === statsState.mode[tab]) || modes[0];

    nav.innerHTML = modes.map((m) => `
      <button type="button" class="stats-navbtn${m.id === selected.id ? " is-active" : ""}" data-stats-mode="${esc(m.id)}" data-stats-tab="${tab}" aria-pressed="${m.id === selected.id ? "true" : "false"}">
        <span class="stats-navbtn__label">${esc(m.label)}</span>
        <span class="stats-navbtn__count">${m.rows.length}</span>
      </button>`).join("");

    if (!selected) {
      detail.innerHTML = `<div class="panel"><div class="stats-detail__empty">No stats available.</div></div>`;
      return;
    }
    detail.innerHTML = renderStatsDetail(selected);
  }

  function renderStatsDetail(mode) {
    const rows = mode.rows;
    const metrics = mode.metrics(rows);
    const metricsClass = mode.metricsClass ? ` ${mode.metricsClass}` : "";
    const metricsHtml = `
      <dl class="stats-metrics${metricsClass}">
        ${metrics.map((m) => `<div><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd></div>`).join("")}
      </dl>`;

    let chartHtml = "";
    if (mode.chart) {
      const chart = trendChartHtml(rows, mode.chart.valueOf, { ...mode.chart.opts, title: mode.chart.opts.title || mode.label });
      chartHtml = `
        <div class="stats-block">
          <h4 class="stats-block__title">Performance over time</h4>
          ${chart.count ? chart.html : `<div class="stats-detail__empty">No trend yet. Finish a session to start this graph.</div>`}
          ${chart.count && mode.chart.hint ? `<p class="trend__hint">${esc(mode.chart.hint)}</p>` : ""}
        </div>`;
    }

    const extraHtml = typeof mode.extra === "function" ? mode.extra(rows) : "";

    const tableRows = rows.map((r) => {
      const cells = mode.row(r);
      return `<tr>${mode.columns.map((col, i) => `<td data-label="${esc(col)}"${i === mode.columns.length - 1 ? ' class="ta-right"' : ""}>${esc(String(cells[i] ?? "—"))}</td>`).join("")}</tr>`;
    }).join("");

    const tableHtml = rows.length ? `
      <div class="stats-block stats-history">
        <h4 class="stats-block__title">History</h4>
        <div class="tablewrap">
          <table class="rtable">
            <caption class="sr-only">${esc(mode.label)} history</caption>
            <thead><tr>${mode.columns.map((col, i) => `<th scope="col"${i === mode.columns.length - 1 ? ' class="ta-right"' : ""}>${esc(col)}</th>`).join("")}</tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </div>` : "";

    return `
      <div class="panel stats-detail__card">
        <div class="stats-detail__head">
          <div>
            <h3 class="stats-detail__title">${esc(mode.label)}</h3>
            <p class="stats-detail__sub">${esc(mode.desc || "")}</p>
          </div>
        </div>
        ${!rows.length ? `<div class="stats-detail__empty"><strong style="display:block;color:var(--text-strong);margin-bottom:4px;">${esc(mode.emptyTitle || "No data yet")}</strong>${esc(mode.emptyBody || "")}</div>` : ""}
        ${rows.length ? metricsHtml : ""}
        ${rows.length ? chartHtml : ""}
        ${extraHtml}
        ${tableHtml}
      </div>`;
  }

  function syncStatsTabs() {
    $$("#stats .stats-tabs [data-stats-tab]").forEach((btn) => {
      const on = btn.dataset.statsTab === statsState.tab;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
      btn.tabIndex = on ? 0 : -1;
    });
    $$("#stats [data-stats-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.statsPanel !== statsState.tab;
    });
  }

  function setStatsTab(tab) {
    if (tab !== "match" && tab !== "practice") return;
    statsState.tab = tab;
    syncStatsTabs();
  }
  /* ---------- sheet ---------- */
  let sheetHideTimer = 0;
  function openSheet(title, bodyHtml) {
    clearTimeout(sheetHideTimer);
    $("#sheet-title").textContent = title;
    $("#sheet-body").innerHTML = bodyHtml;
    $("#scrim").hidden = false;
    $("#sheet").hidden = false;
    requestAnimationFrame(() => {
      $("#scrim").classList.add("is-open");
      $("#sheet").classList.add("is-open");
    });
  }
  function closeSheet() {
    const sc = $("#scrim"), sh = $("#sheet");
    sh.classList.remove("is-open");
    sc.classList.remove("is-open");
    clearTimeout(sheetHideTimer);
    sheetHideTimer = setTimeout(() => { sh.hidden = true; sc.hidden = true; }, 220);
    if (goHomeAfterSheet) {
      goHomeAfterSheet = false;
      const back = routeFor(view);
      if ((location.hash || "") !== back) location.hash = back;
    }
  }

  /* ---------- sheet: new player ---------- */
  function openNewPlayer(slotIndex = null) {
    openSheet("Add a player", `
      <p class="note">New players join the list you can pick in either slot.</p>
      <div class="field">
        <label class="field__label" for="new-player-name">Player name</label>
        <input class="input" id="new-player-name" type="text" placeholder="e.g. Jamie Fox" autocomplete="off" maxlength="40">
      </div>
      <div class="sheet__actions">
        <button type="button" class="btn btn--ghost" id="np-cancel">Cancel</button>
        <button type="button" class="btn btn--primary" id="np-save">Save player</button>
      </div>`);
    const input = $("#new-player-name");
    setTimeout(() => input.focus(), 240);

    const save = () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      const existing = players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      const player = existing || {
        id: `u${Date.now().toString(36)}`,
        name,
        short: name.split(/\s+/)[0],
        initials: initialsOf(name),
      };
      if (!existing) {
        players.push(player);
        repo.players.save(players);
      }
      if (slotIndex !== null) {
        state.slots[slotIndex] = { source: "known", playerId: player.id, difficulty: "steady" };
        renderSlots(); renderFirstThrower();
      }
      renderProfile();
      closeSheet();
      toast(`${name} added`);
    };
    $("#np-save").addEventListener("click", save);
    $("#np-cancel").addEventListener("click", closeSheet);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  }

  /* ---------- sheet: resume ---------- */
  function openResume(id) {
    const g = active.find((x) => x.id === id) || matchList.find((x) => x.id === id);
    if (!g) return;
    let rows = "";
    let title = "";
    if (g.kind === "practice") {
      const s = g.state || {};
      if (g.practice === "target") {
        title = `Target practice · ${targetName(s.target)}`;
        rows = `<div class="summary__row"><dt>Progress</dt><dd>${s.done || 0} / ${s.darts} darts</dd></div>`;
      } else if (g.practice === "checkout") {
        title = `Checkout practice · ${g.score}`;
        rows = `<div class="summary__row"><dt>Darts used</dt><dd>${checkoutDartsUsed(s)}</dd></div>`;
      } else if (g.practice === "x01") {
        title = `301 drill · ${s.remaining != null ? s.remaining : 301} left`;
        rows = `<div class="summary__row"><dt>Progress</dt><dd>${s.darts || 0} darts · ${s.visits || 0} visits · ${s.busts || 0} busts</dd></div>`;
      } else if (g.practice === "atw") {
        title = `ATW drill · ${Number(s.marks_per) === 3 ? "3 marks" : "1 mark"} per number`;
        rows = `<div class="summary__row"><dt>Progress</dt><dd>${s.progress || 0} / 21 stations · at ${esc(s.target || "—")}</dd></div>`;
      } else if (g.practice === "bobs27") {
        title = `Bob's 27 · score ${s.score || 0}`;
        rows = `<div class="summary__row"><dt>Progress</dt><dd>${s.progress || 0} / ${s.stations || 21} stations · at ${esc(s.target || "—")}</dd></div>`;
      } else {
        title = "Cricket drill · clear the board";
        rows = `<div class="summary__row"><dt>Progress</dt><dd>${s.closed || 0} / 7 closed · ${s.visits || 0} visits · ${s.darts || 0} darts</dd></div>`;
      }
      rows += `<div class="summary__row"><dt>Started</dt><dd>${timeAgo(g.startedAt)}</dd></div>`;
    } else {
      const label = badgeOf(g);
      const st = g.state || {};
      const pts = [0, 1].map((i) => ((st.players || [])[i] || {}).score || 0);
      title = `${g.players[0].name} vs ${g.players[1].name}`;
      rows = `
        <div class="summary__row"><dt>Type</dt><dd>${esc(label)}</dd></div>
        <div class="summary__row"><dt>Match length</dt><dd>${LEN_LABEL[g.len]}</dd></div>
        <div class="summary__row"><dt>Score</dt><dd>${g.legsWon[0]}–${g.legsWon[1]}</dd></div>
        ${g.game === "cricket"
          ? `<div class="summary__row"><dt>Points</dt><dd>${pts[0]} · ${pts[1]}</dd></div>` : ""}
        ${g.game === "atw"
          ? `<div class="summary__row"><dt>Marks</dt><dd>${Number(g.marksPer) === 3 ? "3 per number" : "1 per number"}</dd></div>` : ""}
        <div class="summary__row"><dt>Started</dt><dd>${timeAgo(g.startedAt)}</dd></div>`;
    }
    openSheet("Resume", `
      <div>
        <p style="font-weight:600;color:var(--text-strong);margin-bottom:var(--s2)">${esc(title)}</p>
        <dl class="summary">${rows}</dl>
      </div>
      <button type="button" class="btn btn--primary btn--block" id="resume-open">Resume ${g.kind === "match" ? "match" : "session"}</button>`);
    $("#resume-open").addEventListener("click", () => { closeSheet(); location.hash = `#/play/${g.id}`; });
  }

  /* ---------- start handlers ---------- */
  /* Every game is created on the backend; singles are match length 1. */
  async function startMatch() {
    const [s0, s1] = state.slots;
    if (s0.source === "known" && !playerById(s0.playerId)) {
      toast("Add a player for Player 1 first.");
      openNewPlayer(0);
      return;
    }
    if (s1.source === "known" && !playerById(s1.playerId)) {
      toast("Add a player for Player 2 first.");
      openNewPlayer(1);
      return;
    }
    if (s0.source === "known" && s1.source === "known" && s0.playerId === s1.playerId) {
      toast("Pick two different players, or make one an AI opponent.");
      return;
    }
    const toPlayer = (slot) => {
      if (slot.source === "ai") {
        const d = diffById(slot.difficulty) || defaultOpponent();
        return { name: `AI · ${d.label}`, is_bot: true, difficulty: d.difficulty || d.id };
      }
      const p = playerById(slot.playerId);
      return { name: p ? p.name : "Player", is_bot: false };
    };
    try {
      const resp = await apiJSON("/matches", {
        method: "POST",
        body: JSON.stringify({
          type: state.game === "01" ? "x01" : state.game,
          starting_score: state.game === "01" ? state.score : 0,
          marks_per: state.game === "atw" ? state.atwMarks : 0,
          match_length: state.len,
          first_thrower_index: state.firstThrower,
          players: [toPlayer(state.slots[0]), toPlayer(state.slots[1])],
        }),
      });
      if (!resp || !resp.match) throw new Error("Match could not be started");
      await refreshMatches();
      renderActive();
      renderHubActive();
      location.hash = `#/play/${resp.match.id}`;
    } catch (err) {
      toast(err.message || "Match could not be started.");
    }
  }

  async function startTargetPractice(target, darts) {
    try {
      const resp = await apiJSON("/practice/target", {
        method: "POST",
        body: JSON.stringify({ target, darts }),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "target", id: resp.practice_id, startedAt: Date.now(), state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startCheckoutPractice(score) {
    try {
      const resp = await apiJSON("/practice/checkout", {
        method: "POST",
        body: JSON.stringify({ starting_score: score }),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "checkout", id: resp.practice_id, score, startedAt: Date.now(), visits: 0, state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startX01Practice() {
    try {
      const resp = await apiJSON("/practice/x01", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "x01", id: resp.practice_id, startedAt: Date.now(), state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startAtwPractice(marksPer) {
    try {
      const resp = await apiJSON("/practice/atw", {
        method: "POST",
        body: JSON.stringify({ marks_per: marksPer }),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "atw", marksPer, id: resp.practice_id, startedAt: Date.now(), state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startCricketPractice() {
    try {
      const resp = await apiJSON("/practice/cricket", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "cricket", id: resp.practice_id, startedAt: Date.now(), state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startBobs27Practice(opts) {
    try {
      const resp = await apiJSON("/practice/bobs27", {
        method: "POST",
        body: JSON.stringify({
          hard_mode: !!(opts && opts.hard),
          reverse_mode: !!(opts && opts.reverse),
          even_mode: !!(opts && opts.even),
        }),
      });
      if (!resp || !resp.practice_id) throw new Error("Practice could not be started");
      launchPractice({ kind: "practice", practice: "bobs27", id: resp.practice_id, startedAt: Date.now(), state: resp.state });
    } catch (err) {
      toast(err.message || "Practice could not be started.");
    }
  }

  async function startPractice() {
    if (state.practice === "target") await startTargetPractice($("#target-select").value, state.darts);
    else if (state.practice === "checkout") await startCheckoutPractice(Number($("#checkout-select").value));
    else if (state.practice === "x01") await startX01Practice();
    else if (state.practice === "atw") await startAtwPractice(state.pAtwMarks);
    else if (state.practice === "bobs27") await startBobs27Practice(state.pBobs);
    else await startCricketPractice();
  }

  function launchPractice(entry) {
    active.unshift(entry);
    repo.activeGames.save(active);
    renderActive();
    renderHubActive();
    location.hash = `#/play/${entry.id}`;
  }

  async function startHubPractice() {
    if (hubMode === "target") await startTargetPractice($("#hub-target-select").value, hubDarts);
    else if (hubMode === "checkout") await startCheckoutPractice(Number($("#hub-checkout-select").value));
    else if (hubMode === "x01") await startX01Practice();
    else if (hubMode === "atw") await startAtwPractice(hubAtwMarks);
    else if (hubMode === "bobs27") await startBobs27Practice(hubBobs);
    else await startCricketPractice();
  }

  /* ---------- play view: state shaping ---------- */
  /* Drill entries keep the backend session state verbatim; matches are
     shaped from MatchState purely for rendering. Nothing here decides game
     outcomes — every number comes from the backend. */

  /* Display name of a raw engine segment — mirrors the pad's button labels. */
  const segLabelOf = (seg) => {
    if (!seg) return "Miss";
    switch (seg.type) {
      case 1: return `D${seg.value}`;
      case 2: return `T${seg.value}`;
      case 3: return "Single bull";
      case 4: return "Double bull";
      default: return seg.value ? String(seg.value) : "Miss";
    }
  };

  const dartLabelOf = (rec) => {
    if (!rec) return "";
    if (rec.busted || rec.label === "BUST") return segLabelOf(rec.segment);
    if (rec.label === "UNK" || rec.label === "0") return "Miss";
    if (rec.label === "25") return "Single bull";
    if (rec.label === "50") return "Double bull";
    return rec.label;
  };

  const chipOf = (rec) => ({ label: dartLabelOf(rec) });

  /* Marks a cricket dart earns, derived from its segment for display. */
  const cricketMarksOf = (rec) => {
    const seg = rec && rec.segment;
    if (!seg) return 0;
    const v = seg.value;
    if (v === 25) return seg.type === 4 ? 2 : 1;
    if (v < 15 || v > 20) return 0;
    return seg.multiplier || 1;
  };

  const shortNameOf = (p) =>
    p ? (p.is_bot ? p.name : String(p.name || "").split(/\s+/)[0]) : "";

  /* Visit rows for the current leg, grouped from each player's dart history.
     Sorting by (round, player index) restores throw order: player 0's visit
     always opens a round, so this interleaves the two histories correctly. */
  function x01HistoryRows(m, g) {
    const st = m.current_game_state || {};
    const leg = (m.current_game_index || 0) + 1;
    const rows = [];
    (st.players || []).forEach((p, i) => {
      let chunk = [];
      let remaining = g.starting;
      const flush = () => {
        if (!chunk.length) return;
        const bust = chunk.some((r) => r.busted);
        const score = chunk.reduce((s, r) => s + (r.busted ? 0 : r.score || 0), 0);
        if (!bust) remaining -= score;
        rows.push({
          name: g.players[i].short,
          leg,
          i,
          round: chunk[chunk.length - 1].round || 0,
          darts: chunk.map(dartLabelOf),
          score,
          remaining,
          bust,
          checkout: !bust && remaining === 0,
        });
        chunk = [];
      };
      (p.history || []).forEach((r) => {
        chunk.push(r);
        if (r.busted || (r.dart_num || 0) >= 3) flush();
      });
      flush();
    });
    rows.sort((a, b) => a.round - b.round || a.i - b.i);
    return rows;
  }

  function cricketHistoryRows(m, g) {
    const st = m.current_game_state || {};
    const leg = (m.current_game_index || 0) + 1;
    const rows = [];
    (st.players || []).forEach((p, i) => {
      let chunk = [];
      let points = 0;
      const flush = () => {
        if (!chunk.length) return;
        const marks = chunk.reduce((s, r) => s + cricketMarksOf(r), 0);
        const pts = chunk.reduce((s, r) => s + (r.extra_score || 0), 0);
        points += pts;
        rows.push({
          name: g.players[i].short,
          leg,
          i,
          round: chunk[chunk.length - 1].round || 0,
          darts: chunk.map(dartLabelOf),
          marks,
          pts,
          points,
        });
        chunk = [];
      };
      (p.history || []).forEach((r) => {
        chunk.push(r);
        if ((r.dart_num || 0) >= 3) flush();
      });
      flush();
    });
    rows.sort((a, b) => a.round - b.round || a.i - b.i);
    return rows;
  }

  /* ATW visits are committed by the engine, so they arrive ready-made —
     earlier legs ride along on the match, the live leg on the game state. */
  function atwHistoryRows(m, g) {
    const st = m.current_game_state || {};
    const visits = [...(m.atw_visits || []), ...(st.visits || [])];
    return visits.map((v) => ({
      name: (g.players[v.player] && g.players[v.player].short) || "",
      player: v.player || 0,
      leg: v.leg || 1,
      darts: (v.labels || []).map((l) => dartLabelOf({ label: l })),
      hits: v.hits || 0,
      marks: v.marks || 0,
      step: v.step || 0,
      done: !!v.done,
    }));
  }

  /* Shape a backend MatchState into the render view. Purely presentational:
     every score, mark, and visit comes straight from the backend state. */
  function matchView(m) {
    const g = {
      kind: "match",
      id: m.id,
      game: m.type,
      len: m.total_games || 1,
      starting: m.starting_score || 0,
      marksPer: (m.current_game_state && m.current_game_state.marks_per) || 1,
      status: m.status || "active",
      startedAt: Date.parse(m.created_at) || Date.now(),
      legsWon: (m.players || []).map((p) => (m.game_scores || {})[p.id] || 0),
    };
    g.players = (m.players || []).map((p) => ({
      id: p.id,
      name: p.name,
      isBot: !!p.is_bot,
      kind: p.is_bot ? "ai" : "known",
      short: shortNameOf(p),
    }));
    const st = m.current_game_state || {};
    g.turn = st.current_player || 0;
    const statsOf = (pid) => (st.stats || {})[pid] || {};
    const turnDarts = () => ((st.players || [])[g.turn] || {}).turn_darts || [];
    const curPlayer = (st.players || [])[g.turn] || {};
    g.busted = !!curPlayer.busted;

    if (m.type === "cricket") {
      g.points = (st.players || []).map((p) => p.score || 0);
      g.marks = (st.players || []).map((p) => {
        const o = emptyMarks();
        CRICKET_KEYS.forEach((k) => {
          const n = p.marks ? Number(p.marks[k === "b" ? "25" : k]) || 0 : 0;
          if (n > 0) o[k] = n;
        });
        return o;
      });
      g.mprs = (st.players || []).map((p) =>
        Array.isArray(p.mpr) && p.mpr.length ? Number(p.mpr[p.mpr.length - 1]) : 0);
      g.stats = (st.players || []).map((p) => ({ marks: 0, darts: statsOf(p.id).throw_count || 0 }));
      g.current = turnDarts().map(chipOf);
      g.history = cricketHistoryRows(m, g);
    } else if (m.type === "atw") {
      g.progress = (st.players || []).map((p) => p.progress || 0);
      g.atwMarks = (st.players || []).map((p) => p.marks || 0);
      g.stats = (st.players || []).map((p) => ({ hits: p.hits || 0, darts: statsOf(p.id).throw_count || 0 }));
      g.current = turnDarts().map(chipOf);
      g.history = atwHistoryRows(m, g);
    } else {
      g.scores = (st.players || []).map((p) => p.score || 0);
      g.stats = (st.players || []).map((p) => ({
        scored: statsOf(p.id).total_score || 0,
        darts: statsOf(p.id).throw_count || 0,
      }));
      g.current = turnDarts().map(chipOf);
      g.history = x01HistoryRows(m, g);
      g.advice = st.advice || null;
    }

    /* While a bot visit replays, show its darts instead of the live visit. */
    if (aiPlay && aiPlay.groups.length) {
      const grp = aiPlay.groups[aiPlay.gi];
      if (grp) {
        g.turn = grp.player;
        g.current = grp.darts.slice(0, aiPlay.shown).map((d) => ({ label: dartLabelOf({ label: d.segment }) }));
      }
    }
    return g;
  }

  /* Shape a drill registry entry into the render view. */
  function drillView(entry) {
    const s = entry.state || {};
    if (entry.practice === "checkout") {
      const p = (s.players || [])[0] || {};
      return {
        kind: "practice", practice: "checkout", id: entry.id, startedAt: entry.startedAt, entry,
        score: entry.score,
        remaining: p.score != null ? p.score : entry.score,
        darts: (p.history || []).length + (p.turn_darts || []).length,
        visits: entry.visits || 0,
        current: (p.turn_darts || []).map(chipOf),
        advice: s.advice || null,
      };
    }
    return Object.assign({}, s, {
      kind: "practice", practice: entry.practice, id: entry.id,
      startedAt: entry.startedAt, entry,
    });
  }

  /* Bob's 27 optional-rule toggles, in display order. */
  const bobsModeBits = (g) => {
    const o = (g && g.options) || {};
    const bits = [];
    if (o.hard_mode) bits.push("hard");
    if (o.reverse_mode) bits.push("reverse");
    if (o.even_mode) bits.push("even");
    return bits;
  };

  const playTitle = (g) =>
    g.practice === "target" ? `Target practice · ${targetName(g.target)}`
      : g.practice === "checkout" ? `Checkout practice · ${g.score}`
        : g.practice === "x01" ? "301 drill · double out"
          : g.practice === "atw" ? `ATW drill · ${Number(g.marks_per) === 3 ? "3 marks" : "1 mark"} per number`
            : g.practice === "bobs27" ? `Bob's 27${bobsModeBits(g).length ? ` · ${bobsModeBits(g).join(" · ")}` : ""}`
              : "Cricket drill · clear the board";

  const currentPlay = () => {
    if (!playId) return null;
    if (playMatch) return matchView(playMatch);
    const entry = active.find((x) => x.id === playId);
    return entry ? drillView(entry) : null;
  };

  function targetHtml(g) {
    const pct = g.darts ? Math.min(100, Math.round((g.done / g.darts) * 100)) : 0;
    const rate = g.done ? Math.round((g.hits / g.done) * 100) : 0;
    const full = g.current.length >= 3;
    const idx = full ? "Visit complete" : `Dart ${g.current.length + 1} of 3`;
    const slots = [0, 1, 2].map((i) => {
      const v = g.current[i];
      const cls = v === 1 ? " is-hit" : v === 0 ? " is-miss" : "";
      const inner = v === 1 ? ICON.check : v === 0 ? ICON.cross : "";
      return `<span class="dslot${cls}" aria-hidden="true">${inner}</span>`;
    }).join("");
    const srVisit = g.current.length
      ? g.current.map((v) => (v ? "hit" : "miss")).join(", ")
      : "no darts yet";
    return `
      <div class="atwplay">
      <div class="atwplay__col">
      <div class="playhero">
        <span class="playhero__label">Focus segment</span>
        <span class="playhero__big">${esc(targetName(g.target))}</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">${g.done} / ${g.darts} darts</span>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${g.darts}" aria-valuenow="${g.done}" aria-label="Darts thrown">
            <div class="progress__fill" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
      <div class="playstats">
        <div class="od-stat"><span class="stat__value">${g.hits}</span><span class="stat__label">Hits</span></div>
        <div class="od-stat"><span class="stat__value">${rate}<span class="stat__unit">%</span></span><span class="stat__label">Hit rate</span></div>
        <div class="od-stat"><span class="stat__value">${g.streak}</span><span class="stat__label">Streak</span></div>
        <div class="od-stat"><span class="stat__value">${g.best}</span><span class="stat__label">Best streak</span></div>
      </div>
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit</h2>
          <span class="visit__idx od-nowrap">${idx}</span>
        </div>
        <div class="visit__darts">${slots}</div>
        <span class="sr-only">This visit: ${srVisit}</span>
        <div class="visit__actions">
          <button type="button" class="bigbtn bigbtn--hit" data-t="hit" data-focus-key="hit">${ICON.check}<span>Hit</span></button>
          <button type="button" class="bigbtn bigbtn--miss" data-t="miss" data-focus-key="miss">${ICON.cross}<span>Miss</span></button>
        </div>
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${g.done > 0 ? "" : " disabled"}>Undo last dart</button></div>
      </section>
      </div>
      ${atwHeatmapHtml(g)}
      </div>`;
  }

  function padSection() {
    let padBtns = "";
    for (let n = 1; n <= 20; n++) {
      padBtns += `<button type="button" class="pad__btn" data-pad="${n}" data-focus-key="pad-${n}">${n}</button>`;
    }
    const multBtn = (v, label) =>
      `<button type="button" class="seg__btn ${playMult === v ? "is-active" : ""}" data-mult="${v}"
        aria-pressed="${playMult === v}" data-focus-key="m${v}">${label}</button>`;
    return `
      <section class="pad" aria-label="Enter your dart" data-mult-mode="${playMult}">
        <div class="seg" role="group" aria-label="Dart value">
          ${multBtn(1, "Single")}${multBtn(2, "Double")}${multBtn(3, "Treble")}
        </div>
        <div class="pad__grid">${padBtns}</div>
        <div class="pad__extras">
          <button type="button" class="pad__extra" data-fixed="25" data-focus-key="fx25">Single bull</button>
          <button type="button" class="pad__extra" data-fixed="50" data-focus-key="fx50">Double bull</button>
          <button type="button" class="pad__extra" data-miss="1" data-focus-key="fmiss">Miss</button>
        </div>
      </section>`;
  }

  /* Checkout route text comes from the engine's advice on the game state. */
  const routeTextOf = (advice) => {
    const routes = advice && Array.isArray(advice.routes) ? advice.routes : [];
    if (!routes.length || !Array.isArray(routes[0].darts) || !routes[0].darts.length) return "";
    return routes[0].darts.map((d) => (d === "DB" ? "Double bull" : d)).join(" · ");
  };

  function checkoutHtml(g) {
    const route = routeTextOf(g.advice);
    const full = g.current.length >= 3;
    const idx = full ? "Visit complete" : `Dart ${g.current.length + 1} of 3`;
    const chips = [0, 1, 2].map((i) => {
      const d = g.current[i];
      return d
        ? `<span class="dchip">${esc(d.label)}</span>`
        : `<span class="dchip is-empty" aria-hidden="true">–</span>`;
    }).join("");
    const srVisit = g.current.length
      ? g.current.map((d) => d.label).join(", ")
      : "no darts yet";
    return `
      <div class="playhero">
        <span class="playhero__label">Remaining</span>
        <span class="playhero__big">${g.remaining}</span>
        <span class="playhero__route od-nowrap">${route ? `Aim: ${esc(route)}` : ""}</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">Visit ${g.visits + 1} · ${g.darts} darts used</span>
        </div>
      </div>
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit</h2>
          <span class="visit__idx od-nowrap">${idx}</span>
        </div>
        <div class="visit__darts">${chips}</div>
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${(g.current.length > 0 || g.darts > 0) ? "" : " disabled"}>Undo last dart</button></div>
        <span class="sr-only">This visit: ${srVisit}</span>
      </section>
      ${padSection()}`;
  }

  /* ATW input: the target station is fixed, so only the segment matters.
     1-mark mode counts any hit (Hit / Miss); 3-mark mode scores the segment
     itself — single = 1 mark, double = 2, treble = 3. At the bull any bull
     closes the station, so double/treble do not apply there. */
  function atwInputHtml(marks3, isBull) {
    if (!marks3) {
      return `
      <section class="pad" aria-label="Enter your dart">
        <div class="visit__actions">
          <button type="button" class="bigbtn bigbtn--hit" data-atw="single" data-focus-key="atwhit">${ICON.check}<span>${isBull ? "Bull" : "Hit"}</span></button>
          <button type="button" class="bigbtn bigbtn--miss" data-miss="1" data-focus-key="atwmiss">${ICON.cross}<span>Miss</span></button>
        </div>
      </section>`;
    }
    const segBtn = (kind, label, sub, dis) =>
      `<button type="button" class="bigbtn bigbtn--hit" data-atw="${kind}" data-focus-key="atw${kind}"${dis ? " disabled" : ""}>${label}<span class="bigbtn__sub">${sub}</span></button>`;
    return `
      <section class="pad" aria-label="Enter your dart">
        <div class="visit__actions visit__actions--4">
          ${segBtn("single", isBull ? "Bull" : "Hit", "1 mark")}
          ${segBtn("double", "Double", "2 marks", isBull)}
          ${segBtn("triple", "Triple", "3 marks", isBull)}
          <button type="button" class="bigbtn bigbtn--miss" data-miss="1" data-focus-key="atwmiss">Miss<span class="bigbtn__sub">no mark</span></button>
        </div>
        <p class="pad__hint">Three darts a visit. ${isBull ? "Any bull closes the last station." : "Single = 1 mark, double = 2, treble = 3 — three marks move you on."}</p>
      </section>`;
  }

  /* Running heatmap: one row per visit, three square cells colour-coded by
     dart result. Newest first so the row being played is always on top. */
  function atwHeatmapHtml(g) {
    const rows = g.heatmap || [];
    const marks3 = Number(g.marks_per) === 3;
    const key = (cls, label) => `<span class="atwhm__key"><span class="atwhm__swatch ${cls}" aria-hidden="true"></span>${label}</span>`;
    const legend = marks3
      ? key("is-single", "1 mark") + key("is-double", "2 marks") + key("is-triple", "3 marks") + key("is-miss", "Miss")
      : key("is-hit", "Hit") + key("is-miss", "Miss");
    const shown = rows.slice(-12).reverse();
    const body = shown.length
      ? shown.map((r) => {
          const res = r.results || [];
          const cells = [0, 1, 2].map((i) =>
            res[i]
              ? `<span class="atwhm__cell is-${res[i]}" aria-hidden="true"></span>`
              : `<span class="atwhm__cell" aria-hidden="true"></span>`).join("");
          const sr = res.length ? res.join(", ") : "no darts yet";
          return `<div class="atwhm__row">
            <span class="atwhm__station" aria-hidden="true">${esc(r.station)}</span>
            <span class="atwhm__cells" role="img" aria-label="Station ${esc(r.station)}: ${esc(sr)}">${cells}</span>
          </div>`;
        }).join("")
      : `<p class="atwhm__empty">Visits appear here as you throw.</p>`;
    const more = rows.length > shown.length
      ? `<p class="atwhm__more">Showing last ${shown.length} of ${rows.length} visits</p>` : "";
    return `
      <aside class="atwhm" aria-label="Visit heatmap">
        <div class="visit__head">
          <h2 class="visit__title">Heatmap</h2>
          <span class="visit__idx od-nowrap">${rows.length} visit${rows.length === 1 ? "" : "s"}</span>
        </div>
        <div class="atwhm__rows">${body}</div>
        <div class="atwhm__legend">${legend}</div>
        ${more}
      </aside>`;
  }

  /* Running hit accuracy for the ATW drill: hits so far over darts thrown. */
  const atwRunRate = (g) => {
    const darts = Number(g.darts) || 0;
    return darts ? Math.round(((Number(g.hits) || 0) / darts) * 100) : 0;
  };

  /* Solo around the world: race 1→20 then the bull against your own dart count. */
  function atwDrillHtml(g) {
    const total = 21;
    const idx = Math.max(0, Math.min(total, g.progress));
    const pct = Math.round((idx / total) * 100);
    const marksMode = Number(g.marks_per) === 3;
    const visits = Number(g.visits) || 0;
    const rate = atwRunRate(g);
    const visit = g.visit || [];
    const chips = [0, 1, 2].map((i) => {
      const l = visit[i];
      return l ? `<span class="dchip">${esc(l)}</span>` : `<span class="dchip is-empty" aria-hidden="true">–</span>`;
    }).join("");
    const srVisit = visit.length ? visit.join(", ") : "no darts yet";
    return `
      <div class="atwplay">
      <div class="atwplay__col">
      <div class="playhero">
        <span class="playhero__label">Around the world · ${marksMode ? "3 marks per number" : "1 mark per number"}</span>
        <span class="playhero__big">${esc(g.target)}</span>
        <span class="playhero__route od-nowrap">${marksMode ? "Any segment counts — three marks close a number" : "Any hit on the number moves you on"}</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">Station ${Math.min(idx + 1, total)} of ${total} · ${g.darts} darts thrown · ${visits} visit${visits === 1 ? "" : "s"}</span>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${idx}" aria-label="Stations cleared">
            <div class="progress__fill" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
      <div class="playstats">
        <div class="od-stat"><span class="stat__value">${idx}<span class="stat__unit">/${total}</span></span><span class="stat__label">Stations cleared</span></div>
        ${marksMode
          ? `<div class="od-stat"><span class="stat__value">${g.marks}<span class="stat__unit">/3</span></span><span class="stat__label">Marks on ${esc(g.target)}</span></div>`
          : `<div class="od-stat"><span class="stat__value">${g.hits}</span><span class="stat__label">Hits</span></div>`}
        <div class="od-stat"><span class="stat__value">${g.darts}</span><span class="stat__label">Darts thrown</span></div>
        <div class="od-stat"><span class="stat__value">${rate}<span class="stat__unit">%</span></span><span class="stat__label">Hit rate</span></div>
      </div>
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit</h2>
          <span class="visit__idx od-nowrap">${visit.length >= 3 ? "Visit complete" : `Dart ${visit.length + 1} of 3`}</span>
        </div>
        <div class="visit__darts">${chips}</div>
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${(visit.length > 0 || g.darts > 0) ? "" : " disabled"}>Undo last dart</button></div>
        <span class="sr-only">This visit: ${srVisit}</span>
      </section>
      ${atwInputHtml(marksMode, idx >= 20)}
      </div>
      ${atwHeatmapHtml(g)}
      </div>`;
  }

  /* Solo cricket board: the same tap targets as the match board (D, the
     number, T, plus Miss), with one mark column for the solo player.
     The drill state keys the bull "25", matching the backend. */
  function cricketDrillBoardHtml(g) {
    const marks = g.marks || {};
    const opens = g.opens || {};
    const row = (k) => {
      const key = k === "b" ? "25" : String(k);
      const m = Number(marks[key]) || 0;
      const closed = !!opens[key];
      const shown = closed ? "Ø" : m === 2 ? "X" : m === 1 ? "/" : "·";
      const t = k === "b" ? "B" : String(k);
      const where = k === "b" ? "bull" : k;
      const state = closed ? "closed" : m ? `${m} of 3 marks` : "open";
      const dc = closed ? " is-done" : "";
      return `<span class="cboard__cell${closed ? " is-closed" : ""}${dc}"
          aria-label="${where}: ${state}">${shown}</span>
        <button type="button" class="cboard__mark cboard__hit${dc}" data-cri="${t}" data-m="2" aria-label="Double ${t === "B" ? "bull" : t}">D</button>
        <button type="button" class="cboard__tgt cboard__hit${dc}" data-cri="${t}" data-m="1" aria-label="Single ${t === "B" ? "bull" : t}">${t}</button>
        <button type="button" class="cboard__mark cboard__hit${dc}${k === "b" ? " is-na" : ""}" data-cri="${t}" data-m="3"${k === "b" ? ' aria-label="No treble bull in cricket" disabled' : ` aria-label="Treble ${t}"`}>T</button>`;
    };
    return `
      <section class="cboard" aria-label="Cricket marks board, 20 down to 15 and bull">
        <div class="cboard__grid cboard__grid--vert cboard__grid--solo">
          ${row(20)}${row(19)}${row(18)}${row(17)}${row(16)}${row(15)}${row("b")}
        </div>
        <div class="cboard__foot">
          <button type="button" class="cboard__miss" data-miss="1" data-focus-key="cri-miss">Miss</button>
          <span class="cboard__hint">Tap D, the number or T to score — three darts a visit, no busts. Marks: / = 1, X = 2, Ø = closed. Miss spends a dart and scores nothing.</span>
        </div>
      </section>`;
  }

  /* Solo cricket: close 20→15 + bull. No points — the drill tracks the
     visits the clear takes and the marks per visit (MPR). */
  function cricketDrillHtml(g) {
    const visits = Number(g.visits) || 0;
    const mpr = (Number(g.mpr) || 0).toFixed(2);
    const visit = g.visit || [];
    const visitChips = [0, 1, 2].map((i) => {
      const l = visit[i];
      return l ? `<span class="dchip">${esc(l)}</span>` : `<span class="dchip is-empty" aria-hidden="true">–</span>`;
    }).join("");
    const srVisit = visit.length ? visit.join(", ") : "no darts yet";
    return `
      <div class="playhero">
        <span class="playhero__label">Cricket drill · clear the board</span>
        <span class="playhero__big">${visits}</span>
        <span class="playhero__route od-nowrap">Visits thrown — three marks close a number</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">${g.closed} of 7 closed · ${g.darts} darts thrown · ${mpr} MPR</span>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="7" aria-valuenow="${g.closed}" aria-label="Numbers closed">
            <div class="progress__fill" style="width:${Math.round((g.closed / 7) * 100)}%"></div>
          </div>
        </div>
      </div>
      <div class="playstats">
        <div class="od-stat"><span class="stat__value">${g.closed}<span class="stat__unit">/7</span></span><span class="stat__label">Closed</span></div>
        <div class="od-stat"><span class="stat__value">${visits}</span><span class="stat__label">Visits</span></div>
        <div class="od-stat"><span class="stat__value">${g.darts}</span><span class="stat__label">Darts thrown</span></div>
        <div class="od-stat"><span class="stat__value">${mpr}</span><span class="stat__label">MPR</span></div>
      </div>
      ${cricketDrillBoardHtml(g)}
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit</h2>
          <span class="visit__idx od-nowrap">${visit.length >= 3 ? "Visit complete" : `Dart ${visit.length + 1} of 3`}</span>
        </div>
        <div class="visit__darts">${visitChips}</div>
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${(visit.length > 0 || g.darts > 0) ? "" : " disabled"}>Undo last dart</button></div>
        <span class="sr-only">This visit: ${srVisit}</span>
      </section>`;
  }

  /* Solo Bob's 27: 27 points, three darts at each double up the board,
     double bull to finish. Hits pay the double's value; a visit with no
     hit pays it back. */
  function bobsBoardHtml(g) {
    const seq = Array.isArray(g.sequence) ? g.sequence : [];
    if (!seq.length) return "";
    const per = g.per_double || {};
    const progress = g.progress || 0;
    const chips = seq.map((v, i) => {
      const label = v === 25 ? "B" : String(v);
      const stat = per[String(v)] || null;
      const hits = stat ? Number(stat.hits) || 0 : 0;
      const cls = i < progress ? " is-done" : i === progress && !g.finished ? " is-now" : "";
      const suffix = i < progress ? `·${hits}` : "";
      return `<span class="g9chip${cls}">${label}${suffix}</span>`;
    }).join("");
    return `
      <section class="g9board" aria-label="Bob's 27 run board">
        <div class="g9ladder" aria-hidden="true">${chips}</div>
        <p class="g9hint">Three darts at each double, double bull to finish. A hit scores the double's value; missing all three costs it back.</p>
      </section>`;
  }

  function bobs27Html(g) {
    const stations = g.stations || 21;
    const idx = Math.max(0, Math.min(stations, g.progress || 0));
    const pct = Math.round((idx / stations) * 100);
    const acc = g.darts ? Math.round((g.hits / g.darts) * 100) : 0;
    const targetLabel = g.finished ? (g.eliminated ? "Out" : "Done") : (g.target || "—");
    const visit = g.visit || [];
    const full = visit.length >= 3;
    const slots = [0, 1, 2].map((i) => {
      const v = visit[i];
      const cls = v === 1 ? " is-hit" : v === 0 ? " is-miss" : "";
      const inner = v === 1 ? ICON.check : v === 0 ? ICON.cross : "";
      return `<span class="dslot${cls}" aria-hidden="true">${inner}</span>`;
    }).join("");
    const srVisit = visit.length ? visit.map((v) => (v ? "hit" : "miss")).join(", ") : "no darts yet";
    const modeBits = bobsModeBits(g);
    return `
      <div class="playhero">
        <span class="playhero__label">Bob's 27 · target${modeBits.length ? ` · ${esc(modeBits.join(" · "))}` : ""}</span>
        <span class="playhero__big">${esc(targetLabel)}</span>
        <span class="playhero__route od-nowrap">${g.double_value ? `Hit pays +${g.double_value} · missing all three costs −${g.double_value}` : ""}</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">Score ${g.score || 0} · station ${Math.min(idx + 1, stations)} of ${stations}</span>
          <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${stations}" aria-valuenow="${idx}" aria-label="Stations played">
            <div class="progress__fill" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
      <div class="playstats">
        <div class="od-stat"><span class="stat__value">${g.score || 0}</span><span class="stat__label">Score</span></div>
        <div class="od-stat"><span class="stat__value">${g.hits || 0}</span><span class="stat__label">Hits</span></div>
        <div class="od-stat"><span class="stat__value">${acc}<span class="stat__unit">%</span></span><span class="stat__label">Accuracy</span></div>
        <div class="od-stat"><span class="stat__value">${idx}<span class="stat__unit">/${stations}</span></span><span class="stat__label">Stations</span></div>
      </div>
      ${bobsBoardHtml(g)}
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit — ${esc(targetLabel)}</h2>
          <span class="visit__idx od-nowrap">${full ? "Visit complete" : `Dart ${visit.length + 1} of 3`}</span>
        </div>
        <div class="visit__darts">${slots}</div>
        <span class="sr-only">This visit: ${srVisit}</span>
        ${g.finished ? "" : `
        <div class="visit__actions">
          <button type="button" class="bigbtn bigbtn--hit" data-t="hit" data-focus-key="hit">${ICON.check}<span>Hit</span></button>
          <button type="button" class="bigbtn bigbtn--miss" data-t="miss" data-focus-key="miss">${ICON.cross}<span>Miss</span></button>
        </div>`}
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${(visit.length > 0 || (g.darts || 0) > 0) ? "" : " disabled"}>Undo last dart</button></div>
      </section>`;
  }

  /* Solo 301: a full game from 301 to a double out. The hero tracks the
     score, the stat strip the running averages, and the log below the
     committed visits — busts and scoreless visits included. */
  const x01DartText = (l) =>
    l === "25" ? "Single bull" : l === "50" ? "Double bull" : l === "0" ? "Miss" : l;

  function x01DrillHtml(g) {
    const route = routeTextOf(g.advice);
    const visit = (g.visit || []).map(x01DartText);
    const busted = (g.visit || []).includes("BUST");
    const full = visit.length >= 3;
    const needsEndTurn = !g.finished && (busted || full);
    const idx = busted ? "Bust" : full ? "Visit complete" : `Dart ${visit.length + 1} of 3`;
    const chips = [0, 1, 2].map((i) =>
      visit[i]
        ? `<span class="dchip">${esc(visit[i])}</span>`
        : `<span class="dchip is-empty" aria-hidden="true">–</span>`
    ).join("");
    const srVisit = visit.length ? visit.join(", ") : "no darts yet";
    const all = g.history || [];
    const shown = all.slice(-10).reverse();
    const histHtml = shown.length
      ? shown.map((v) => {
          const cls = v.bust ? " is-bust" : v.remaining === 0 ? " is-co" : "";
          const score = v.bust ? "Bust" : `−${v.score}`;
          return `<li class="mhist__row${cls}">
            <span class="mhist__darts">${esc((v.darts || []).map(x01DartText).join(" · "))}</span>
            <span class="mhist__score od-nowrap">${score}</span>
            <span class="mhist__rem od-nowrap">${v.remaining}</span>
          </li>`;
        }).join("")
      : `<p class="mhist__empty">Visits appear here once committed, newest first.</p>`;
    const more = all.length > shown.length
      ? `<p class="mhist__more">Showing last ${shown.length} of ${all.length} visits</p>` : "";
    const zeros = g.zero_visits || 0;
    return `
      <div class="playhero">
        <span class="playhero__label">301 · double out</span>
        <span class="playhero__big">${g.remaining}</span>
        <span class="playhero__route od-nowrap">${route ? `Aim: ${esc(route)}` : ""}</span>
        <div class="playhero__foot">
          <span class="playhero__sub od-nowrap">Visit ${(g.visits || 0) + 1} · ${g.darts || 0} darts thrown</span>
        </div>
      </div>
      <div class="playstats">
        <div class="od-stat"><span class="stat__value">${g.visits || 0}</span><span class="stat__label">Visits</span></div>
        <div class="od-stat"><span class="stat__value">${fmt1(g.avg3)}</span><span class="stat__label">3-dart avg</span></div>
        <div class="od-stat"><span class="stat__value">${fmt1(g.avg1)}</span><span class="stat__label">1-dart avg</span></div>
        <div class="od-stat"><span class="stat__value">${g.busts || 0}</span><span class="stat__label">Busts</span></div>
      </div>
      <section class="visit" aria-labelledby="x01-visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="x01-visit-h">This visit</h2>
          <span class="visit__idx od-nowrap">${idx}</span>
        </div>
        <div class="visit__darts">${chips}</div>
        <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="pad__extra pad__extra--primary" data-end-turn="1" data-focus-key="endturn"${needsEndTurn ? "" : " disabled"}>End turn</button>
          <button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${((g.visit || []).length > 0 || (g.darts || 0) > 0) ? "" : " disabled"}>Undo last dart</button>
        </div>
        <span class="sr-only">This visit: ${srVisit}</span>
      </section>
      <div class="x01-play">
        ${g.finished || needsEndTurn ? `<p class="pad__hint">${g.finished ? "" : busted ? "Bust — undo the last dart or end the turn." : "Visit complete — undo the last dart or end the turn."}</p>` : padSection()}
        <section class="mhist" aria-label="Visit log">
          <div class="visit__head">
            <h2 class="visit__title">Visit log</h2>
            <span class="visit__idx od-nowrap">${zeros} scoreless visit${zeros === 1 ? "" : "s"}</span>
          </div>
          <ol class="mhist__list">${histHtml}</ol>
          ${more}
        </section>
      </div>`;
  }

  /* ---------- match play: scoreboard, history ---------- */
  const CRICKET_KEYS = ["20", "19", "18", "17", "16", "15", "b"];
  const emptyMarks = () => ({ "20": 0, "19": 0, "18": 0, "17": 0, "16": 0, "15": 0, b: 0 });
  const historyName = (g, h) => h.name || "";
  const cricketClosedCount = (g, i) => CRICKET_KEYS.filter((k) => g.marks[i][k] >= 3).length;
  const mprStr = (g, i) => (Number(g.mprs && g.mprs[i]) || 0).toFixed(2);

  const atwStepLabel = (s) => (s >= 21 ? "Done" : s === 20 ? "Bull" : String(s + 1));
  const atwHitPct = (g, i) => (g.stats[i].darts ? Math.round((g.stats[i].hits / g.stats[i].darts) * 100) : 0);

  /* The bull-station rules live in the engine, so a finished match's visit
     tally (visits, darts, hits, bull rounds) comes from the backend's match
     stats. Credits the human seat when the match has one, else the winner. */
  async function atwSeatTally(m, g, widx) {
    try {
      const s = await apiJSON(`/matches/${m.id}/stats`);
      const per = (s && s.atw) || {};
      const seat = g.players.findIndex((p) => !p.isBot);
      const pid = (g.players[seat >= 0 ? seat : widx] || {}).id;
      return (pid && per[pid]) || null;
    } catch {
      return null;
    }
  }

  const matchTitle = (g) =>
    g.game === "cricket"
      ? `Cricket · ${g.players[0].short} vs ${g.players[1].short}`
      : g.game === "atw"
        ? `Around the world · ${g.players[0].short} vs ${g.players[1].short}`
        : `01 · ${g.starting} · ${g.players[0].short} vs ${g.players[1].short}`;

  function msbCardHtml(g, i) {
    const p = g.players[i];
    const turn = g.turn === i;
    const st = g.stats[i];
    const cricket = g.game === "cricket";
    const atw = g.game === "atw";
    const big = cricket ? g.points[i] : atw ? atwStepLabel(g.progress[i]) : g.scores[i];
    const sub = cricket
      ? `Closed ${cricketClosedCount(g, i)}/7`
      : atw
        ? (g.progress[i] >= 21
            ? "Circuit complete"
            : g.marksPer === 3
              ? `${g.atwMarks[i] || 0}/3 marks · ${g.progress[i]}/21`
              : `${g.progress[i]}/21`)
        : turn && routeTextOf(g.advice) ? `Aim: ${esc(routeTextOf(g.advice))}` : "";
    const foot2 = cricket
      ? `<span><b>${mprStr(g, i)}</b> MPR</span>`
      : atw
        ? `<span><b>${atwHitPct(g, i)}%</b> hits</span>`
        : `<span><b>${st.darts ? (st.scored / st.darts * 3).toFixed(1) : "—"}</b> avg</span>`;
    const name = p.short || p.name;
    return `
    <div class="msb__card ${turn ? "is-turn" : ""}">
      <span class="msb__chip">${turn ? "To throw" : ""}</span>
      <span class="msb__name">${esc(name)}</span>
      <span class="msb__big">${big}</span>
      <span class="msb__route od-nowrap">${sub}</span>
      <span class="msb__foot od-nowrap">
        <span><b>${g.legsWon[i]}</b> leg${g.legsWon[i] === 1 ? "" : "s"}</span>
        ${foot2}
      </span>
    </div>`;
  }

  function mhistHtml(g) {
    if (!g.history.length) {
      return `<p class="mhist__empty">No visits yet — committed visits land here, newest first.</p>`;
    }
    const rows = g.history.slice(-14).reverse();
    let lastLeg = null;
    const items = rows.map((h) => {
      let div = "";
      if (h.leg !== lastLeg) {
        div = `<li class="mhist__leg">Leg ${h.leg}</li>`;
        lastLeg = h.leg;
      }
      const name = historyName(g, h);
      if (g.game === "atw") {
        const cls = h.done ? " is-co" : "";
        const score = g.marksPer === 3
          ? `${h.marks || 0} mark${h.marks === 1 ? "" : "s"}`
          : `${h.hits} hit${h.hits === 1 ? "" : "s"}`;
        const rem = h.done ? "Done" : atwStepLabel(h.step);
        return `${div}<li class="mhist__row${cls}">
          <span class="mhist__who">${esc(name)}</span>
          <span class="mhist__darts">${esc(h.darts.join(" · "))}</span>
          <span class="mhist__score od-nowrap">${score}</span>
          <span class="mhist__rem od-nowrap">${rem}</span>
        </li>`;
      }
      if (g.game === "cricket") {
        const cls = h.pts > 0 ? " is-gain" : "";
        const score = h.pts > 0 ? `+${h.pts}` : "0";
        return `${div}<li class="mhist__row${cls}">
          <span class="mhist__who">${esc(name)}</span>
          <span class="mhist__darts">${esc(h.darts.join(" · "))}</span>
          <span class="mhist__score od-nowrap">${score}</span>
          <span class="mhist__rem od-nowrap">${h.points}</span>
        </li>`;
      }
      const cls = h.bust ? " is-bust" : h.checkout ? " is-co" : "";
      const score = h.bust ? "Bust" : `−${h.score}`;
      return `${div}<li class="mhist__row${cls}">
        <span class="mhist__who">${esc(name)}</span>
        <span class="mhist__darts">${esc(h.darts.join(" · "))}</span>
        <span class="mhist__score od-nowrap">${score}</span>
        <span class="mhist__rem od-nowrap">${h.remaining}</span>
      </li>`;
    }).join("");
    const more = g.history.length > 14
      ? `<p class="mhist__more">Showing last 14 of ${g.history.length} visits</p>` : "";
    return `<ol class="mhist__list">${items}</ol>${more}`;
  }

  function visitHtml(g) {
    const full = g.current.length >= 3;
    const idx = full ? "Visit complete" : `Dart ${g.current.length + 1} of 3`;
    const chips = [0, 1, 2].map((i) => {
      const d = g.current[i];
      return d
        ? `<span class="dchip">${esc(d.label)}</span>`
        : `<span class="dchip is-empty" aria-hidden="true">–</span>`;
    }).join("");
    const srVisit = g.current.length ? g.current.map((d) => d.label).join(", ") : "no darts yet";
    const humanTurn = !aiPlay && g.status !== "completed" && g.players[g.turn] && !g.players[g.turn].isBot;
    const canUndo = humanTurn && g.current.length > 0;
    const needsEndTurn = humanTurn && (full || g.busted);
    const actions = humanTurn
      ? `<div class="visit__actions" style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="pad__extra pad__extra--primary" data-end-turn="1" data-focus-key="endturn"${needsEndTurn ? "" : " disabled"}>End turn</button>
          <button type="button" class="pad__extra pad__extra--secondary" data-undo="1" data-focus-key="undo"${canUndo ? "" : " disabled"}>Undo last dart</button>
        </div>` : "";
    return `
      <section class="visit" aria-labelledby="visit-h">
        <div class="visit__head">
          <h2 class="visit__title" id="visit-h">This visit — ${esc(g.players[g.turn].short || g.players[g.turn].name)}</h2>
          <span class="visit__idx od-nowrap">${idx}</span>
        </div>
        <div class="visit__darts">${chips}</div>
        ${actions}
        <span class="sr-only">This visit: ${srVisit}</span>
      </section>`;
  }

  function inputHtml(g, hint) {
    const p = g.players[g.turn];
    const name = p.short || p.name;
    if (g.status === "completed") {
      return `
      <div class="aiwait" role="status">
        <span><strong style="color:var(--text-strong)">Match complete.</strong></span>
      </div>`;
    }
    if (p.kind === "ai" || aiPlay) {
      return `
      <div class="aiwait" role="status">
        <span class="aiwait__dot" aria-hidden="true"></span>
        <span><strong style="color:var(--text-strong)">${esc(name)}</strong> is throwing…</span>
        <span style="font-size:var(--fs-xs)">Score updates dart by dart.</span>
      </div>`;
    }
    if (g.busted || g.current.length >= 3) {
      return `<p class="pad__hint">${g.busted ? "Bust — undo the last dart or end the turn." : "Visit complete — undo the last dart or end the turn."}</p>`;
    }
    if (g.game === "atw") {
      return atwInputHtml(g.marksPer === 3, (g.progress[g.turn] || 0) >= 20);
    }
    if (g.game === "cricket") return "";
    return padSection();
  }

  function cricketBoardHtml(g) {
    const ai = g.players[g.turn].kind === "ai";
    const dis = ai ? " disabled" : "";
    const markState = (i, k) => {
      const m = g.marks[i][k];
      const closed = m >= 3;
      const shown = closed ? "Ø" : m === 2 ? "X" : m === 1 ? "/" : "·";
      return { m, closed, shown };
    };
    const row = (k) => {
      const t = k === "b" ? "B" : String(k);
      const p0 = markState(0, k);
      const p1 = markState(1, k);
      const where = k === "b" ? "bull" : k;
      const n0 = esc(g.players[0].short || g.players[0].name);
      const n1 = esc(g.players[1].short || g.players[1].name);
      const s0 = p0.closed ? "closed" : p0.m ? `${p0.m} of 3 marks` : "open";
      const s1 = p1.closed ? "closed" : p1.m ? `${p1.m} of 3 marks` : "open";
      const done = p0.closed && p1.closed;
      const dc = done ? " is-done" : "";
      return `<span class="cboard__cell cboard__cell--p0${p0.closed ? " is-closed" : ""}${dc}${g.turn === 0 ? " is-turn" : ""}"
          aria-label="${n0} on ${where}: ${s0}">${p0.shown}</span>
        <button type="button" class="cboard__mark cboard__hit${dc}" data-cri="${t}" data-m="2" aria-label="Double ${t==='B'?'bull':t}"${dis}>D</button>
        <button type="button" class="cboard__tgt cboard__hit${dc}" data-cri="${t}" data-m="1" aria-label="Single ${t==='B'?'bull':t}"${dis}>${t}</button>
        <button type="button" class="cboard__mark cboard__hit${dc}${k === "b" ? " is-na" : ""}" data-cri="${t}" data-m="3"${k === "b" ? ' aria-label="No treble bull in cricket" disabled' : ` aria-label="Treble ${t}"${dis}`}>T</button>
        <span class="cboard__cell cboard__cell--p1${p1.closed ? " is-closed" : ""}${dc}${g.turn === 1 ? " is-turn" : ""}"
          aria-label="${n1} on ${where}: ${s1}">${p1.shown}</span>`;
    };
    return `
      <section class="cboard" aria-label="Cricket marks board, 20 down to 15 and bull">
        <div class="cboard__grid cboard__grid--vert">
          ${row(20)}${row(19)}${row(18)}${row(17)}${row(16)}${row(15)}${row("b")}
        </div>
        <div class="cboard__foot">
          <button type="button" class="cboard__miss" data-miss="1" data-focus-key="cri-miss"${dis}>Miss</button>
          <span class="cboard__hint">Tap D, the number or T to score — three darts a visit, no busts. Marks: / = 1, X = 2, Ø = closed. Miss spends a dart and scores nothing.</span>
        </div>
      </section>`;
  }

  function cricketHtml(g) {
    const firstTo = Math.ceil(g.len / 2);
    const leg = g.legsWon[0] + g.legsWon[1] + 1;
    const hint = "Tap a target: D = Double, T = Treble, number = Single. Every visit is three darts, no busts.";
    return `
      <div class="msb" role="group" aria-label="Cricket scoreboard, first to ${firstTo} legs">
        ${msbCardHtml(g, 0)}${msbCardHtml(g, 1)}
      </div>
      ${cricketBoardHtml(g)}
      ${visitHtml(g)}
      ${inputHtml(g, hint)}
      <section class="mhist" aria-labelledby="mhist-h">
        <div class="visit__head">
          <h2 class="visit__title" id="mhist-h">Turn history</h2>
          <span class="visit__idx od-nowrap">First to ${firstTo} · Leg ${leg}</span>
        </div>
        ${mhistHtml(g)}
      </section>`;
  }

  function atwStripHtml(g, i) {
    const s = g.progress[i];
    const turn = g.turn === i;
    const name = esc(g.players[i].short || g.players[i].name);
    const chips = Array.from({ length: 21 }, (_, idx) => {
      const label = idx === 20 ? "B" : String(idx + 1);
      const cls = idx < s ? " is-done" : idx === s ? " is-now" : "";
      return `<span class="atwchip${cls}" aria-hidden="true">${label}</span>`;
    }).join("");
    const sr = s >= 21
      ? "circuit complete"
      : `at ${atwStepLabel(s)}, ${21 - s} to go${g.marksPer === 3 ? `, ${g.atwMarks[i] || 0} of 3 marks` : ""}`;
    return `
    <div class="atwstrip ${turn ? "is-turn" : ""}">
      <span class="atwstrip__who">${name}</span>
      <div class="atwstrip__chips" role="img" aria-label="${name}: ${sr}">${chips}</div>
    </div>`;
  }

  function atwHtml(g) {
    const firstTo = Math.ceil(g.len / 2);
    const leg = g.legsWon[0] + g.legsWon[1] + 1;
    const hint = g.marksPer === 3
      ? "Single = 1 mark, double = 2, treble = 3. Three marks move you on; any bull closes the last station."
      : "Any hit on the number moves you on. The bull completes the circuit.";
    return `
      <div class="msb" role="group" aria-label="Around the world scoreboard, first to ${firstTo} legs">
        ${msbCardHtml(g, 0)}${msbCardHtml(g, 1)}
      </div>
      <section class="atw" aria-label="Circuit progress">
        ${atwStripHtml(g, 0)}${atwStripHtml(g, 1)}
      </section>
      ${visitHtml(g)}
      ${inputHtml(g, hint)}
      <section class="mhist" aria-labelledby="mhist-h">
        <div class="visit__head">
          <h2 class="visit__title" id="mhist-h">Turn history</h2>
          <span class="visit__idx od-nowrap">First to ${firstTo} · Leg ${leg}</span>
        </div>
        ${mhistHtml(g)}
      </section>`;
  }

  function matchHtml(g) {
    if (g.game === "cricket") return cricketHtml(g);
    if (g.game === "atw") return atwHtml(g);
    const firstTo = Math.ceil(g.len / 2);
    const leg = g.legsWon[0] + g.legsWon[1] + 1;
    return `
      <div class="msb" role="group" aria-label="Scoreboard, first to ${firstTo} legs">
        ${msbCardHtml(g, 0)}${msbCardHtml(g, 1)}
      </div>
      ${visitHtml(g)}
      ${inputHtml(g, "Double-out — finish on a double or bull. Single bull is 25, double bull is 50. Miss scores nothing.")}
      <section class="mhist" aria-labelledby="mhist-h">
        <div class="visit__head">
          <h2 class="visit__title" id="mhist-h">Turn history</h2>
          <span class="visit__idx od-nowrap">First to ${firstTo} · Leg ${leg}</span>
        </div>
        ${mhistHtml(g)}
      </section>`;
  }

  function renderPlay() {
    const g = currentPlay();
    if (!g) return;
    const isMatch = g.kind === "match";
    $("#play-title").textContent = isMatch ? matchTitle(g) : playTitle(g);
    $("[data-play-finish]").hidden = isMatch;
    const body = $("#play-body");
    const ae = document.activeElement;
    const key = ae && ae.getAttribute ? ae.getAttribute("data-focus-key") : null;
    body.innerHTML = isMatch
      ? matchHtml(g)
      : g.practice === "target" ? targetHtml(g)
        : g.practice === "checkout" ? checkoutHtml(g)
          : g.practice === "x01" ? x01DrillHtml(g)
            : g.practice === "atw" ? atwDrillHtml(g)
              : g.practice === "bobs27" ? bobs27Html(g)
                : cricketDrillHtml(g);
    if (key) {
      const el = body.querySelector(`[data-focus-key="${key}"]`);
      if (el) el.focus();
    }
    $("#play-note").textContent = playMsg;
    const cricket = isMatch && g.game === "cricket";
    const atw = isMatch && g.game === "atw";
    $("#play-live").textContent = cricket
      ? `${g.players[0].short} ${g.points[0]} points, ${cricketClosedCount(g, 0)}/7 closed; ${g.players[1].short} ${g.points[1]} points, ${cricketClosedCount(g, 1)}/7 closed. ${g.players[g.turn].short} to throw.`
      : atw
        ? `${g.players[0].short} at ${atwStepLabel(g.progress[0])}, ${g.players[1].short} at ${atwStepLabel(g.progress[1])}. ${g.players[g.turn].short} to throw.`
        : isMatch
          ? `${g.players[0].short} ${g.scores[0]}, ${g.players[1].short} ${g.scores[1]}. ${g.players[g.turn].short} to throw.`
          : g.practice === "target"
            ? `${g.done} of ${g.darts} darts thrown, ${g.hits} hits.`
            : g.practice === "checkout"
              ? `Remaining ${g.remaining}. ${g.current.length >= 3 ? "Visit complete." : `Dart ${g.current.length + 1} of 3.`}`
              : g.practice === "x01"
                ? `301 drill: ${g.remaining} left, ${g.darts || 0} darts thrown, ${g.visits || 0} visits, ${g.busts || 0} busts.`
                : g.practice === "atw"
                  ? `${g.target} · ${g.darts} darts thrown, ${Number(g.visits) || 0} visits, ${atwRunRate(g)}% hits, ${g.progress} stations cleared.`
                : g.practice === "bobs27"
                  ? `Bob's 27: score ${g.score}, at ${g.target}, ${g.hits} hits from ${g.darts} darts.`
                  : `${g.visits} visits, ${g.closed} of 7 closed, ${(Number(g.mpr) || 0).toFixed(2)} MPR.`;
  }

  /* ---------- practice drills: every dart is a backend decision ---------- */
  const drillFinished = (entry, resp) =>
    entry.practice === "checkout" ? resp.result === "checkout" : !!resp.state.finished;

  const checkoutBustMessage = (resp) => {
    if (resp.result !== "bust") return "";
    const err = String(resp.error || "");
    const head = /must checkout on a double/.test(err) ? "Bust — you must finish on a double."
      : /leaves 1\b/.test(err) ? "Bust — you can't leave 1."
        : "Bust — that goes below zero.";
    const p = ((resp.state || {}).players || [])[0] || {};
    return `${head} Score restored to ${p.score != null ? p.score : resp.starting_score}.`;
  };

  async function drillThrow(entry, body, opts = {}) {
    try {
      const resp = await apiJSON(`/practice/${entry.practice}/${encodeURIComponent(entry.id)}/throw`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!resp || !resp.state) throw new Error("The server did not answer");
      entry.state = resp.state;
      if (entry.practice === "checkout") {
        /* the backend auto-ends the turn on the third dart, a bust, or a
           checkout, so visit completion is known from the pre-throw state */
        playMsg = checkoutBustMessage(resp)
          || (opts.visitDone && resp.result === "continue"
            ? "Visit over — three darts thrown. Next dart starts a new visit."
            : resp.state.message || "");
      } else {
        playMsg = resp.state.message || "";
      }
      repo.activeGames.save(active);
      if (playId !== entry.id) return resp;
      if (drillFinished(entry, resp)) { finishSession(drillView(entry)); return resp; }
      renderPlay();
      return resp;
    } catch (err) {
      if (playId !== entry.id) return null;
      if (/HTTP 404/.test(String(err.message))) {
        active = active.filter((x) => x.id !== entry.id);
        repo.activeGames.save(active);
        renderActive();
        renderHubActive();
        toast("That practice session is no longer on the server.");
        backFromPlay();
        return null;
      }
      playMsg = err.message;
      renderPlay();
      return null;
    }
  }

  /* Recompute checkout visit count from committed history after each throw so
     busts and early checkouts (not just 3-dart visits) are counted. */
  async function checkoutThrow(entry, segment) {
    const resp = await drillThrow(entry, { segment });
    if (!resp) return;
    const p = ((entry.state || {}).players || [])[0] || {};
    entry.visits = x01VisitCount(p.history || [], p.score === 0);
    repo.activeGames.save(active);
  }

  async function endPracticeTurn(entry) {
    try {
      const resp = await apiJSON(`/practice/${entry.practice}/${encodeURIComponent(entry.id)}/end-turn`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!resp || !resp.state) throw new Error("The server did not answer");
      entry.state = resp.state;
      playMsg = resp.state.message || "";
      repo.activeGames.save(active);
      if (playId === entry.id) renderPlay();
    } catch (err) {
      if (playId !== entry.id) return;
      if (/HTTP 404/.test(String(err.message))) {
        active = active.filter((x) => x.id !== entry.id);
        repo.activeGames.save(active);
        renderActive();
        renderHubActive();
        toast("That practice session is no longer on the server.");
        backFromPlay();
        return;
      }
      playMsg = err.message;
      renderPlay();
    }
  }

  /* Count committed X01 visits from throw history. A visit ends on a bust,
     on the third dart, or on a checkout (game over) mid-visit. */
  function x01VisitCount(history, isOver) {
    let visits = 0, inVisit = 0;
    for (const rec of (history || [])) {
      inVisit++;
      if (rec.busted || Number(rec.dart_num) >= 3) { visits++; inVisit = 0; }
    }
    if (isOver && inVisit > 0) visits++;
    return visits;
  }

  async function undoPracticeThrow(entry) {
    try {
      const resp = await apiJSON(`/practice/${entry.practice}/${encodeURIComponent(entry.id)}/undo`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (!resp || !resp.state) throw new Error((resp && resp.error) || "Nothing to undo");
      entry.state = resp.state;
      if (entry.practice === "checkout") {
        // Recompute visits from committed history (busts/early checkouts are not 3 darts).
        const p = ((resp.state || {}).players || [])[0] || {};
        entry.visits = x01VisitCount(p.history || [], p.score === 0);
      }
      playMsg = resp.state.message || "Last dart undone.";
      repo.activeGames.save(active);
      if (playId !== entry.id) return;
      renderPlay();
    } catch (err) {
      if (playId !== entry.id) return;
      playMsg = err.message;
      renderPlay();
    }
  }

  async function undoMatchThrow() {
    const id = playId;
    try {
      const resp = await apiJSON(`/matches/${encodeURIComponent(id)}/undo`, { method: "POST", body: JSON.stringify({}) });
      if (playId !== id || !resp || !resp.match) return;
      playMatch = resp.match;
      playGameIndex = resp.match.current_game_index || 0;
      pendingVisitMsg = "";
      playMsg = resp.error || "Last dart undone.";
      renderPlay();
    } catch (err) {
      if (playId === id) { playMsg = err.message; renderPlay(); }
    }
  }

  /* ---------- opponent roster ---------- */
  /* Bots throw on the backend (end-turn auto-play); the frontend only lists
     the roster for the setup slots. */
  const OPPONENT_LIST_ENDPOINT = window.DARTS_OPPONENTS_ENDPOINT || "/api/opponents";

  function normalizeOpponent(raw) {
    if (!raw || typeof raw.id !== "string" || typeof raw.label !== "string") return null;
    const id = raw.id.trim();
    const label = raw.label.trim();
    if (!id || !label) return null;
    const difficulty = typeof raw.difficulty === "string" && DIFFICULTIES.some((d) => d.id === raw.difficulty)
      ? raw.difficulty : "steady";
    const rank = Number.isFinite(raw.rank) ? Math.max(1, Math.min(5, Math.round(raw.rank))) : 3;
    const desc = typeof raw.desc === "string" && raw.desc.trim() ? raw.desc.trim() : "Custom opponent";
    return { id, label, rank, desc, difficulty };
  }

  const opponent = {
    async listOpponents() {
      const res = await fetch(OPPONENT_LIST_ENDPOINT, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Opponent roster failed (${res.status})`);
      const payload = await res.json();
      const rows = Array.isArray(payload) ? payload : payload && Array.isArray(payload.opponents) ? payload.opponents : [];
      const list = rows.map(normalizeOpponent).filter(Boolean);
      if (!list.length) throw new Error("Opponent roster was empty");
      return list;
    },
  };

  /* ---------- match play: backend protocol ---------- */
  /* The backend owns every decision: throws are POSTed one dart at a time,
     end-turn commits the visit and auto-plays bot turns, and legs/matches
     advance server-side. The frontend only renders the responses. */
  const currentIsBot = (m) => {
    const st = m && m.current_game_state;
    const p = st && (st.players || [])[st.current_player || 0];
    return !!(p && p.is_bot);
  };

  const throwerName = (m) => {
    const st = m && m.current_game_state;
    const p = st && (st.players || [])[st.current_player || 0];
    return shortNameOf(p);
  };

  function bustMessage(errText, m) {
    const st = (m && m.current_game_state) || {};
    const players = st.players || [];
    const cur = players[st.current_player || 0];
    const prevIdx = players.length ? (((st.current_player || 0) - 1 + players.length) % players.length) : 0;
    const prev = players[prevIdx];
    const busted = (cur && cur.busted) ? cur : prev;
    const err = String(errText || "");
    const head = /must checkout on a double/.test(err) ? "Bust — you must finish on a double."
      : /leaves 1\b/.test(err) ? "Bust — you can't leave 1."
        : "Bust — that goes below zero.";
    if (cur && cur.busted) {
      return `${head} Score restores to ${(busted || {}).score || 0}. Undo the last dart or end the turn.`;
    }
    return `${head} ${shortNameOf(busted)} restored to ${(busted || {}).score || 0}. ${shortNameOf(cur)} to throw.`;
  }

  /* Summary line for a committed human visit, built from the dart list the
     backend just returned (before end-turn clears it). */
  function visitSummaryOf(m) {
    const st = m.current_game_state || {};
    const p = (st.players || [])[st.current_player || 0] || {};
    const darts = p.turn_darts || [];
    if (m.type === "cricket") {
      const marks = darts.reduce((s, r) => s + cricketMarksOf(r), 0);
      const pts = darts.reduce((s, r) => s + (r.extra_score || 0), 0);
      return `Visit: ${marks} mark${marks === 1 ? "" : "s"}, ${pts ? `+${pts} points` : "no points"}.`;
    }
    if (m.type === "atw") {
      const marks = darts.reduce((s, r) => s + (r.extra_score || 0), 0);
      return (st.marks_per || 1) === 3
        ? `Visit: ${marks} mark${marks === 1 ? "" : "s"}.`
        : `Visit: ${p.turn_hits || 0} hit${(p.turn_hits || 0) === 1 ? "" : "s"}.`;
    }
    return `Visit: ${darts.reduce((s, r) => s + (r.score || 0), 0)}.`;
  }

  async function throwMatchSegment(segment) {
    const id = playId;
    playMsg = "";
    let resp;
    try {
      resp = await apiJSON(`/matches/${encodeURIComponent(id)}/throw`, {
        method: "POST",
        body: JSON.stringify({ segment }),
      });
    } catch (err) {
      if (playId === id) { playMsg = err.message; renderPlay(); }
      return;
    }
    if (playId !== id || !resp || !resp.match) return;

    const m = resp.match;
    if (resp.error) {
      /* X01 bust: keep the busted visit so the player can undo or end the turn. */
      playMatch = m;
      playGameIndex = m.current_game_index || 0;
      playMsg = bustMessage(resp.error, m);
      renderPlay();
      return;
    }
    if (m.status !== "completed") {
      const st = m.current_game_state || {};
      const p = (st.players || [])[st.current_player || 0];
      if (p && ((p.turn_darts || []).length >= 3 || p.busted)) {
        playMatch = m;
        playGameIndex = m.current_game_index || 0;
        pendingVisitMsg = visitSummaryOf(m);
        playMsg = pendingVisitMsg;
        renderPlay();
        return;
      }
    }
    await handleMatchResponse(id, resp);
  }

  async function endMatchTurn(depth = 0) {
    const id = playId;
    try {
      const resp = await apiJSON(`/matches/${encodeURIComponent(id)}/end-turn`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await handleMatchResponse(id, resp, depth);
    } catch (err) {
      if (playId === id) { playMsg = err.message; renderPlay(); }
    }
  }

  async function handleMatchResponse(id, resp, depth = 0) {
    if (playId !== id || !resp || !resp.match) return;
    const m = resp.match;
    const legChanged = (m.current_game_index || 0) !== playGameIndex;
    const turns = Array.isArray(resp.ai_turns) ? resp.ai_turns : [];
    if (turns.length) {
      /* Defer applying AI results until the throw modal replay finishes,
         so scores/wins are not visible behind it. */
      pendingAiFinal = { match: m, resp, legChanged };
      if (pendingVisitMsg) { playMsg = pendingVisitMsg; pendingVisitMsg = ""; }
      startAiReplay(m, turns);
      return;
    }
    playMatch = m;
    playGameIndex = m.current_game_index || 0;

    if (m.status === "completed") {
      renderPlay();
      finishMatch(m);
      return;
    }

    if (resp.error) playMsg = bustMessage(resp.error, m);
    else if (legChanged) playMsg = `Leg ${(m.current_game_index || 0) + 1} — ${throwerName(m)} throws first.`;
    else if (pendingVisitMsg) {
      playMsg = `${pendingVisitMsg} ${throwerName(m)} to throw.`;
      pendingVisitMsg = "";
    }

    if (currentIsBot(m)) {
      renderPlay();
      /* Bot on throw with nothing played yet (leg opened on a bot, or a bust
         left the bot on turn): end-turn makes the backend play it. */
      if (depth < 8) await endMatchTurn(depth + 1);
      return;
    }
    renderPlay();
  }

  /* ---------- AI throw modal ---------- */
  /* While a bot visit replays, a centered modal lands each dart one at a
     time so the throw is easy to follow. Purely presentation: the scoreboard
     underneath keeps filling in too, and the modal dismisses itself when the
     visit is done (Escape closes it early — the replay continues silently). */
  let aiModalTimer = 0;

  const aiModalEl = () => $("#ai-modal");

  const aiModalSlotsHtml = () =>
    [0, 1, 2].map(() => '<span class="aimodal__dart" aria-hidden="true">–</span>').join("");

  function openAiModal(grp, groupCount) {
    const root = aiModalEl();
    if (!root || !grp) return;
    clearTimeout(aiModalTimer);
    $("#ai-modal-title").textContent = `${grp.name} is throwing…`;
    $("#ai-modal-darts").innerHTML = aiModalSlotsHtml();
    $("#ai-modal-meta").textContent = groupCount > 1 ? `Visit 1 of ${groupCount}` : "";
    $("#ai-modal-live").textContent = "";
    root.hidden = false;
    requestAnimationFrame(() => root.classList.add("is-open"));
  }

  /* Multi-visit replays: reset the slots for the bot's next visit. */
  function aiModalNextVisit() {
    const root = aiModalEl();
    const grp = aiPlay && aiPlay.groups[aiPlay.gi];
    if (!root || root.hidden || !grp) return;
    $("#ai-modal-title").textContent = `${grp.name} is throwing…`;
    $("#ai-modal-darts").innerHTML = aiModalSlotsHtml();
    $("#ai-modal-meta").textContent =
      aiPlay.groups.length > 1 ? `Visit ${aiPlay.gi + 1} of ${aiPlay.groups.length}` : "";
    $("#ai-modal-live").textContent = "";
  }

  /* Land one dart into its slot: segment label plus a per-game hint. */
  function aiModalShowDart(t, idx) {
    const root = aiModalEl();
    if (!root || root.hidden) return;
    const slot = $("#ai-modal-darts").children[idx];
    if (!slot) return;
    const game = (playMatch || {}).type;
    const label = dartLabelOf({ label: t.segment }) || "Miss";
    const miss = label === "Miss";
    const bust = !!t.error;
    let sub = "";
    if (bust) sub = "Bust";
    else if (game === "cricket") sub = t.points > 0 ? `+${t.points} pts` : "No points";
    else if (game === "atw") sub = t.points > 0 ? "Hit" : "Miss";
    else if (!miss) sub = `−${t.points}`;
    const cls = bust ? " is-bust" : miss ? " is-miss" : " is-hit";
    slot.className = `aimodal__dart${cls}`;
    slot.innerHTML = sub ? `${esc(label)}<span class="aimodal__sub">${esc(sub)}</span>` : esc(label);
    $("#ai-modal-live").textContent = `${label}${sub ? `, ${sub}` : ""}`;
  }

  function closeAiModal() {
    const root = aiModalEl();
    if (!root || root.hidden) return;
    root.classList.remove("is-open");
    clearTimeout(aiModalTimer);
    aiModalTimer = setTimeout(() => {
      if (!root.classList.contains("is-open")) root.hidden = true;
    }, 220);
  }

  /* Bot visits arrive as finished dart lists. Replay them one dart at a time
     so the visit fills in the way it always did — presentation only; the
     backend has already decided everything. */
  function startAiReplay(m, turns) {
    const groups = [];
    for (const t of turns) {
      const last = groups[groups.length - 1];
      if (last && last.playerId === t.player_id) last.darts.push(t);
      else groups.push({ playerId: t.player_id, name: t.name, darts: [t] });
    }
    const players = (m.current_game_state || {}).players || [];
    groups.forEach((grp) => {
      grp.player = Math.max(0, players.findIndex((p) => p.id === grp.playerId));
    });
    aiPlay = { groups, gi: 0, shown: 0, legIndex: m.current_game_index || 0 };
    openAiModal(groups[0], groups.length);
    renderPlay();
    aiTimer = setInterval(() => {
      if (!aiPlay) { clearInterval(aiTimer); return; }
      const grp = aiPlay.groups[aiPlay.gi];
      const total = grp ? grp.darts.length : 0;
      if (aiPlay.shown < total) {
        /* land the next dart, then let it sit for a tick before moving on */
        aiModalShowDart(grp.darts[aiPlay.shown], aiPlay.shown);
        aiPlay.shown += 1;
      } else if (aiPlay.gi + 1 < aiPlay.groups.length) {
        aiPlay.gi += 1;
        aiPlay.shown = 0;
        aiModalNextVisit();
      } else {
        finishAiReplay();
        return;
      }
      renderPlay();
    }, 650);
  }

  function finishAiReplay() {
    clearInterval(aiTimer);
    closeAiModal();
    const lastGroup = aiPlay && aiPlay.groups.length ? aiPlay.groups[aiPlay.groups.length - 1] : null;
    aiPlay = null;
    if (pendingAiFinal) {
      const fin = pendingAiFinal;
      pendingAiFinal = null;
      const m = fin.match;
      playMatch = m;
      playGameIndex = m.current_game_index || 0;
      if (m.status === "completed") {
        renderPlay();
        finishMatch(m);
        return;
      }
      if (fin.resp && fin.resp.error) {
        playMsg = bustMessage(fin.resp.error, m);
      } else if (fin.legChanged) {
        playMsg = `Leg ${(m.current_game_index || 0) + 1} — ${throwerName(m)} throws first.`;
      } else if (lastGroup) {
        const view = matchView(m);
        const rows = view.history.filter((h) => h.name === lastGroup.name);
        const last = rows[rows.length - 1];
        if (last) {
          if (m.type === "cricket") {
            playMsg = `Visit: ${last.marks} mark${last.marks === 1 ? "" : "s"}, ${last.pts ? `+${last.pts} points` : "no points"}. ${throwerName(m)} to throw.`;
          } else if (m.type === "atw") {
            const marksMode = ((m.current_game_state || {}).marks_per || 1) === 3;
            const tally = marksMode
              ? `${last.marks} mark${last.marks === 1 ? "" : "s"}`
              : `${last.hits} hit${last.hits === 1 ? "" : "s"}`;
            playMsg = `Visit: ${tally}. ${throwerName(m)} to throw.`;
          } else {
            playMsg = `Visit: ${last.score}. ${throwerName(m)} to throw.`;
          }
        } else {
          playMsg = `${throwerName(m)} to throw.`;
        }
      } else {
        playMsg = `${throwerName(m)} to throw.`;
      }
      if (currentIsBot(m)) {
        renderPlay();
        endMatchTurn(0);
        return;
      }
      renderPlay();
      return;
    }
    // fallback (no pending final)
    renderPlay();
  }

  /* Winner summary, built from the completed backend MatchState. Leg stats
     describe the deciding leg; ATW visits and the MPR series span the match. */
  function finishMatch(m) {
    clearTimeout(aiTimer);
    closeAiModal();
    aiPlay = null;
    const g = matchView(m);
    const widx = Math.max(0, (m.players || []).findIndex((p) => p.id === m.winner_id));
    const winner = g.players[widx] || g.players[0] || { name: "", short: "" };
    const wname = winner.short || winner.name;
    const cricket = g.game === "cricket";
    if (cricket) {
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Cricket",
        a: g.players[0].name, b: g.players[1].name,
        winner: widx === 0 ? "a" : "b",
        result: `${wname} won ${g.legsWon[0]}–${g.legsWon[1]}`,
        stat: `${mprStr(g, widx)} MPR`,
        matchId: m.id,
      });
    } else if (g.game === "atw") {
      const row = {
        when: "Just now", at: Date.now(), type: "Around the world",
        a: g.players[0].name, b: g.players[1].name,
        winner: widx === 0 ? "a" : "b",
        result: `${wname} won ${g.legsWon[0]}–${g.legsWon[1]}`,
        stat: `${atwHitPct(g, widx)}% hits`,
        matchId: m.id,
      };
      recent.unshift(row);
      /* Profile totals sum the engine's per-match visit tally, so fetch it
         and attach it to the row once it lands. */
      atwSeatTally(m, g, widx).then((tally) => {
        if (!tally) return;
        row.atw = tally;
        repo.recentResults.save(recent.slice(0, 40));
      });
    } else {
      recent.unshift({
        when: "Just now", at: Date.now(), type: `01 · ${g.starting}`,
        a: g.players[0].name, b: g.players[1].name,
        winner: widx === 0 ? "a" : "b",
        result: `${wname} won ${g.legsWon[0]}–${g.legsWon[1]}`,
        stat: `${(() => {
          const ws = g.stats[widx];
          return ws.darts ? ((ws.scored / ws.darts) * 3).toFixed(1) : "0.0";
        })()} avg`,
        matchId: m.id,
      });
    }
    repo.recentResults.save(recent.slice(0, 40));
    /* the backend list no longer counts it as active */
    refreshMatches().then(renderActive);
    playMsg = "";
    goHomeAfterSheet = true;
    const pName = (i) => esc(g.players[i].short || g.players[i].name);
    let summaryHtml;
    if (cricket) {
      summaryHtml = `<dl class="summary">
        <div class="summary__row"><dt>Result</dt><dd>${esc(wname)} won ${g.legsWon[0]}–${g.legsWon[1]}</dd></div>
        <div class="summary__row"><dt>${pName(0)}</dt><dd>${mprStr(g, 0)} MPR · ${g.stats[0].darts} darts</dd></div>
        <div class="summary__row"><dt>${pName(1)}</dt><dd>${mprStr(g, 1)} MPR · ${g.stats[1].darts} darts</dd></div>
        <div class="summary__row"><dt>Points</dt><dd>${g.points[0]} · ${g.points[1]}</dd></div>
        <div class="summary__row"><dt>Most marks</dt><dd>${
          g.history.reduce((mx, h) => Math.max(mx, h.marks || 0), 0) || "—"
        }</dd></div>
      </dl>`;
    } else if (g.game === "atw") {
      const visitsOf = (i) => g.history.filter((h) => h.player === i).length;
      const pct = (i) => `${atwHitPct(g, i)}% hits · ${g.stats[i].darts} darts · ${visitsOf(i)} visits`;
      const marksMode = g.marksPer === 3;
      const best = marksMode
        ? g.history.reduce((mx, h) => Math.max(mx, h.marks || 0), 0)
        : g.history.reduce((mx, h) => Math.max(mx, h.hits || 0), 0);
      summaryHtml = `<dl class="summary">
        <div class="summary__row"><dt>Result</dt><dd>${esc(wname)} won ${g.legsWon[0]}–${g.legsWon[1]}</dd></div>
        <div class="summary__row"><dt>${pName(0)}</dt><dd>${pct(0)}</dd></div>
        <div class="summary__row"><dt>${pName(1)}</dt><dd>${pct(1)}</dd></div>
        <div class="summary__row"><dt>Marks</dt><dd>${marksMode ? "3 per number" : "1 per number"}</dd></div>
        <div class="summary__row"><dt>Best visit</dt><dd>${best ? `${best} ${marksMode ? "mark" : "hit"}${best === 1 ? "" : "s"}` : "—"}</dd></div>
      </dl>`;
    } else {
      const hi = g.history.reduce((mx, h) => (h.bust ? mx : Math.max(mx, h.score)), 0);
      const pAvg = (i) => (g.stats[i].darts ? ((g.stats[i].scored / g.stats[i].darts) * 3).toFixed(1) : "—");
      summaryHtml = `<dl class="summary">
        <div class="summary__row"><dt>Result</dt><dd>${esc(wname)} won ${g.legsWon[0]}–${g.legsWon[1]}</dd></div>
        <div class="summary__row"><dt>${pName(0)}</dt><dd>${pAvg(0)} avg · ${g.stats[0].darts} darts</dd></div>
        <div class="summary__row"><dt>${pName(1)}</dt><dd>${pAvg(1)} avg · ${g.stats[1].darts} darts</dd></div>
        <div class="summary__row"><dt>High visit</dt><dd>${hi || "—"}</dd></div>
      </dl>`;
    }
    openSheet(`${wname} wins`, `
      ${summaryHtml}
      <p class="note">Saved to Recent results.</p>
      <button type="button" class="btn btn--primary btn--block" id="summary-done">Done</button>`);
    const sd = $("#summary-done"); if (sd) sd.addEventListener("click", closeSheet);
  }

  function finishSession(g) {
    const title = playTitle(g);
    let summaryHtml;
    if (g.practice === "target") {
      const rate = g.done ? Math.round((g.hits / g.done) * 100) : 0;
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · Target",
        label: `${targetName(g.target)} · ${g.darts} darts`, result: `${g.hits} hits`, stat: `${rate}%`,
        practiceId: g.id,
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Focus</dt><dd>${esc(targetName(g.target))}</dd></div>
          <div class="summary__row"><dt>Darts thrown</dt><dd>${g.done} / ${g.darts}</dd></div>
          <div class="summary__row"><dt>Hits</dt><dd>${g.hits}</dd></div>
          <div class="summary__row"><dt>Hit rate</dt><dd>${rate}%</dd></div>
          <div class="summary__row"><dt>Best streak</dt><dd>${g.best}</dd></div>
        </dl>`;
    } else if (g.practice === "checkout") {
      const cleared = g.remaining === 0;
      const routeTxt = g.current.length ? g.current.map((d) => d.label).join(" · ") : "—";
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · Checkout",
        label: `${g.score} · double out`,
        result: cleared ? "Cleared" : `Stopped · ${g.remaining} left`,
        stat: `${g.darts} darts`,
        practiceId: g.id,
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Checkout</dt><dd>${g.score}</dd></div>
          <div class="summary__row"><dt>Result</dt><dd>${cleared ? `Cleared in ${g.darts} darts` : `${g.remaining} left`}</dd></div>
          <div class="summary__row"><dt>Darts used</dt><dd>${g.darts}</dd></div>
          <div class="summary__row"><dt>Route</dt><dd>${esc(routeTxt)}</dd></div>
        </dl>`;
    } else if (g.practice === "x01") {
      const starting = g.starting_score || 301;
      const cleared = g.remaining === 0;
      const avg3 = Number(g.avg3) || 0;
      const avg1 = Number(g.avg1) || 0;
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · 301",
        practiceId: g.id,
        label: `${starting} · double out`,
        result: cleared ? "Checked out" : `Stopped · ${g.remaining} left`,
        stat: `${avg3.toFixed(1)} avg · ${g.darts || 0} darts`,
        x01: {
          starting,
          darts: g.darts || 0,
          visits: g.visits || 0,
          scored: g.scored || 0,
          busts: g.busts || 0,
          zero_visits: g.zero_visits || 0,
          avg3,
          avg1,
          cleared,
        },
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Result</dt><dd>${cleared ? `Checked out in ${g.darts || 0} darts` : `${g.remaining} left`}</dd></div>
          <div class="summary__row"><dt>Darts thrown</dt><dd>${g.darts || 0}</dd></div>
          <div class="summary__row"><dt>Visits</dt><dd>${g.visits || 0}</dd></div>
          <div class="summary__row"><dt>3-dart avg</dt><dd>${avg3.toFixed(1)}</dd></div>
          <div class="summary__row"><dt>1-dart avg</dt><dd>${avg1.toFixed(1)}</dd></div>
          <div class="summary__row"><dt>Busts</dt><dd>${g.busts || 0}</dd></div>
          <div class="summary__row"><dt>0-score visits</dt><dd>${g.zero_visits || 0}</dd></div>
        </dl>`;
    } else if (g.practice === "atw") {
      const visits = Number(g.visits) || 0;
      const bullRounds = Number(g.bull_rounds) || 0;
      const rate = g.darts ? Math.round((g.hits / g.darts) * 100) : 0;
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · ATW",
        practiceId: g.id,
        label: `${Number(g.marks_per) === 3 ? "3 marks" : "1 mark"} per number`,
        result: "Cleared",
        stat: `${g.darts} darts · ${visits} visits`,
        atw: {
          visits,
          darts: Number(g.darts) || 0,
          hits: Number(g.hits) || 0,
          bull_rounds: bullRounds,
        },
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Mode</dt><dd>${Number(g.marks_per) === 3 ? "3 marks per number" : "1 mark per number"}</dd></div>
          <div class="summary__row"><dt>Result</dt><dd>Board cleared</dd></div>
          <div class="summary__row"><dt>Darts thrown</dt><dd>${g.darts}</dd></div>
          <div class="summary__row"><dt>Visits</dt><dd>${visits}</dd></div>
          <div class="summary__row"><dt>Hit rate</dt><dd>${rate}% · ${g.hits} hits</dd></div>
          <div class="summary__row"><dt>Rounds at bull</dt><dd>${bullRounds}</dd></div>
        </dl>`;
    } else if (g.practice === "bobs27") {
      const rate = g.darts ? Math.round((g.hits / g.darts) * 100) : 0;
      const bits = bobsModeBits(g);
      const modeLabel = bits.length ? bits.join(" · ") : "standard run";
      const stations = g.stations || 21;
      const completed = g.finished && !g.eliminated;
      const resultTxt = g.eliminated ? `Eliminated · ${g.score} pts` : completed ? "Run complete" : "Ended early";
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · Bob's 27",
        practiceId: g.id,
        label: modeLabel,
        result: resultTxt,
        stat: `${rate}% · ${g.score} pts`,
        bob: {
          score: g.score || 0,
          hits: g.hits || 0,
          darts: g.darts || 0,
          eliminated: !!g.eliminated,
          doubles: g.per_double || {},
        },
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Modes</dt><dd>${esc(modeLabel)}</dd></div>
          <div class="summary__row"><dt>Result</dt><dd>${esc(resultTxt)}</dd></div>
          <div class="summary__row"><dt>Final score</dt><dd>${g.score || 0}</dd></div>
          <div class="summary__row"><dt>Stations</dt><dd>${g.progress || 0} / ${stations}</dd></div>
          <div class="summary__row"><dt>Accuracy</dt><dd>${rate}% · ${g.hits || 0} hits from ${g.darts || 0} darts</dd></div>
        </dl>`;
    } else {
      const visits = Number(g.visits) || 0;
      const marks = Number(g.marks_thrown) || 0;
      const mpr = Number(g.mpr) || 0;
      recent.unshift({
        when: "Just now", at: Date.now(), type: "Practice · Cricket",
        practiceId: g.id,
        label: "Clear the board",
        result: "Cleared",
        stat: `${g.darts} darts · ${visits} visits`,
        cricket: {
          darts: Number(g.darts) || 0,
          visits,
          marks,
          mpr,
        },
      });
      summaryHtml = `
        <dl class="summary">
          <div class="summary__row"><dt>Result</dt><dd>Board cleared</dd></div>
          <div class="summary__row"><dt>Darts thrown</dt><dd>${g.darts}</dd></div>
          <div class="summary__row"><dt>Visits</dt><dd>${visits}</dd></div>
          <div class="summary__row"><dt>MPR</dt><dd>${mpr.toFixed(2)} · ${marks} marks</dd></div>
        </dl>`;
    }
    active = active.filter((x) => x.id !== g.id);
    repo.activeGames.save(active);
    repo.recentResults.save(recent.slice(0, 40));
    goHomeAfterSheet = true;
    openSheet(title, `
      ${summaryHtml}
      <p class="note">Saved to Recent results.</p>
      <button type="button" class="btn btn--primary btn--block" id="summary-done">Done</button>`);
    const sd = $("#summary-done"); if (sd) sd.addEventListener("click", closeSheet);
  }

  /* ---------- view routing: #/results · #/stats · #/practice (hub) · #/play/<id> (play) · home ---------- */
  const routeFor = (v) => (v === "hub" ? "#/practice" : v === "stats" ? "#/stats" : v === "results" ? "#/results" : "");
  const viewEl = () => (view === "hub" ? $("#hub") : view === "stats" ? $("#stats") : view === "results" ? $("#results") : $("#main"));

  function syncNav() {
    const want = view === "hub" ? "practice" : view === "stats" ? "stats" : "play";
    $$("[data-nav]").forEach((el) => {
      const on = el.getAttribute("data-nav") === want;
      el.classList.toggle("is-active", on);
      if (on) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
  }

  function setView(next, { focus = false } = {}) {
    view = next;
    const vis = (sel, on) => { const el = $(sel); if (el) el.hidden = !on; };
    vis("#main", next === "home");
    vis("#hub", next === "hub");
    vis("#stats", next === "stats");
    vis("#results", next === "results");
    document.title = next === "hub" ? "Darts — Practice"
      : next === "stats" ? "Darts — Stats"
      : next === "results" ? "Darts — Results" : "Darts — Home";
    const skip = $(".skiplink");
    if (skip) skip.setAttribute("href", next === "hub" ? "#hub" : next === "stats" ? "#stats" : next === "results" ? "#results" : "#main");
    if (next === "home") renderHome();
    if (next === "hub") renderHub();
    if (next === "stats") { renderStats(); renderProfile(); }
    if (next === "results") renderResultsPage();
    syncNav();
    if (focus && booted) { const el = viewEl(); if (el) el.focus(); }
  }

  async function openPlay(id) {
    const entry = active.find((x) => x.id === id);
    if (entry && entry.kind === "practice") {
      playId = id;
      playMatch = null;
      playGameIndex = 0;
    } else {
      let m = null;
      try {
        const resp = await apiJSON(`/matches/${encodeURIComponent(id)}`);
        m = resp && resp.match;
      } catch { m = null; }
      /* the user may have navigated away while the state was fetching */
      if ((location.hash || "") !== `#/play/${id}`) return;
      if (!m) { backFromPlay(); toast("That match is no longer on the server."); return; }
      if (m.status !== "active") { backFromPlay(); toast("That match is already finished."); return; }
      playId = id;
      playMatch = m;
      playGameIndex = m.current_game_index || 0;
    }
    closeAiModal();
    aiPlay = null;
    playMult = 1;
    playMsg = "";
    document.body.classList.add("is-play");
    $("#play").hidden = false;
    $("[data-play-back]").setAttribute(
      "aria-label",
      view === "hub" ? "Back to practice" : view === "stats" ? "Back to stats" : "Back to home"
    );
    renderPlay();
    $("#play-title").focus();
    /* a leg can open with a bot on the throw */
    if (playMatch && currentIsBot(playMatch)) await handleMatchResponse(id, { match: playMatch });
  }

  function backFromPlay() {
    const back = routeFor(view);
    if ((location.hash || "") !== back) location.hash = back;
    else if (playId) closePlay();
  }

  function closePlay() {
    clearTimeout(aiTimer);
    clearInterval(aiTimer);
    closeAiModal();
    aiPlay = null;
    playId = null;
    playMatch = null;
    playGameIndex = 0;
    pendingVisitMsg = "";
    playMsg = "";
    goHomeAfterSheet = false;
    document.body.classList.remove("is-play");
    $("#play").hidden = true;
    renderHome();
    if (view === "hub") renderHub();
    if (view === "stats") { renderStats(); renderProfile(); }
    const el = viewEl();
    if (el) el.focus();
  }

  function route() {
    const hash = location.hash || "";
    const m = /^#\/play\/(.+)$/.exec(hash);
    if (m) {
      if (playId !== m[1]) openPlay(m[1]);
      return;
    }
    if (playId) closePlay();
    const want = hash === "#/practice" ? "hub"
      : hash === "#/stats" ? "stats"
      : hash === "#/results" ? "results"
      : (hash === "" || hash === "#" || hash === "#/") ? "home"
      : null;
    if (want && view !== want) setView(want, { focus: true });
  }

  /* ---------- footer version ---------- */
  /* The frontend image bakes the deployed version into version.json
     (frontend/Dockerfile, fed by build-push-darts.sh). Show it in the footer
     so it's easy to see which build is running when a new deploy lands.
     Stays "dev" when version.json is missing (plain static dev serving). */
  async function loadAppVersion() {
    const el = $("#app-version");
    if (!el) return;
    try {
      const res = await fetch("version.json", { cache: "no-store" });
      if (!res.ok) return;
      const type = res.headers.get("content-type") || "";
      if (!type.includes("application/json")) return; // SPA fallback served index.html
      const data = await res.json();
      if (data && typeof data.version === "string" && data.version) {
        const ver = `v${data.version}`;
        const builtAt = (typeof data.builtAt === "string" && data.builtAt && data.builtAt !== "unknown") ? data.builtAt : null;
        el.textContent = builtAt ? `${ver} · built ${builtAt}` : ver;
        el.title = builtAt ? `Deployed version/build time: ${ver}, built ${builtAt}` : "Deployed version";
      }
    } catch { /* offline or not deployed — keep the default */ }
  }

  /* ---------- wiring ---------- */
  async function init() {
    /* hydrate profiles and the active profile's data before any view renders */
    setAppLoading(true);
    try {
      await loadProfiles();
      await syncProfiles();
      profile = activeProfile() || profile;
      if (profile && profile.id) {
        repo = createRepositoryFor(profile.id);
        await hydrate();
      }
    } catch {}
    setAppLoading(false);

    /* routing first — navigation must survive any later wiring failure */
    window.addEventListener("hashchange", route);
    route();

    /* delegated nav: works even when hashchange never fires (mixed/cached assets) */
    document.addEventListener("click", (e) => {
      const nav = e.target.closest("a[data-nav]");
      if (!nav) return;
      e.preventDefault();
      const href = nav.getAttribute("href") || "";
      if ((location.hash || "") !== href) location.hash = href;
      route();
    });

    /* header date */
    const d = new Date();
    $("#hero-date").textContent = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

    /* profile identity */
    applyProfileChrome();
    const pfChip = $("#pf-chip");
    if (pfChip) pfChip.addEventListener("click", openProfileSwitcher);
    const pfSwitch = $("#pf-switch");
    if (pfSwitch) pfSwitch.addEventListener("click", openProfileSwitcher);
    const pfEdit = $("#pf-edit");
    if (pfEdit) pfEdit.addEventListener("click", openRenameProfile);
    /* stats page: tabs + side nav */
    const statsRoot = $("#stats");
    if (statsRoot) {
      statsRoot.addEventListener("click", (e) => {
        const modeBtn = e.target.closest("[data-stats-mode]");
        if (modeBtn) {
          const t = modeBtn.dataset.statsTab;
          const m = modeBtn.dataset.statsMode;
          if (t && m && Object.prototype.hasOwnProperty.call(statsState.mode, t)) {
            statsState.mode[t] = m;
            renderStatsSection(t);
          }
          return;
        }
        const tab = e.target.closest("[data-stats-tab]");
        if (tab) { setStatsTab(tab.dataset.statsTab); }
      });
    }

    /* mode toggle */
    bindSegGroup($("[data-mode]").parentElement, "data-mode", (val) => {
      state.mode = val;
      $$("[data-pane]").forEach((p) => { p.hidden = p.getAttribute("data-pane") !== val; });
    }, "match");

    /* game type */
    bindSegGroup($('[data-game]').parentElement, "data-game", (val) => {
      state.game = val;
      $$('[data-when]').forEach((f) => { f.hidden = f.getAttribute("data-when") !== val; });
    }, "01");

    /* starting score */
    bindSegGroup($('[data-score]').parentElement, "data-score", (val) => { state.score = Number(val); }, "501");

    /* around the world: marks per target */
    if ($('[data-atwmarks]')) {
      bindSegGroup($('[data-atwmarks]').parentElement, "data-atwmarks", (val) => { state.atwMarks = Number(val); }, "1");
    }

    /* match length */
    bindSegGroup($('[data-len]').parentElement, "data-len", (val) => { state.len = Number(val); }, "1");

    /* practice mode */
    bindSegGroup($('[data-practice]').parentElement, "data-practice", (val) => {
      state.practice = val;
      $$('[data-pwhen]').forEach((f) => { f.hidden = f.getAttribute("data-pwhen") !== val; });
    }, "target");

    if ($('[data-darts]')) {
      bindSegGroup($('[data-darts]').parentElement, "data-darts", (val) => { state.darts = Number(val); }, "21");
    }

    if ($('[data-patwmarks]')) {
      bindSegGroup($('[data-patwmarks]').parentElement, "data-patwmarks", (val) => { state.pAtwMarks = Number(val); }, "1");
    }

    /* Bob's 27 option rules (home practice pane + hub quick start) */
    bindToggleGroup("data-pbobs", state.pBobs);
    bindToggleGroup("data-hubbobs", hubBobs);

    /* hamburger-free: slot interactions via delegation */
    const slotsEl = $("#slots");
    if (slotsEl) slotsEl.addEventListener("click", (e) => {
      const src = e.target.closest("[data-src]");
      if (src) {
        const i = Number(src.getAttribute("data-slot"));
        state.slots[i].source = src.getAttribute("data-src");
        state.firstThrower = Math.min(state.firstThrower, 1);
        renderSlots(); renderFirstThrower();
        return;
      }
      const pick = e.target.closest("[data-pick]");
      if (pick) {
        const i = Number(pick.getAttribute("data-slot"));
        state.slots[i].playerId = pick.getAttribute("data-pick");
        renderSlots(); renderFirstThrower();
        return;
      }
      const diff = e.target.closest("[data-diff]");
      if (diff) {
        const i = Number(diff.getAttribute("data-slot"));
        state.slots[i].difficulty = diff.getAttribute("data-diff");
        renderSlots(); renderFirstThrower();
        return;
      }
      const add = e.target.closest("[data-add]");
      if (add) { openNewPlayer(Number(add.getAttribute("data-slot"))); return; }
    });

    $("#firstthrow").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-first]");
      if (!btn) return;
      state.firstThrower = Number(btn.getAttribute("data-first"));
      renderFirstThrower();
    });

    $("#start-match").addEventListener("click", startMatch);
    $("#start-practice").addEventListener("click", startPractice);

    const resultsBack = $("#results-back");
    if (resultsBack) resultsBack.addEventListener("click", () => { location.hash = ""; });

    const onResultRowActivate = (e) => {
      const row = e.target.closest("tr[data-result-idx]");
      if (!row) return;
      if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
      if (e.type === "keydown") e.preventDefault();
      const idx = Number(row.getAttribute("data-result-idx"));
      if (Number.isFinite(idx)) openResultDetail(idx);
    };
    document.addEventListener("click", onResultRowActivate);
    document.addEventListener("keydown", onResultRowActivate);

    /* practice hub quick start (guarded — hub markup may be absent) */
    if ($("[data-hubmode]")) {
      bindSegGroup($("[data-hubmode]").parentElement, "data-hubmode", (val) => {
        hubMode = val;
        $$("[data-hubpane]").forEach((p) => { p.hidden = p.getAttribute("data-hubpane") !== val; });
      }, "target");

      bindSegGroup($("[data-hubdarts]").parentElement, "data-hubdarts", (val) => { hubDarts = Number(val); }, "21");

      if ($("[data-hubatwmarks]")) {
        bindSegGroup($("[data-hubatwmarks]").parentElement, "data-hubatwmarks", (val) => { hubAtwMarks = Number(val); }, "1");
      }

      $("#hub-random-target").addEventListener("click", () => {
        const sel = $("#hub-target-select");
        sel.selectedIndex = Math.floor(Math.random() * sel.options.length);
        toast(`Focus: ${targetName(sel.value)}`);
      });
      $("#hub-random-checkout").addEventListener("click", () => {
        const sel = $("#hub-checkout-select");
        sel.selectedIndex = Math.floor(Math.random() * sel.options.length);
        toast(`Checkout: ${sel.value}`);
      });
      $("#hub-start-target").addEventListener("click", startHubPractice);
      $("#hub-start-checkout").addEventListener("click", startHubPractice);
      $("#hub-start-x01").addEventListener("click", startHubPractice);
      $("#hub-start-atw").addEventListener("click", startHubPractice);
      $("#hub-start-cricket").addEventListener("click", startHubPractice);
      $("#hub-start-bobs27").addEventListener("click", startHubPractice);
    }

    $("#random-target").addEventListener("click", () => {
      const sel = $("#target-select");
      sel.selectedIndex = Math.floor(Math.random() * sel.options.length);
      toast(`Focus: ${targetName(sel.value)}`);
    });
    $("#random-checkout").addEventListener("click", () => {
      const sel = $("#checkout-select");
      sel.selectedIndex = Math.floor(Math.random() * sel.options.length);
      toast(`Checkout: ${sel.value}`);
    });

    /* active list actions (home + hub share the markup) */
    const onListClick = async (e) => {
      const res = e.target.closest("[data-resume]");
      if (res) { openResume(res.getAttribute("data-resume")); return; }
      const disc = e.target.closest("[data-discard]");
      if (disc) {
        const id = disc.getAttribute("data-discard");
        if (disc.dataset.confirm === "1") {
          if (matchList.some((m) => m.id === id)) {
            try {
              await apiJSON(`/matches/${encodeURIComponent(id)}`, { method: "DELETE" });
              await refreshMatches();
            } catch { toast("That match could not be discarded."); }
          } else {
            active = active.filter((g) => g.id !== id);
            repo.activeGames.save(active);
          }
          renderActive();
          renderHubActive();
          toast("Game discarded.");
        } else {
          disc.dataset.confirm = "1";
          disc.classList.add("is-confirm");
          disc.setAttribute("aria-label", "Confirm discard");
          disc.textContent = "Sure?";
          setTimeout(() => { renderActive(); renderHubActive(); }, 3000);
        }
      }
    };
    if ($("#active-list")) $("#active-list").addEventListener("click", onListClick);
    if ($("#hub-active-list")) $("#hub-active-list").addEventListener("click", onListClick);

    /* sheet + scrim */
    $("#sheet-close").addEventListener("click", closeSheet);
    $("#scrim").addEventListener("click", closeSheet);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("#sheet").hidden) closeSheet();
      else closeAiModal();
    });

    /* play view */
    $("#play-head").addEventListener("click", (e) => {
      if (e.target.closest("[data-play-back]")) {
        backFromPlay();
        return;
      }
      if (e.target.closest("[data-play-finish]")) {
        const g = currentPlay();
        if (!g || g.kind === "match") return;
        finishSession(g);
      }
    });
    $("#play-body").addEventListener("click", (e) => {
      const g = currentPlay();
      if (!g) return;
      const isMatch = g.kind === "match";

      const undoBtn = e.target.closest("[data-undo]");
      if (undoBtn) {
        playMsg = "";
        if (isMatch) undoMatchThrow();
        else undoPracticeThrow(g.entry);
        return;
      }
      const endTurnBtn = e.target.closest("[data-end-turn]");
      if (endTurnBtn) {
        if (isMatch) {
          const m = playMatch;
          if (m) {
            pendingVisitMsg = visitSummaryOf(m);
            playMsg = pendingVisitMsg;
            renderPlay();
            endMatchTurn();
          }
        } else if (g.practice === "x01") {
          playMsg = "";
          endPracticeTurn(g.entry);
        }
        return;
      }

      /* matches: only a human mid-visit may throw */
      if (isMatch) {
        const st = (playMatch || {}).current_game_state || {};
        const p = (st.players || [])[st.current_player || 0];
        if ((p && ((p.turn_darts || []).length >= 3 || p.busted)) || aiPlay) return;
      } else if (g.practice === "x01") {
        const s = g.entry.state || {};
        const visit = s.visit || [];
        const busted = visit.includes("BUST");
        if (busted || visit.length >= 3) return;
      }
      const submit = (segment) => {
        playMsg = "";
        if (isMatch) throwMatchSegment(segment);
        else if (g.practice === "checkout") checkoutThrow(g.entry, segment);
        else if (g.practice === "atw" || g.practice === "cricket" || g.practice === "x01") drillThrow(g.entry, { segment });
      };

      const cri = e.target.closest("[data-cri]");
      if (cri) {
        if (cri.disabled) return;
        const k = cri.dataset.cri === "B" ? "b" : parseInt(cri.dataset.cri);
        const m = parseInt(cri.dataset.m || "1");
        submit(k === "b" ? (m === 2 ? "50" : "25")
          : (m === 3 ? `T${k}` : (m === 2 ? `D${k}` : String(k))));
        return;
      }
      const t = e.target.closest("[data-t]");
      if (t) {
        playMsg = "";
        drillThrow(g.entry, { hit: t.getAttribute("data-t") === "hit" });
        return;
      }
      const mult = e.target.closest("[data-mult]");
      if (mult) {
        playMult = Number(mult.getAttribute("data-mult"));
        $$("#play-body [data-mult]").forEach((b) => {
          const on = b === mult;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-pressed", String(on));
        });
        const pad = $("#play-body .pad[data-mult-mode]");
        if (pad) pad.setAttribute("data-mult-mode", String(playMult));
        return;
      }
      if (e.target.closest("[data-miss]")) {
        if (playMult !== 1) {
          playMult = 1;
          $$("#play-body [data-mult]").forEach((b) => {
            const on = Number(b.getAttribute("data-mult")) === 1;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", String(on));
          });
          const pad = $("#play-body .pad[data-mult-mode]");
          if (pad) pad.setAttribute("data-mult-mode", "1");
        }
        submit("0");
        return;
      }
      const fixed = e.target.closest("[data-fixed]");
      if (fixed) {
        if (playMult !== 1) {
          playMult = 1;
          $$("#play-body [data-mult]").forEach((b) => {
            const on = Number(b.getAttribute("data-mult")) === 1;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", String(on));
          });
          const pad = $("#play-body .pad[data-mult-mode]");
          if (pad) pad.setAttribute("data-mult-mode", "1");
        }
        submit(fixed.getAttribute("data-fixed") === "25" ? "25" : "50");
        return;
      }
      const atwBtn = e.target.closest("[data-atw]");
      if (atwBtn) {
        const kind = atwBtn.getAttribute("data-atw");
        /* the station is fixed in ATW: derive the segment from the target */
        const st = isMatch ? (g.progress[g.turn] || 0) : (g.progress || 0);
        const segment = st >= 20 ? "25"
          : kind === "double" ? `D${st + 1}`
            : kind === "triple" ? `T${st + 1}`
              : String(st + 1);
        submit(segment);
        return;
      }
      const num = e.target.closest("[data-pad]");
      if (num) {
        const n = Number(num.getAttribute("data-pad"));
        const mult = playMult;
        if (mult !== 1) {
          playMult = 1;
          $$("#play-body [data-mult]").forEach((b) => {
            const on = Number(b.getAttribute("data-mult")) === 1;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", String(on));
          });
          const pad = $("#play-body .pad[data-mult-mode]");
          if (pad) pad.setAttribute("data-mult-mode", "1");
        }
        submit(mult === 1 ? String(n) : mult === 2 ? `D${n}` : `T${n}`);
      }
    });

    /* placeholder destinations */
    document.addEventListener("click", (e) => {
      const soon = e.target.closest("[data-soon]");
      if (!soon) return;
      e.preventDefault();
      toast(`${soon.getAttribute("data-soon")} is coming in a later page build.`);
    });

    renderSlots();
    renderFirstThrower();
    renderHome();
    booted = true;
    hydrateOpponents();
    loadAppVersion();
    startUpdateWatch();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
