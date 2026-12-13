/**
 * Learning4Kids
 */

import {
  LIVE_LIMITS,
  LIVE_PERIODS,
  LIVE_PERIOD_LABELS,
  LIVE_STORAGE_VERSION,
  liveDraftKey,
  livePreferencesKey,
  elapsedLiveTime,
  formatLiveTime,
  toggleLiveTimer,
  pauseLiveTimer,
  addLiveSkill,
  addLiveFavourites,
  removeEmptyLiveSkill,
  recordLiveAction,
  addLiveNote,
  markLiveMoment,
  setLiveObservationNotes,
  setLivePeriod,
  getLastLiveAction,
  undoLiveAction,
  removeLiveAnnotation,
  liveSkillStatistics,
  livePeriodStatistics,
  liveSessionSummary,
  liveObservationsForSave,
  validateLiveSession,
  serializeLiveDraft,
  restoreLiveDraft,
  createLiveFinishRequest,
} from "/shared/live.js";

import {
  isValidSessionId,
  isValidRequestId,
  sessionDraftKey,
} from "/shared/session.js";

import {
  getSkillById,
  getSkillLevels,
  getSkillDisplayName,
  searchSkills,
} from "/shared/skills.js";

import {
  formatPercentage,
  roundNumber,
} from "/shared/scoring.js";

import {
  hasObservation,
} from "/shared/observation.js";

import {
  sessionApi,
} from "/session-api.js";

import {
  liveApi,
} from "/live-api.js";

/* ---------- DOM helpers ---------- */

const $ = (id) => document.getElementById(id);

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]
  );

const rich = (value) =>
  esc(value).replace(
    /\*\*(.+?)\*\*/g,
    "<b>$1</b>"
  );

const number = (value) =>
  Number.isFinite(value)
    ? String(roundNumber(value, 2))
    : "–";

function skillLabel(id) {
  return getSkillDisplayName(
    id,
    { includeSection: true }
  );
}

function metric(label, value, highlight = false) {
  return `
    <div class="metric${highlight ? " highlight" : ""}">
      <span>${esc(label)}</span>
      <strong>${esc(value)}</strong>
    </div>
  `;
}

function showMessage(kind, text, scroll = false) {
  $("message").className = `message ${kind}`;

  $("message").textContent = text;

  $("message").hidden = false;

  if (scroll) {
    window.scrollTo({
      top: 0,
      behavior: "instant",
    });
  }
}

function clearMessage() {
  $("message").hidden = true;

  $("message").textContent = "";
}

function reportError(error) {
  showMessage(
    "error",
    error?.message || "The operation failed.",
    true
  );
}

/* ---------- State ---------- */

let live = null;

let pending = null;

let conflict = false;

let conflictReason = "";

let busy = false;

let reviewing = false;

let storageFailed = false;

let storageBlocked = false;

let storedSnapshot = null;

let ordinaryDraftSnapshot = null;

let editingSkillId = null;

let completedSessionId = null;

let savedTimeline = [];

let liveTimelineLimit = 100;

let reviewTimelineLimit = 100;

let savedTimelineLimit = 100;

let currentView = "selection";

let verification = "unchecked";

let statusText = "";

const DRAFT_PREFIX =
  `learning4kids:live:v${LIVE_STORAGE_VERSION}:`;

const MAX_REQUEST_BYTES = 8_000_000;

/* ---------- Browser storage ---------- */

function warnStorage(message) {
  storageFailed = true;

  $("storageWarning").hidden = false;

  $("storageWarning").textContent = message;

  updateStatus();
}

function readPreference() {
  try {
    const value = JSON.parse(
      localStorage.getItem(livePreferencesKey()) ||
      "{}"
    );

    return {
      vibration: value?.vibration === true,
      compact: value?.compact !== false,
    };
  } catch {
    return {
      vibration: false,
      compact: true,
    };
  }
}

const preferences = readPreference();

function savePreferences() {
  try {
    localStorage.setItem(
      livePreferencesKey(),
      JSON.stringify(preferences)
    );
  } catch {
    showMessage(
      "warning",
      "Display preferences could not be stored."
    );
  }
}

function applyPreferences() {
  document.body.classList.toggle(
    "compact",
    preferences.compact
  );

  $("compact").checked = preferences.compact;

  $("vibration").checked = preferences.vibration;

  $("vibration").disabled =
    typeof navigator.vibrate !== "function";
}

function favourites() {
  try {
    const ids = JSON.parse(
      localStorage.getItem("guideFavourites") ||
      "[]"
    );

    if (!Array.isArray(ids)) {
      return [];
    }

    return [
      ...new Set(
        ids.filter(
          (id) => getSkillById(id)?.id === id
        )
      ),
    ];
  } catch {
    return [];
  }
}

function vibrate(duration = 30) {
  if (
    preferences.vibration &&
    typeof navigator.vibrate === "function"
  ) {
    try {
      navigator.vibrate(duration);
    } catch {
      // Vibration is optional.
    }
  }
}

function readLocal(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    storageBlocked = true;

    warnStorage(
      "Browser storage is unavailable. Live recording is disabled to protect your observations."
    );

    throw new Error(
      "Enable browser storage before using live mode."
    );
  }
}

function decodeDraft(raw, sessionId) {
  const record = JSON.parse(raw);

  if (
    !record ||
    typeof record !== "object" ||
    record.version !== LIVE_STORAGE_VERSION
  ) {
    throw new Error("Unsupported live draft format.");
  }

  const state = restoreLiveDraft(
    JSON.stringify(record.live),
    sessionId
  );

  if (state.status !== "active") {
    throw new Error("Invalid live draft status.");
  }

  if (record.pending != null) {
    const request = record.pending;

    if (
      !isValidRequestId(request.requestId) ||
      request.sessionId !== state.sessionId ||
      request.expectedRevision !== state.baseRevision ||
      request.live?.timer?.running !== false ||
      JSON.stringify(request.live) !==
        JSON.stringify(state)
    ) {
      throw new Error(
        "The pending live request does not match its draft."
      );
    }
  }

  return {
    live: state,
    pending: record.pending ?? null,
  };
}

function encodeDraft() {
  validateLiveSession(live);

  return JSON.stringify({
    version: LIVE_STORAGE_VERSION,
    live,
    pending,
  });
}

function setConflict(reason) {
  conflict = true;

  conflictReason = reason;

  verification = "conflict";

  $("conflictReason").textContent = reason;

  updateControls();

  showMessage(
    "warning",
    reason,
    true
  );
}

function persist() {
  if (!live || conflict || storageBlocked) {
    return false;
  }

  try {
    const key = liveDraftKey(live.sessionId);

    const current = localStorage.getItem(key);

    if (current !== storedSnapshot) {
      setConflict(
        "The live draft changed in another browser tab. Your current observations have not overwritten it."
      );

      return false;
    }

    const serialized = encodeDraft();

    localStorage.setItem(key, serialized);

    storedSnapshot = serialized;

    storageFailed = false;

    $("storageWarning").hidden = true;

    updateStatus();

    return true;
  } catch (error) {
    warnStorage(
      "The latest changes could not be saved on this device. Keep this page open and download your draft. " +
      error.message
    );

    return false;
  }
}

function inspectOrdinaryDraft(sessionId) {
  const key = sessionDraftKey(sessionId);

  const raw = readLocal(key);

  if (raw === null) {
    return {
      raw: null,
      selected: [],
      revision: null,
    };
  }

  let record;

  try {
    record = JSON.parse(raw);
  } catch {
    throw new Error(
      "The normal session draft cannot be read. Resolve it in Sessions before entering live mode."
    );
  }

  if (
    !record?.draft ||
    record.draft.sessionId !== sessionId ||
    !Array.isArray(record.draft.selectedSkillIds) ||
    !Number.isSafeInteger(record.draft.baseRevision)
  ) {
    throw new Error(
      "The normal session draft has an invalid format. It has not been overwritten."
    );
  }

  if (
    record.pending ||
    record.dirty !== false ||
    record.draft.deletedObservationIds?.length
  ) {
    throw new Error(
      "This session has unsaved changes or a pending save in Sessions. Save or resolve those changes first."
    );
  }

  return {
    raw,
    revision: record.draft.baseRevision,
    selected: record.draft.selectedSkillIds.filter(
      (id) => getSkillById(id)?.id === id
    ),
  };
}

function verifyOrdinaryDraft() {
  const actual = readLocal(
    sessionDraftKey(live.sessionId)
  );

  if (actual !== ordinaryDraftSnapshot) {
    setConflict(
      "The normal session draft changed while live mode was open. Resolve the changes before finishing."
    );

    return false;
  }

  return true;
}

function clearConfirmedDraft(sessionId) {
  try {
    const key = liveDraftKey(sessionId);

    if (localStorage.getItem(key) === storedSnapshot) {
      localStorage.removeItem(key);
    }

    const ordinaryKey = sessionDraftKey(sessionId);

    if (
      ordinaryDraftSnapshot !== null &&
      localStorage.getItem(ordinaryKey) ===
        ordinaryDraftSnapshot
    ) {
      const record = JSON.parse(
        ordinaryDraftSnapshot
      );

      if (
        record.dirty === false &&
        !record.pending &&
        record.draft.sessionId === sessionId &&
        record.draft.baseRevision === live.baseRevision
      ) {
        localStorage.removeItem(ordinaryKey);
      }
    }
  } catch {
    warnStorage(
      "Google Sheets confirmed the save, but a local draft could not be removed. Do not create a new save."
    );
  }
}

function downloadText(filename, text) {
  const blob = new Blob(
    [text],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;

  link.download = filename;

  document.body.appendChild(link);

  link.click();

  link.remove();

  setTimeout(
    () => URL.revokeObjectURL(url),
    1000
  );
}

function downloadDraft() {
  if (!live) {
    return;
  }

  downloadText(
    `${live.sessionId}-live-draft.json`,
    JSON.stringify(
      {
        version: LIVE_STORAGE_VERSION,
        live,
        pending,
      },
      null,
      2
    )
  );
}

/* ---------- Views ---------- */

function showView(view) {
  currentView = view;

  $("selectionView").hidden = view !== "selection";

  $("liveView").hidden = view !== "live";

  $("savedView").hidden = view !== "saved";

  $("successView").hidden = view !== "success";
}

function editable() {
  return Boolean(
    live &&
    currentView === "live" &&
    live.status === "active" &&
    !busy &&
    !pending &&
    !conflict &&
    !storageBlocked &&
    !reviewing
  );
}

async function run(operation, message = "Loading…") {
  if (busy) {
    return;
  }

  busy = true;

  clearMessage();

  $("loading").textContent = message;

  $("loading").hidden = false;

  updateControls();

  try {
    await operation();
  } catch (error) {
    reportError(error);
  } finally {
    busy = false;

    $("loading").hidden = true;

    updateControls();
  }
}

function navigateToLive(id) {
  if (!isValidSessionId(id) || busy) {
    return;
  }

  location.href =
    `/live?sessionId=${encodeURIComponent(id)}`;
}

function navigateToTimeline(id) {
  if (!isValidSessionId(id) || busy) {
    return;
  }

  location.href =
    `/live?timeline=${encodeURIComponent(id)}`;
}

/* ---------- Session selection ---------- */

function renderLocalDrafts() {
  const records = [];

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);

      if (!key?.startsWith(DRAFT_PREFIX)) {
        continue;
      }

      const id = key.slice(DRAFT_PREFIX.length);

      if (!isValidSessionId(id)) {
        continue;
      }

      const raw = localStorage.getItem(key);

      try {
        const record = decodeDraft(raw, id);

        records.push({
          id,
          live: record.live,
          pending: Boolean(record.pending),
          invalid: false,
        });
      } catch {
        records.push({
          id,
          invalid: true,
        });
      }
    }
  } catch {
    warnStorage(
      "Local live drafts could not be inspected."
    );
  }

  records.sort(
    (a, b) =>
      String(b.live?.updatedAt || "")
        .localeCompare(
          String(a.live?.updatedAt || "")
        )
  );

  $("localDraftSection").hidden =
    records.length === 0;

  $("localDraftList").innerHTML =
    records.map((record) => {
      if (record.invalid) {
        return `
          <section class="card recovery">

            <h3>Unreadable local draft</h3>

            <p>${esc(record.id)}</p>

            <button
              type="button"
              data-backup="${esc(record.id)}"
            >
              Download original draft
            </button>

          </section>
        `;
      }

      const state = record.live;

      const info = state.information;

      return `
        <section class="card session-card local">

          <h3>
            ${esc(info.title || info.type)}
          </h3>

          <div class="session-meta">
            ${esc(info.date)}
            · ${state.selectedSkillIds.length} skills
            · ${state.events.length} events
            · ${esc(formatLiveTime(elapsedLiveTime(state)))}
          </div>

          <div class="session-meta">
            ${record.pending
              ? "⚠ Save confirmation pending"
              : "Draft stored on this device"}
          </div>

          <button
            type="button"
            class="primary"
            data-live="${esc(record.id)}"
          >
            ${record.pending
              ? "Recover pending save"
              : "Resume live draft"}
          </button>

        </section>
      `;
    }).join("");
}

function sessionCard(item) {
  const active = item.status === "active";

  return `
    <section class="card session-card ${active ? "" : "finished"}">

      <h3>
        ${esc(item.title || item.type)}
      </h3>

      <div class="session-meta">

        ${esc([
          item.date,
          item.type,
          item.opponent,
          item.opponentLevel
            ? `Level ${item.opponentLevel}`
            : "",
          item.position,
        ].filter(Boolean).join(" · "))}

      </div>

      <div class="session-meta">

        ${item.totalObservations} observations
        · ${item.totalActions} actions
        · ${esc(item.sessionId.slice(-8))}

      </div>

      <button
        type="button"
        class="primary"
        ${active
          ? `data-live="${esc(item.sessionId)}"`
          : `data-timeline="${esc(item.sessionId)}"`}
      >
        ${active
          ? "▶ Open live observation"
          : "View saved timeline"}
      </button>

    </section>
  `;
}

async function loadSessions() {
  showView("selection");

  renderLocalDrafts();

  await run(async () => {
    const result = await sessionApi.list();

    const active = result.sessions.filter(
      (item) => item.status === "active"
    );

    const finished = result.sessions.filter(
      (item) => item.status === "finished"
    );

    $("activeList").innerHTML =
      active.length
        ? active.map(sessionCard).join("")
        : `
          <div class="card empty">
            No active sessions.
            Create a session in Sessions first.
          </div>
        `;

    $("finishedList").innerHTML =
      finished.length
        ? finished.map(sessionCard).join("")
        : `
          <p class="muted-text">
            No finished sessions.
          </p>
        `;
  }, "Loading sessions…");
}

/* ---------- Open and recover ---------- */

async function openLive(sessionId) {
  if (!isValidSessionId(sessionId)) {
    throw new Error("Invalid session ID.");
  }

  const key = liveDraftKey(sessionId);

  const raw = readLocal(key);

  storedSnapshot = raw;

  if (raw !== null) {
    let restored;

    try {
      restored = decodeDraft(raw, sessionId);
    } catch (error) {
      storageBlocked = true;

      showView("selection");

      renderLocalDrafts();

      throw new Error(
        "The existing live draft is unreadable. It has not been overwritten. Download the original draft from the Live page. " +
        error.message
      );
    }

    live = restored.live;

    pending = restored.pending;

    reviewing = Boolean(pending);

    showView("live");

    renderLive();

    /*
     * A pending request may already have finished
     * the server session. Never replace it by opening
     * a new live state.
     */

    if (pending) {
      try {
        ordinaryDraftSnapshot =
          inspectOrdinaryDraft(sessionId).raw;
      } catch {
        ordinaryDraftSnapshot = null;
      }

      showMessage(
        "warning",
        "A previous finish request was not confirmed. Retry the original save.",
        true
      );

      return;
    }

    let ordinary;

    try {
      ordinary = inspectOrdinaryDraft(sessionId);

      ordinaryDraftSnapshot = ordinary.raw;

      if (
        ordinary.revision !== null &&
        ordinary.revision !== live.baseRevision
      ) {
        setConflict(
          "The normal session draft uses a different revision."
        );

        return;
      }
    } catch (error) {
      setConflict(error.message);

      return;
    }

    try {
      await checkCompatibility();

      if (!conflict) {
        showMessage(
          "success",
          "✓ Your live draft was restored."
        );
      }
    } catch (error) {
      if (
        error.status === 0 ||
        error.status >= 500
      ) {
        verification = "unchecked";

        showMessage(
          "warning",
          "Draft restored locally. The saved revision could not be checked. You can continue recording, but finishing requires a connection."
        );
      } else {
        setConflict(
          `Draft verification failed: ${error.message}`
        );
      }
    }

    return;
  }

  const ordinary = inspectOrdinaryDraft(sessionId);

  ordinaryDraftSnapshot = ordinary.raw;

  const result = await liveApi.open(sessionId);

  if (
    ordinary.revision !== null &&
    ordinary.revision !== result.live.baseRevision
  ) {
    throw new Error(
      "A normal session draft has a different revision. Resolve it in Sessions first."
    );
  }

  live = result.live;

  pending = null;

  reviewing = false;

  verification = "verified";

  /*
   * Preserve empty skills previously selected in
   * the normal session interface.
   */

  for (const id of ordinary.selected) {
    addLiveSkill(live, id);
  }

  showView("live");

  renderLive();

  if (!persist()) {
    if (!conflict) {
      storageBlocked = true;
    }

    updateControls();

    return;
  }

  if (result.previousEventCount > 0) {
    showMessage(
      "warning",
      `This reopened session already contains ${result.previousEventCount} saved events. The new live timer starts at zero.`
    );
  } else {
    showMessage(
      "success",
      "Live session ready. Select skills and start the timer."
    );
  }
}

async function checkCompatibility() {
  if (!live || pending || conflict) {
    return;
  }

  const checked = JSON.parse(
    serializeLiveDraft(live)
  );

  const result = await liveApi.check(checked);

  if (!result.compatible) {
    setConflict(
      result.reason ||
      "The saved session has changed."
    );

    return;
  }

  verification = "verified";

  updateStatus();
}

/* ---------- Status and timer ---------- */

function updateStatus() {
  const online = navigator.onLine;

  $("connectionStatus").className =
    online ? "online" : "offline";

  $("connectionStatus").textContent =
    online ? "● Online" : "● Offline";

  if (!live) {
    return;
  }

  const element = $("draftStatus");

  if (conflict) {
    element.className = "error";

    element.textContent = "⚠ Conflict";
  } else if (storageFailed || storageBlocked) {
    element.className = "error";

    element.textContent = "⚠ Storage warning";
  } else if (pending) {
    element.className = "unsaved";

    element.textContent = "Save pending";
  } else if (busy) {
    element.className = "unsaved";

    element.textContent = "Working…";
  } else if (verification === "unchecked") {
    element.className = "unsaved";

    element.textContent = "Local draft · unchecked";
  } else {
    element.className = "stored";

    element.textContent = "Draft on device ✓";
  }
}

function updateTimer() {
  if (!live || currentView !== "live") {
    return;
  }

  const elapsed = elapsedLiveTime(live);

  $("timer").textContent = formatLiveTime(elapsed);

  $("timer").classList.toggle(
    "running",
    live.timer.running
  );

  if (
    live.timer.running &&
    elapsed >= LIVE_LIMITS.durationMs &&
    editable()
  ) {
    pauseLiveTimer(live);

    persist();

    updateControls();

    showMessage(
      "warning",
      "Maximum live session duration reached.",
      true
    );
  }
}

function renderHeading() {
  const info = live.information;

  $("liveTitle").textContent =
    info.title || info.type;

  $("liveInformation").textContent = [
    info.date,
    info.type,
    info.opponent,
    info.opponentLevel
      ? `Level ${info.opponentLevel}`
      : "",
    info.position,
  ].filter(Boolean).join(" · ");

  $("period").value = live.period;

  updateTimer();

  updateStatus();
}

function updateLastAction() {
  if (statusText) {
    $("lastAction").textContent = statusText;

    return;
  }

  const event = live.events.at(-1);

  if (!event) {
    $("lastAction").textContent =
      "No live actions recorded.";

    return;
  }

  const name = event.skillId
    ? skillLabel(event.skillId)
    : "";

  const labels = {
    action: `${name} · ${event.points} points`,
    note: `Note ${name}`,
    moment: "★ Important moment",
    period: LIVE_PERIOD_LABELS[event.period],
  };

  $("lastAction").textContent =
    `${formatLiveTime(event.elapsedMs)} · ${labels[event.type]}`;
}

/* ---------- Controls ---------- */

function updateControls() {
  $("refreshBtn").disabled = busy;

  document.querySelectorAll(
    "#selectionView button"
  ).forEach((button) => {
    button.disabled = busy;
  });

  if (!live) {
    return;
  }

  const locked = !editable();

  $("timerBtn").disabled = locked;

  $("period").disabled = locked;

  $("timerBtn").classList.toggle(
    "running",
    live.timer.running
  );

  $("timerBtn").textContent =
    live.timer.running
      ? "Ⅱ Pause"
      : live.timer.elapsedMs > 0
        ? "▶ Resume"
        : "▶ Start";

  $("pendingPanel").hidden = !pending;

  $("conflictPanel").hidden = !conflict;

  $("conflictReason").textContent =
    conflictReason;

  $("retryBtn").disabled =
    busy || conflict || !navigator.onLine;

  $("pendingTimelineBtn").disabled =
    busy || !navigator.onLine;

  $("discardBtn").disabled = busy;

  $("checkBtn").disabled =
    busy ||
    conflict ||
    Boolean(pending) ||
    !navigator.onLine;

  $("downloadBtn").disabled = busy;

  $("savedTimelineBtn").disabled = busy;

  $("recordView").hidden = reviewing;

  $("reviewView").hidden = !reviewing;

  $("recordActions").hidden = reviewing;

  $("reviewBtn").hidden = reviewing;

  $("reviewActions").hidden = !reviewing;

  $("liveActions").hidden =
    Boolean(pending) || conflict || storageBlocked;

  $("undoBtn").disabled =
    locked || !getLastLiveAction(live);

  $("noteBtn").disabled = locked;

  $("momentBtn").disabled = locked;

  $("addBtn").disabled = locked;

  $("emptyAddBtn").disabled = locked;

  $("reviewBtn").disabled = locked;

  $("backBtn").disabled =
    busy || conflict || Boolean(pending);

  $("finishBtn").disabled =
    busy ||
    conflict ||
    Boolean(pending) ||
    storageBlocked ||
    !navigator.onLine;

  $("finishBtn").textContent =
    busy
      ? "Working…"
      : !navigator.onLine
        ? "Reconnect to save"
        : "Save and finish";

  $("skillCards")
    .querySelectorAll("button")
    .forEach((button) => {
      const id = button.dataset.skill;

      if (button.dataset.point !== undefined) {
        const item = live.observations[id];

        button.disabled =
          locked ||
          !live.timer.running ||
          !item ||
          item.taps.length >= LIVE_LIMITS.actionsPerSkill ||
          live.events.length >= LIVE_LIMITS.events;
      } else {
        button.disabled = locked;
      }
    });

  document.querySelectorAll(
    "[data-remove-annotation]"
  ).forEach((button) => {
    button.disabled = locked;
  });

  updateStatus();

  updateTimer();
}

/* ---------- Skill cards ---------- */

function skillCard(id) {
  const skill = getSkillById(id);

  const item = live.observations[id];

  return `
    <article
      class="skill-card ${skill.source}"
      data-card="${esc(id)}"
    >

      <div class="skill-card-head">

        <div class="skill-heading">

          <div class="skill-section">
            ${esc(skill.source)}
            ${skill.source === "monthly"
              ? ` · ${esc(skill.section)}`
              : ""}
          </div>

          <h3>${esc(skill.name)}</h3>

        </div>

        <div
          class="skill-percentage"
          data-percentage
        ></div>

      </div>

      <div class="skill-meta">

        <span data-actions></span>

        <span
          class="coverage-badge"
          data-coverage
        ></span>

        <span data-score></span>

      </div>

      <div
        class="live-taps"
        role="group"
        aria-label="${esc(skillLabel(id))}"
      >

        ${[0, 1, 2, 3].map((point) => `
          <button
            type="button"
            class="live-tap p${point}"
            data-point="${point}"
            data-skill="${esc(id)}"
            aria-label="${esc(skillLabel(id))}: ${point} points"
          >
            ${point}
            <small data-count="${point}">0</small>
          </button>
        `).join("")}

      </div>

      <div
        class="skill-note-preview"
        data-preview
        hidden
      ></div>

      <div class="skill-tools">

        <button
          type="button"
          data-observation="${esc(id)}"
        >
          📝 Skill notes
        </button>

        <button
          type="button"
          data-quick="${esc(id)}"
        >
          ⏱ Quick note
        </button>

        ${!item.existing
          ? `
            <button
              type="button"
              class="danger"
              data-remove-skill="${esc(id)}"
              hidden
            >
              Remove
            </button>
          `
          : ""}

        <details>

          <summary>Scoring descriptions</summary>

          ${skill.note
            ? `<p>${rich(skill.note)}</p>`
            : ""}

          ${getSkillLevels(id).map(
            ({ points, description }) => `
              <div class="rubric-line">
                <b>${points}:</b>
                ${rich(description)}
              </div>
            `
          ).join("")}

        </details>

      </div>

    </article>
  `;
}

function updateCard(id) {
  const card = $("skillCards").querySelector(
    `[data-card="${CSS.escape(id)}"]`
  );

  if (!card) {
    return;
  }

  const item = live.observations[id];

  const result = liveSkillStatistics(live, id);

  const st = result.statistics;

  card.querySelector("[data-percentage]")
    .textContent = formatPercentage(st.percentage);

  card.querySelector("[data-actions]")
    .textContent = `${st.actions} actions`;

  const coverage = card.querySelector(
    "[data-coverage]"
  );

  coverage.textContent = st.coverage.label;

  coverage.style.borderLeftColor =
    st.coverage.color;

  card.querySelector("[data-score]")
    .textContent =
      result.score == null
        ? "No score"
        : `${number(result.score)}/${
            item.source === "weekly" ? 3 : 5
          }`;

  for (const point of [0, 1, 2, 3]) {
    card.querySelector(
      `[data-count="${point}"]`
    ).textContent = `${st.counts[point]} recorded`;
  }

  const preview = card.querySelector(
    "[data-preview]"
  );

  preview.hidden = !item.notes.trim();

  preview.textContent = item.notes;

  const remove = card.querySelector(
    "[data-remove-skill]"
  );

  if (remove) {
    remove.hidden =
      item.existing ||
      hasObservation(item.taps, item.notes) ||
      live.events.some(
        (event) => event.skillId === id
      );
  }
}

function renderCards() {
  $("skillCards").innerHTML =
    live.selectedSkillIds.map(skillCard).join("");

  $("emptySkills").hidden =
    live.selectedSkillIds.length !== 0;

  for (const id of live.selectedSkillIds) {
    updateCard(id);
  }

  updateControls();
}

/* ---------- Recording operations ---------- */

function change(operation, options = {}) {
  if (!editable()) {
    return false;
  }

  try {
    statusText = "";

    const result = operation();

    persist();

    clearMessage();

    if (conflict) {
      showMessage(
        "warning",
        conflictReason,
        true
      );
    }

    if (options.rebuild) {
      renderCards();
    } else {
      const id =
        options.skillId || result?.skillId;

      if (id && live.observations[id]) {
        updateCard(id);
      }
    }

    if (options.message) {
      statusText = options.message;
    }

    if (options.vibrate) {
      vibrate();
    }

    $("period").value = live.period;

    updateLastAction();

    updateTimeline();

    updateControls();

    return true;
  } catch (error) {
    $("period").value = live.period;

    reportError(error);

    return false;
  }
}

function record(id, point) {
  change(
    () => recordLiveAction(live, id, point),
    {
      skillId: id,
      vibrate: true,
    }
  );
}

function undo() {
  const last = getLastLiveAction(live);

  if (!last) {
    return;
  }

  change(
    () => undoLiveAction(live),
    {
      skillId: last.skillId,
      message:
        `↶ Removed ${last.points} points · ${skillLabel(last.skillId)}`,
      vibrate: true,
    }
  );
}

function toggleTimer() {
  change(
    () => toggleLiveTimer(live),
    {
      message: live.timer.running
        ? "Timer paused."
        : "Timer running.",
    }
  );
}

function changePeriod() {
  const period = $("period").value;

  change(
    () => setLivePeriod(live, period),
    {
      message: `Period: ${LIVE_PERIOD_LABELS[period]}`,
    }
  );
}

function markMoment() {
  change(
    () => markLiveMoment(live),
    { vibrate: true }
  );
}

/* ---------- Skill selection ---------- */

function renderSkillOptions() {
  if (!live) {
    return;
  }

  const source = $("skillSource").value;

  const query = $("skillSearch").value;

  const sources = source === "all"
    ? ["weekly", "monthly"]
    : [source];

  const favouriteIds = new Set(favourites());

  const available = sources.flatMap(
    (item) => searchSkills(item, query)
  );

  $("favouritesBtn").textContent =
    `★ Add favourite skills (${favouriteIds.size})`;

  $("favouritesBtn").disabled =
    !editable() || favouriteIds.size === 0;

  $("skillOptions").innerHTML =
    available.length
      ? available.map((skill) => {
        const selected =
          live.selectedSkillIds.includes(skill.id);

        return `
          <button
            type="button"
            class="skill-option${selected ? " selected" : ""}"
            data-add-skill="${esc(skill.id)}"
            ${selected ? "disabled" : ""}
          >

            <span>

              ${favouriteIds.has(skill.id) ? "★ " : ""}
              ${esc(skill.name)}

              <small>
                ${esc(skill.source)}
                · ${esc(skill.section)}
              </small>

            </span>

            <span>
              ${selected ? "✓" : "＋"}
            </span>

          </button>
        `;
      }).join("")
      : `<p>No matching skills.</p>`;
}

function openSkills() {
  if (!editable()) {
    return;
  }

  $("skillSearch").value = "";

  $("skillSource").value = "all";

  renderSkillOptions();

  $("skillDialog").showModal();
}

function selectSkill(id) {
  const success = change(
    () => addLiveSkill(live, id),
    {
      rebuild: true,
      message: `Added ${skillLabel(id)}.`,
    }
  );

  if (success) {
    renderSkillOptions();
  }
}

function selectFavourites() {
  const ids = favourites();

  if (!ids.length) {
    return;
  }

  const success = change(
    () => addLiveFavourites(live, ids),
    {
      rebuild: true,
      message: "Favourite skills added.",
    }
  );

  if (success) {
    $("skillDialog").close();
  }
}

function removeSkill(id) {
  change(
    () => removeEmptyLiveSkill(live, id),
    {
      rebuild: true,
      message: `Removed ${skillLabel(id)}.`,
    }
  );
}

/* ---------- Quick notes ---------- */

function openQuickNote(skillId = null) {
  if (!editable()) {
    return;
  }

  $("noteSkill").replaceChildren();

  $("noteSkill").add(
    new Option("General session note", "")
  );

  for (const id of live.selectedSkillIds) {
    $("noteSkill").add(
      new Option(skillLabel(id), id)
    );
  }

  $("noteSkill").value = skillId || "";

  $("noteText").value = "";

  $("noteDialog").showModal();

  $("noteText").focus();
}

function submitQuickNote(event) {
  event.preventDefault();

  const text = $("noteText").value;

  const skillId = $("noteSkill").value || null;

  if (!text.trim()) {
    $("noteText").setCustomValidity(
      "Enter a note first."
    );

    $("noteText").reportValidity();

    return;
  }

  const success = change(
    () => addLiveNote(live, text, skillId),
    {
      skillId,
      vibrate: true,
    }
  );

  if (success) {
    $("noteDialog").close();

    $("noteText").value = "";
  }
}

/* ---------- Skill observation notes ---------- */

function openObservation(id) {
  if (!editable() || !live.observations[id]) {
    return;
  }

  editingSkillId = id;

  $("observationTitle").textContent =
    skillLabel(id);

  $("observationText").value =
    live.observations[id].notes;

  $("observationDialog").showModal();

  $("observationText").focus();
}

function submitObservation(event) {
  event.preventDefault();

  if (!editingSkillId) {
    return;
  }

  const id = editingSkillId;

  const notes = $("observationText").value;

  const success = change(
    () => setLiveObservationNotes(
      live,
      id,
      notes
    ),
    {
      skillId: id,
      message: `Skill notes updated · ${skillLabel(id)}.`,
    }
  );

  if (success) {
    $("observationDialog").close();

    editingSkillId = null;
  }
}

/* ---------- Timeline ---------- */

function eventHtml(event, removable = false) {
  const name = event.skillId
    ? getSkillById(event.skillId)
      ? skillLabel(event.skillId)
      : event.skillName || event.skillId
    : "";

  let description = "";

  if (event.type === "action") {
    description = `
      <span class="timeline-point p${event.points}">
        ${event.points}
      </span>

      <strong>${esc(name)}</strong>
    `;
  }

  if (event.type === "note") {
    description = `
      <strong>📝 Note ${esc(name)}</strong>
      <p>${esc(event.text)}</p>
    `;
  }

  if (event.type === "moment") {
    description = `
      <strong>★ Important moment ${esc(name)}</strong>
      ${event.text
        ? `<p>${esc(event.text)}</p>`
        : ""}
    `;
  }

  if (event.type === "period") {
    description = `
      <strong>
        ${esc(LIVE_PERIOD_LABELS[event.previousPeriod])}
        →
        ${esc(LIVE_PERIOD_LABELS[event.period])}
      </strong>
    `;
  }

  const remove =
    removable &&
    ["note", "moment"].includes(event.type);

  return `
    <div class="timeline-item ${esc(event.type)}">

      <div class="timeline-time">
        ${esc(formatLiveTime(event.elapsedMs))}
      </div>

      <div class="timeline-content">

        ${description}

        <small>
          ${esc(LIVE_PERIOD_LABELS[event.period])}
          ${event.revision != null
            ? ` · Revision ${esc(event.revision)}`
            : ""}
        </small>

        ${remove
          ? `
            <button
              class="timeline-remove"
              type="button"
              data-remove-annotation="${esc(event.eventId)}"
            >
              Remove annotation
            </button>
          `
          : ""}

      </div>

    </div>
  `;
}

function timelineHtml(
  events,
  limit,
  kind,
  removable = false
) {
  if (!events.length) {
    return `
      <p class="muted-text">
        No timestamped events recorded.
      </p>
    `;
  }

  const recent = events.slice(-limit).reverse();

  const remaining = events.length - recent.length;

  return `
    ${recent.map(
      (event) => eventHtml(event, removable)
    ).join("")}

    ${remaining > 0
      ? `
        <button
          class="timeline-more"
          type="button"
          data-more="${esc(kind)}"
        >
          Show earlier events (${remaining} remaining)
        </button>
      `
      : ""}
  `;
}

function updateTimeline() {
  if (!live) {
    return;
  }

  $("timelineHeading").textContent =
    `⏱ Timeline (${live.events.length})`;

  if ($("timelineDetails").open) {
    $("draftTimeline").innerHTML = timelineHtml(
      live.events,
      liveTimelineLimit,
      "live",
      true
    );
  }
}

function removeAnnotation(id) {
  if (
    !editable() ||
    !window.confirm("Remove this annotation?")
  ) {
    return;
  }

  const event = live.events.find(
    (item) => item.eventId === id
  );

  change(
    () => removeLiveAnnotation(live, id),
    {
      skillId: event?.skillId,
      message: "Annotation removed.",
    }
  );
}

/* ---------- Review ---------- */

function reviewSkill(id) {
  const result = liveSkillStatistics(live, id);

  const st = result.statistics;

  const item = live.observations[id];

  if (!hasObservation(item.taps, item.notes)) {
    return `
      <section class="card review-card ${item.source}">

        <h3>${esc(skillLabel(id))}</h3>

        <p class="muted-text">
          No actions or skill notes.
          This empty selection will not be saved as an observation.
        </p>

      </section>
    `;
  }

  const periods = LIVE_PERIODS.map(
    (period) => ({
      period,
      statistics: livePeriodStatistics(
        live,
        period,
        id
      ),
    })
  ).filter(
    (entry) => entry.statistics.actions > 0
  );

  return `
    <section class="card review-card ${item.source}">

      <div class="skill-section">
        ${esc(item.source)}
      </div>

      <h3>${esc(skillLabel(id))}</h3>

      <div class="metrics">

        ${metric(
          "Actions",
          st.actions
        )}

        ${metric(
          "Percentage",
          formatPercentage(st.percentage),
          true
        )}

        ${metric(
          item.source === "weekly"
            ? "Average / 3"
            : "Rating / 5",
          number(result.score)
        )}

        ${metric(
          "3-point rate",
          formatPercentage(st.highQualityRate)
        )}

        ${metric(
          "At least 2 points",
          formatPercentage(st.atLeastTwoRate)
        )}

        ${metric(
          "Zero-point rate",
          formatPercentage(st.zeroPointRate)
        )}

      </div>

      <p class="muted-text">

        ${esc(st.coverage.label)}
        · ${esc(st.consistency.label)}

        <br>

        Existing actions: ${result.existingActions}
        · Live actions: ${result.liveActions}

        <br>

        0 / 1 / 2 / 3 points:
        ${st.counts.join(" / ")}

      </p>

      ${periods.map(({ period, statistics }) => `
        <p class="muted-text">

          <b>${esc(LIVE_PERIOD_LABELS[period])}:</b>

          ${statistics.actions} live actions
          · ${esc(formatPercentage(statistics.percentage))}

        </p>
      `).join("")}

      ${item.notes
        ? `<p class="review-note">${esc(item.notes)}</p>`
        : ""}

    </section>
  `;
}

function renderReview() {
  const summary = liveSessionSummary(live);

  const half = summary.halfComparison;

  const info = live.information;

  const duration =
    info.durationMinutes != null
      ? `${info.durationMinutes} min · manual`
      : summary.elapsedMs > 0
        ? `${Math.ceil(summary.elapsedMs / 60000)} min · timer`
        : "Not recorded";

  $("reviewSummary").innerHTML = `
    <div class="metrics">

      ${metric(
        "Recorded skills",
        summary.recordedSkills,
        true
      )}

      ${metric(
        "Live actions",
        summary.liveActions,
        true
      )}

      ${metric(
        "Total actions",
        summary.totalActions
      )}

      ${metric(
        "Quick notes",
        summary.quickNotes
      )}

      ${metric(
        "Important moments",
        summary.importantMoments
      )}

      ${metric(
        "Timer",
        formatLiveTime(summary.elapsedMs)
      )}

      ${metric(
        "Weekly",
        formatPercentage(
          summary.weeklyStatistics.percentage
        )
      )}

      ${metric(
        "Monthly",
        formatPercentage(
          summary.monthlyStatistics.percentage
        )
      )}

      ${metric(
        "Notes only",
        summary.notesOnly
      )}

    </div>

    <p>
      <b>Session duration:</b>
      ${esc(duration)}
    </p>

    <p class="muted-text">
      Weekly and monthly percentages are calculated separately.
      Existing actions are included in total skill results but
      are not assigned artificial timestamps.
    </p>

    ${info.sessionNotes
      ? `
        <p class="review-note">
          <b>Existing session notes:</b>
          ${esc(info.sessionNotes)}
        </p>
      `
      : ""}

    ${half.firstHalf.actions || half.secondHalf.actions
      ? `
        <h3>First and second half</h3>

        <div class="metrics">

          ${metric(
            "First half",
            formatPercentage(
              half.firstHalf.percentage
            )
          )}

          ${metric(
            "Second half",
            formatPercentage(
              half.secondHalf.percentage
            )
          )}

          ${metric(
            "Difference",
            half.difference == null
              ? "–"
              : `${number(half.difference)} pp`
          )}

        </div>

        <p class="muted-text">
          ${half.firstHalf.actions} first-half actions
          · ${half.secondHalf.actions} second-half actions.
          ${
            half.enoughObservations
              ? "Compare with care because different skills may have been recorded."
              : "Limited observations. Avoid drawing strong conclusions."
          }
        </p>
      `
      : ""}
  `;

  $("reviewSkills").innerHTML =
    live.selectedSkillIds.map(reviewSkill).join("");

  $("reviewTimeline").innerHTML = timelineHtml(
    live.events,
    reviewTimelineLimit,
    "review"
  );
}

function openReview() {
  if (!editable()) {
    return;
  }

  try {
    if (live.timer.running) {
      pauseLiveTimer(live);
    }

    persist();

    if (conflict) {
      return;
    }

    reviewing = true;

    renderReview();

    updateControls();

    clearMessage();

    window.scrollTo({
      top: 0,
      behavior: "instant",
    });
  } catch (error) {
    reportError(error);
  }
}

function backToRecording() {
  if (busy || pending || conflict) {
    return;
  }

  reviewing = false;

  renderLive();

  showMessage(
    "warning",
    "The timer is paused. Press Resume to continue recording.",
    true
  );
}

function renderLive() {
  renderHeading();

  renderCards();

  updateLastAction();

  updateTimeline();

  if (reviewing) {
    renderReview();
  }

  updateControls();
}

/* ---------- Finish and recovery ---------- */

function validateFinish() {
  const observations = liveObservationsForSave(live);

  const info = live.information;

  const hasAnnotation = live.events.some(
    (event) =>
      event.type === "note" ||
      event.type === "moment"
  );

  const hasSessionInformation = Boolean(
    info.sessionNotes ||
    info.playerReflection ||
    info.playerStrengths ||
    info.playerImprovements ||
    info.playerRating != null ||
    info.playerEnjoyment != null
  );

  if (
    !observations.length &&
    !hasAnnotation &&
    !hasSessionInformation
  ) {
    throw new Error(
      "Record an action, note or important moment before finishing."
    );
  }

  return observations;
}

async function submitPending() {
  if (!pending || !live || conflict) {
    return;
  }

  const sent = pending;

  let result;

  try {
    result = await liveApi.finish(sent);
  } catch (error) {
    const definitive =
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status);

    if (error.status === 409) {
      setConflict(
        `Save conflict: ${error.message}`
      );

      return;
    }

    if (definitive) {
      pending = null;

      reviewing = true;

      persist();

      renderReview();

      throw new Error(
        `Not saved: ${error.message} Your live draft has been retained.`
      );
    }

    /*
     * Do not change any pending request content.
     * Retrying must use exactly the same request ID.
     */

    throw new Error(
      `Save not confirmed: ${error.message} ` +
      "Your original request is retained. Use Retry original save."
    );
  }

  const sessionId = sent.sessionId;

  clearConfirmedDraft(sessionId);

  completedSessionId = sessionId;

  pending = null;

  storedSnapshot = null;

  $("successSummary").innerHTML = `
    <p>
      <b>${esc(
        result.session.information.title ||
        result.session.information.type
      )}</b>
    </p>

    <div class="metrics">

      ${metric(
        "Observations",
        result.session.observations.length,
        true
      )}

      ${metric(
        "Actions",
        result.session.summary.totalActions,
        true
      )}

      ${metric(
        "Live events saved",
        result.live.eventsSaved,
        true
      )}

    </div>

    <p>
      ${result.duplicate
        ? "The original save was already completed. No duplicate was created."
        : "Google Sheets confirmed the session and event save."}
    </p>

    <p class="muted-text">
      Session revision ${result.session.revision}.
      Open Sessions to review the observations
      or generate AI analysis.
    </p>
  `;

  live = null;

  reviewing = false;

  showView("success");

  history.replaceState(
    null,
    "",
    `/live?timeline=${encodeURIComponent(sessionId)}`
  );

  clearMessage();

  window.scrollTo({
    top: 0,
    behavior: "instant",
  });
}

async function finishLive() {
  if (
    busy ||
    !live ||
    !reviewing ||
    pending ||
    conflict ||
    storageBlocked
  ) {
    return;
  }

  if (!navigator.onLine) {
    showMessage(
      "warning",
      "Reconnect before finishing. Your draft remains on this device.",
      true
    );

    return;
  }

  try {
    const observations = validateFinish();

    if (
      !window.confirm(
        `Save ${observations.length} observations and ` +
        `${live.events.length} timestamped events?\n\n` +
        "The session will be finished."
      )
    ) {
      return;
    }

    await run(async () => {
      if (!verifyOrdinaryDraft()) {
        return;
      }

      await checkCompatibility();

      if (conflict || !verifyOrdinaryDraft()) {
        return;
      }

      const request = createLiveFinishRequest(live);

      const bytes = new TextEncoder().encode(
        JSON.stringify(request)
      ).length;

      if (bytes > MAX_REQUEST_BYTES) {
        throw new Error(
          "The live request exceeds the server limit. Download your draft and reduce its size before retrying."
        );
      }

      pending = request;

      /*
       * Persist the exact request before sending.
       * Never submit an unprotected finish request.
       */

      if (!persist()) {
        pending = null;

        throw new Error(
          "The original finish request could not be stored safely. No request was sent. Download your draft first."
        );
      }

      await submitPending();
    }, "Checking and saving live session…");
  } catch (error) {
    reportError(error);
  }
}

async function retryPending() {
  if (
    busy ||
    !pending ||
    !live ||
    conflict ||
    !navigator.onLine
  ) {
    return;
  }

  await run(async () => {
    const current = readLocal(
      liveDraftKey(live.sessionId)
    );

    if (current !== storedSnapshot) {
      setConflict(
        "The pending draft changed in another tab."
      );

      return;
    }

    await submitPending();
  }, "Retrying original live save…");
}

function discardConflict() {
  if (!live || busy || !conflict) {
    return;
  }

  if (
    !window.confirm(
      "Discard this local live draft?\n\n" +
      "Download your draft first. Unsaved live events will be lost."
    )
  ) {
    return;
  }

  try {
    const key = liveDraftKey(live.sessionId);

    if (localStorage.getItem(key) !== storedSnapshot) {
      throw new Error(
        "Another tab has changed this draft. Its newer storage entry was not removed. Close other tabs and reload."
      );
    }

    localStorage.removeItem(key);

    live = null;

    pending = null;

    conflict = false;

    storageFailed = false;

    location.href = "/live";
  } catch (error) {
    reportError(error);
  }
}

/* ---------- Saved timeline ---------- */

async function openSavedTimeline(sessionId) {
  const result = await liveApi.timeline(sessionId);

  savedTimeline = result.events;

  savedTimelineLimit = 100;

  $("savedSummary").innerHTML = `
    <div class="metrics">

      ${metric(
        "Events",
        result.totalEvents,
        true
      )}

      ${metric(
        "Actions",
        result.totalActions
      )}

      ${metric(
        "Quick notes",
        result.totalNotes
      )}

      ${metric(
        "Important moments",
        result.totalMoments
      )}

      ${metric(
        "Revision",
        result.revision
      )}

      ${metric(
        "Status",
        result.status
      )}

    </div>

    <p class="muted-text">
      Session ${esc(sessionId.slice(-8))}.
      Events are grouped by saved revision and
      shown newest first.
    </p>
  `;

  $("savedEvents").innerHTML = timelineHtml(
    savedTimeline,
    savedTimelineLimit,
    "saved"
  );

  showView("saved");
}

/* ---------- Event listeners ---------- */

$("refreshBtn").onclick = loadSessions;

$("selectionView").addEventListener(
  "click",
  (event) => {
    const button = event.target.closest("button");

    if (!button || busy) {
      return;
    }

    if (button.dataset.live) {
      navigateToLive(button.dataset.live);
    }

    if (button.dataset.timeline) {
      navigateToTimeline(button.dataset.timeline);
    }

    if (button.dataset.backup) {
      try {
        const id = button.dataset.backup;

        const raw = readLocal(liveDraftKey(id));

        if (raw !== null) {
          downloadText(
            `${id}-original-live-draft.json`,
            raw
          );
        }
      } catch (error) {
        reportError(error);
      }
    }
  }
);

$("timerBtn").onclick = toggleTimer;

$("period").onchange = changePeriod;

$("undoBtn").onclick = undo;

$("momentBtn").onclick = markMoment;

$("noteBtn").onclick = () => openQuickNote();

$("addBtn").onclick = openSkills;

$("emptyAddBtn").onclick = openSkills;

$("closeSkills").onclick =
  () => $("skillDialog").close();

$("skillSearch").oninput = renderSkillOptions;

$("skillSource").onchange = renderSkillOptions;

$("favouritesBtn").onclick = selectFavourites;

$("skillOptions").onclick = (event) => {
  const button = event.target.closest(
    "[data-add-skill]"
  );

  if (button && !button.disabled) {
    selectSkill(button.dataset.addSkill);
  }
};

$("skillCards").onclick = (event) => {
  const button = event.target.closest("button");

  if (!button || button.disabled || !editable()) {
    return;
  }

  if (button.dataset.point !== undefined) {
    record(
      button.dataset.skill,
      Number(button.dataset.point)
    );

    return;
  }

  if (button.dataset.quick) {
    openQuickNote(button.dataset.quick);

    return;
  }

  if (button.dataset.observation) {
    openObservation(button.dataset.observation);

    return;
  }

  if (button.dataset.removeSkill) {
    removeSkill(button.dataset.removeSkill);
  }
};

$("closeNote").onclick =
  () => $("noteDialog").close();

$("noteText").oninput = () => {
  $("noteText").setCustomValidity("");
};

$("noteForm").onsubmit = submitQuickNote;

$("closeObservation").onclick =
  () => $("observationDialog").close();

$("observationForm").onsubmit =
  submitObservation;

$("timelineDetails").ontoggle =
  updateTimeline;

$("reviewBtn").onclick = openReview;

$("backBtn").onclick = backToRecording;

$("finishBtn").onclick = finishLive;

$("retryBtn").onclick = retryPending;

$("discardBtn").onclick = discardConflict;

$("downloadBtn").onclick = downloadDraft;

$("savedTimelineBtn").onclick = () => {
  if (live) {
    navigateToTimeline(live.sessionId);
  }
};

$("pendingTimelineBtn").onclick = () => {
  if (live) {
    navigateToTimeline(live.sessionId);
  }
};

$("successTimelineBtn").onclick = () => {
  navigateToTimeline(completedSessionId);
};

$("checkBtn").onclick = () => {
  run(async () => {
    if (!verifyOrdinaryDraft()) {
      return;
    }

    await checkCompatibility();

    if (!conflict) {
      showMessage(
        "success",
        "✓ The live draft matches the saved session.",
        true
      );
    }
  }, "Checking saved revision…");
};

$("vibration").onchange = () => {
  preferences.vibration = $("vibration").checked;

  savePreferences();

  vibrate(50);
};

$("compact").onchange = () => {
  preferences.compact = $("compact").checked;

  savePreferences();

  applyPreferences();
};

document.addEventListener("click", (event) => {
  const remove = event.target.closest(
    "[data-remove-annotation]"
  );

  if (remove) {
    removeAnnotation(
      remove.dataset.removeAnnotation
    );

    return;
  }

  const more = event.target.closest("[data-more]");

  if (!more) {
    return;
  }

  if (more.dataset.more === "live") {
    liveTimelineLimit += 100;

    updateTimeline();
  }

  if (more.dataset.more === "review") {
    reviewTimelineLimit += 100;

    renderReview();
  }

  if (more.dataset.more === "saved") {
    savedTimelineLimit += 100;

    $("savedEvents").innerHTML = timelineHtml(
      savedTimeline,
      savedTimelineLimit,
      "saved"
    );
  }
});

/* ---------- Connectivity ---------- */

window.addEventListener("offline", () => {
  verification = "unchecked";

  updateControls();

  if (live) {
    showMessage(
      "warning",
      "Offline. Continue recording on this device. Reconnect before finishing."
    );
  }
});

window.addEventListener("online", () => {
  updateControls();

  if (live && !conflict) {
    showMessage(
      "success",
      pending
        ? "Connection restored. Retry your original save."
        : "Connection restored. You can check the saved revision or finish the session."
    );
  }
});

/* ---------- Cross-tab protection ---------- */

window.addEventListener("storage", (event) => {
  if (!live || currentView !== "live") {
    return;
  }

  const liveKey = liveDraftKey(live.sessionId);

  const normalKey = sessionDraftKey(live.sessionId);

  if (
    event.key === liveKey &&
    event.newValue !== storedSnapshot
  ) {
    setConflict(
      "This live draft changed in another browser tab. Download your copy before reloading."
    );
  }

  if (
    event.key === normalKey &&
    event.newValue !== ordinaryDraftSnapshot &&
    !pending
  ) {
    setConflict(
      "The normal session editor changed this session's local draft."
    );
  }

  if (event.key === null) {
    setConflict(
      "Browser storage was cleared. Download your current draft before leaving."
    );
  }
});

/* ---------- Navigation protection ---------- */

window.addEventListener("beforeunload", (event) => {
  if (
    busy ||
    (
      live &&
      (
        storageFailed ||
        conflict ||
        live.timer.running ||
        $("noteDialog").open ||
        $("observationDialog").open
      )
    )
  ) {
    event.preventDefault();

    event.returnValue = "";
  }
});

document.addEventListener(
  "visibilitychange",
  () => {
    if (
      document.visibilityState === "hidden" &&
      live &&
      !busy &&
      !pending &&
      !conflict &&
      !storageBlocked
    ) {
      persist();
    }

    if (document.visibilityState === "visible") {
      updateTimer();
    }
  }
);

/* ---------- Initialize ---------- */

function initializePeriods() {
  for (const period of LIVE_PERIODS) {
    $("period").add(
      new Option(
        LIVE_PERIOD_LABELS[period],
        period
      )
    );
  }
}

async function initialize() {
  initializePeriods();

  applyPreferences();

  updateStatus();

  $("noteText").maxLength =
    LIVE_LIMITS.quickNote;

  $("observationText").maxLength =
    LIVE_LIMITS.observationNotes;

  const params = new URLSearchParams(
    location.search
  );

  const sessionId = params.get("sessionId");

  const timelineId = params.get("timeline");

  if (timelineId) {
    await run(
      () => openSavedTimeline(timelineId),
      "Loading saved live events…"
    );

    return;
  }

  if (sessionId) {
    renderLocalDrafts();

    await run(
      () => openLive(sessionId),
      "Opening live observation…"
    );

    return;
  }

  await loadSessions();
}

setInterval(updateTimer, 500);

initialize().catch(reportError);