/**
 * Learning4Kids
 */

import {
  SESSION_VERSION,
  SESSION_TYPES,
  SESSION_LIMITS,
  OPPONENT_LEVELS,
  PLAYING_POSITIONS,
  VIDEO_ANALYSIS_OPTIONS,
  createSessionId,
  createRequestId,
  createSessionDraft,
  createObservationDraft,
  sessionDraftKey,
  localSessionDate,
  prepareSessionInformation,
  isValidSessionId,
  isValidObservationId,
} from "/shared/session.js";

import {
  ALL_SKILLS,
  getSkillById,
  getSkillLevels,
  searchSkills,
} from "/shared/skills.js";

import {
  calculateStatistics,
  aggregateStatistics,
  formatPercentage,
  scoreForSource,
  roundNumber,
  isValidActionPoint,
} from "/shared/scoring.js";

import {
  hasObservation,
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
} from "/shared/observation.js";

import {
  sessionApi,
} from "/session-api.js";

/* ---------- DOM helpers ---------- */

const $ = (id) =>
  document.getElementById(id);

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,

    (character) =>
      ({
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

const formatNumber = (value) =>
  Number.isFinite(value)
    ? String(roundNumber(value, 2))
    : "–";

function formatTime(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : String(value);
}

function metric(label, value, main = false) {
  return `
    <div class="metric${main ? " main" : ""}">
      <span>${esc(label)}</span>
      <strong>${esc(value)}</strong>
    </div>
  `;
}

function showMessage(kind, text) {
  $("message").hidden = false;

  $("message").className =
    `message ${kind}`;

  $("message").textContent = text;
}

function clearMessage() {
  $("message").hidden = true;

  $("message").textContent = "";
}

function scrollTop() {
  window.scrollTo({
    top: 0,

    behavior: "instant",
  });
}

/* ---------- State ---------- */

const NEW_DRAFT_KEY =
  "learning4kids:new-session:v1";

let session = null;

let draft = null;

let activeSkillId = null;

let activeTab = "information";

let historyItems = [];

let historicalMode = false;

let busy = false;

let dirty = false;

let conflict = false;

let storageFailed = false;

let storageBlocked = false;

let pending = null;

let analysisView = null;

let currentView = "history";

let newSessionMode = false;

/* ---------- Browser storage ---------- */

function storageWarning(text) {
  storageFailed = true;

  $("storageWarning").hidden = false;

  $("storageWarning").textContent = text;
}

function storageRead(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    storageWarning(
      "Browser storage is unavailable. Keep this page open until your changes are saved."
    );

    return null;
  }
}

function storageWrite(key, value) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(value)
    );

    return true;
  } catch {
    storageWarning(
      "The local draft could not be saved. Keep this page open and save to Google Sheets."
    );

    return false;
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key);

    return true;
  } catch {
    storageWarning(
      "The saved local draft could not be removed."
    );

    return false;
  }
}

function draftStorageKey() {
  if (!draft) {
    return null;
  }

  return newSessionMode
    ? NEW_DRAFT_KEY
    : sessionDraftKey(draft.sessionId);
}

function validateStoredDraft(
  value,
  expectedId = null
) {
  if (
    !value ||
    value.version !== SESSION_VERSION ||
    !isValidSessionId(value.sessionId) ||
    (
      expectedId &&
      value.sessionId !== expectedId
    ) ||
    !Number.isSafeInteger(value.baseRevision) ||
    value.baseRevision < 0 ||
    !value.information ||
    typeof value.information !== "object" ||
    !value.observations ||
    typeof value.observations !== "object" ||
    Array.isArray(value.observations) ||
    !Array.isArray(value.selectedSkillIds) ||
    !Array.isArray(value.deletedObservationIds)
  ) {
    return false;
  }

  if (
    value.selectedSkillIds.length >
      SESSION_LIMITS.observations ||
    new Set(value.selectedSkillIds).size !==
      value.selectedSkillIds.length
  ) {
    return false;
  }

  if (
    !value.deletedObservationIds.every(
      isValidObservationId
    )
  ) {
    return false;
  }

  if (
    Object.keys(value.observations).length !==
      value.selectedSkillIds.length
  ) {
    return false;
  }

  for (const id of value.selectedSkillIds) {
    const item = value.observations[id];

    const skill = getSkillById(id);

    if (
      !skill ||
      !item ||
      item.skillId !== id ||
      item.source !== skill.source ||
      !isValidObservationId(item.observationId) ||
      !Array.isArray(item.taps) ||
      !item.taps.every(isValidActionPoint) ||
      item.taps.length > MAX_ACTIONS ||
      typeof item.notes !== "string" ||
      item.notes.length > MAX_NOTES_LENGTH
    ) {
      return false;
    }
  }

  return true;
}

function readDraft(key, expectedId = null) {
  const raw = storageRead(key);

  if (raw === null) {
    return null;
  }

  try {
    const stored = JSON.parse(raw);

    if (
      !validateStoredDraft(
        stored.draft,
        expectedId
      )
    ) {
      throw new Error(
        "Invalid draft format."
      );
    }

    if (
      stored.pending &&
      (
        !["start", "save", "finish", "reopen"]
          .includes(stored.pending.operation) ||
        stored.pending.body?.sessionId !==
          stored.draft.sessionId
      )
    ) {
      throw new Error(
        "Invalid pending request."
      );
    }

    return stored;
  } catch {
    storageBlocked = true;

    storageWarning(
      "An existing draft could not be read. It has not been overwritten. Back up your browser storage before continuing."
    );

    return null;
  }
}

function persistDraft() {
  if (
    !draft ||
    storageBlocked ||
    conflict
  ) {
    return false;
  }

  draft.draftUpdatedAt =
    new Date().toISOString();

  const key = draftStorageKey();

  const saved = storageWrite(
    key,

    {
      draft,

      activeSkillId,

      pending,

      dirty,
    }
  );

  updateDraftStatus();

  return saved;
}

function markDirty() {
  dirty = true;

  persistDraft();

  updateDraftStatus();
}

function updateDraftStatus() {
  const element = $("draftStatus");

  element.classList.toggle(
    "dirty",
    dirty || Boolean(pending) || conflict
  );

  if (busy) {
    element.textContent = "Working…";
  } else if (conflict) {
    element.textContent = "⚠ Draft conflict";
  } else if (pending) {
    element.textContent = "⚠ Save not confirmed";
  } else if (storageFailed && dirty) {
    element.textContent = "⚠ Local storage warning";
  } else if (dirty) {
    element.textContent =
      "● Unsaved · draft on device";
  } else if (session) {
    element.textContent =
      "✓ Saved to Google Sheets";
  } else {
    element.textContent = "New session";
  }
}

/* ---------- View management ---------- */

function showView(view) {
  currentView = view;

  $("historyView").hidden =
    view !== "history";

  $("editorView").hidden =
    view !== "editor";

  $("legacyView").hidden =
    view !== "legacy";
}

function editable() {
  return (
    !busy &&
    !pending &&
    !conflict &&
    !storageBlocked &&
    (
      newSessionMode ||
      session?.status === "active"
    )
  );
}

function updateControls() {
  const locked = !editable();

  $("newBtn").disabled = busy;

  $("historyBtn").disabled = busy;

  $("legacyBtn").disabled = busy;

  $("refreshBtn").disabled = busy;

  $("informationFields").disabled = locked;

  $("startBtn").disabled = locked;

  $("startBtn").hidden = !newSessionMode;

  $("pendingPanel").hidden = !pending;

  $("conflictPanel").hidden = !conflict;

  $("retryBtn").disabled =
    busy || conflict;

  $("checkServerBtn").disabled = busy;

  $("reloadBtn").disabled = busy;

  $("sessionActions").hidden =
    newSessionMode || !session;

  $("reviewBtn").hidden =
    session?.status === "finished";

  $("reviewBtn").disabled =
    busy || Boolean(pending) || conflict;

  $("saveBtn").hidden =
    session?.status === "finished";

  $("saveBtn").disabled = locked;

  $("finishBtn").hidden =
    session?.status === "finished";

  $("finishBtn").disabled = locked;

  $("reopenBtn").hidden =
    session?.status !== "finished";

  $("reopenBtn").disabled =
    busy ||
    Boolean(pending) ||
    conflict ||
    storageBlocked;

  $("skillSelector").hidden = locked;

  $("analyzeBtn").disabled =
    busy ||
    session?.status !== "finished" ||
    conflict ||
    Boolean(pending);

  $("analysisRefreshBtn").disabled =
    busy || !session;

  document
    .querySelectorAll("[data-tab]")
    .forEach((button) => {
      button.disabled =
        busy ||
        (
          newSessionMode &&
          button.dataset.tab !== "information"
        );
    });

  document
    .querySelectorAll(
      "#skillEditor button, " +
      "#skillEditor textarea, " +
      "#reviewContent button"
    )
    .forEach((element) => {
      element.disabled = locked;
    });

  $("historyList")
    .querySelectorAll("button")
    .forEach((button) => {
      button.disabled = busy;
    });

  updateDraftStatus();

  if (activeTab === "skills") {
    updateCounter();
  }
}

async function run(
  operation,
  message = "Loading…"
) {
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
    showMessage(
      "err",

      error.message ||
      "The operation failed."
    );

    scrollTop();
  } finally {
    busy = false;

    $("loading").hidden = true;

    updateControls();
  }
}

function canNavigate() {
  if (busy) {
    return false;
  }

  if (
    currentView === "editor" &&
    storageFailed &&
    (dirty || pending)
  ) {
    return window.confirm(
      "Your local changes may not be saved. Leave this session anyway?"
    );
  }

  return true;
}

function selectTab(tab) {
  if (
    newSessionMode &&
    tab !== "information"
  ) {
    return;
  }

  activeTab = tab;

  for (const name of [
    "information",
    "skills",
    "review",
    "analysis",
  ]) {
    $(`${name}Tab`).hidden =
      name !== tab;
  }

  document
    .querySelectorAll("[data-tab]")
    .forEach((button) => {
      const selected =
        button.dataset.tab === tab;

      button.classList.toggle(
        "active",
        selected
      );

      button.setAttribute(
        "aria-pressed",
        String(selected)
      );
    });

  if (tab === "skills") {
    renderSkills();
  }

  if (tab === "review") {
    renderReview();
  }

  if (tab === "analysis") {
    renderAnalysis();
  }

  updateControls();
}

/* ---------- Session information ---------- */

const form = $("informationForm");

function fillOptions(
  name,
  options,
  empty = true
) {
  const field = form.elements.namedItem(
    name
  );

  field.replaceChildren();

  if (empty) {
    field.add(
      new Option("–", "")
    );
  }

  for (const value of options) {
    field.add(
      new Option(
        String(value),
        String(value)
      )
    );
  }
}

function initializeForm() {
  fillOptions(
    "type",
    SESSION_TYPES
  );

  fillOptions(
    "opponentLevel",
    OPPONENT_LEVELS
  );

  fillOptions(
    "videoAnalysis",
    VIDEO_ANALYSIS_OPTIONS
  );

  fillOptions(
    "playerRating",
    [1, 2, 3, 4, 5]
  );

  fillOptions(
    "playerEnjoyment",
    [1, 2, 3, 4, 5]
  );

  $("positions").innerHTML =
    PLAYING_POSITIONS.map(
      (position) => `
        <option value="${esc(position)}"></option>
      `
    ).join("");
}

function renderForm() {
  if (!draft) {
    return;
  }

  for (const field of form.elements) {
    if (
      field.name &&
      Object.hasOwn(
        draft.information,
        field.name
      )
    ) {
      field.value =
        draft.information[field.name] ?? "";
    }
  }
}

function updateInformation(event) {
  if (!editable() || !draft) {
    return;
  }

  const field = event.target;

  if (!field.name) {
    return;
  }

  if (
    !Object.hasOwn(
      draft.information,
      field.name
    )
  ) {
    return;
  }

  const numeric = [
    "durationMinutes",
    "playerRating",
    "playerEnjoyment",
  ].includes(field.name);

  draft.information[field.name] =
    numeric
      ? field.value === ""
        ? null
        : Number(field.value)
      : field.value;

  markDirty();

  renderHeading();
}

function validateInformation() {
  try {
    return prepareSessionInformation(
      draft.information
    );
  } catch (error) {
    selectTab("information");

    showMessage(
      "err",
      error.message
    );

    scrollTop();

    return null;
  }
}

function renderHeading() {
  if (!draft) {
    return;
  }

  const information = draft.information;

  const status = newSessionMode
    ? "draft"
    : session.status;

  $("sessionBadge").className =
    `badge ${status}`;

  $("sessionBadge").textContent =
    status === "draft"
      ? "New session"
      : status === "active"
        ? "Active"
        : "Finished";

  $("sessionTitle").textContent =
    information.title ||
    information.type ||
    "New session";

  $("sessionSubtitle").textContent = [
    information.date,

    information.type,

    information.opponent,

    information.position,

    session
      ? `Revision ${session.revision}`
      : "",
  ].filter(Boolean).join(" · ");

  updateDraftStatus();
}

/* ---------- New session ---------- */

function freshDraft() {
  return {
    version: SESSION_VERSION,

    sessionId: createSessionId(),

    baseRevision: 0,

    information:
      prepareSessionInformation({
        date: localSessionDate(),

        type: "Training",
      }),

    observations: {},

    selectedSkillIds: [],

    deletedObservationIds: [],

    draftUpdatedAt:
      new Date().toISOString(),
  };
}

function resetEditorState() {
  session = null;

  draft = null;

  activeSkillId = null;

  dirty = false;

  pending = null;

  conflict = false;

  analysisView = null;

  storageBlocked = false;

  newSessionMode = false;
}

function openNewSession() {
  if (!canNavigate()) {
    return;
  }

  resetEditorState();

  clearMessage();

  newSessionMode = true;

  const stored = readDraft(
    NEW_DRAFT_KEY
  );

  if (stored) {
    if (
      stored.pending ||
      window.confirm(
        "Resume your unfinished new-session form?"
      )
    ) {
      draft = stored.draft;

      pending = stored.pending ?? null;

      dirty = Boolean(stored.dirty);
    } else {
      storageRemove(NEW_DRAFT_KEY);

      draft = freshDraft();
    }
  } else {
    draft = freshDraft();
  }

  showView("editor");

  renderForm();

  renderHeading();

  selectTab("information");

  scrollTop();
}

/* ---------- Load an existing session ---------- */

function installSession(
  loaded,
  restoreDraft = true
) {
  resetEditorState();

  session = loaded;

  draft = {
    ...createSessionDraft(loaded),

    deletedObservationIds: [],
  };

  if (restoreDraft) {
    const stored = readDraft(
      sessionDraftKey(loaded.sessionId),

      loaded.sessionId
    );

    if (stored) {
      draft = stored.draft;

      pending = stored.pending ?? null;

      dirty = Boolean(stored.dirty);

      activeSkillId =
        stored.activeSkillId ?? null;

      if (
        draft.baseRevision !== loaded.revision &&
        !pending
      ) {
        conflict = true;

        showMessage(
          "warn",
          "Your local draft is based on an older session revision."
        );
      }

      if (
        loaded.status === "finished" &&
        dirty &&
        !pending
      ) {
        conflict = true;
      }
    }
  }

  if (
    !draft.selectedSkillIds.includes(
      activeSkillId
    )
  ) {
    activeSkillId =
      draft.selectedSkillIds[0] ?? null;
  }

  showView("editor");

  renderForm();

  renderHeading();

  selectTab(
    loaded.status === "finished"
      ? "review"
      : "skills"
  );
}

async function openSession(id) {
  if (!canNavigate()) {
    return;
  }

  await run(
    async () => {
      const result =
        await sessionApi.resume(id);

      installSession(result.session);

      scrollTop();
    },

    "Loading session…"
  );
}

/* ---------- Build save payload ---------- */

function observationsForSave() {
  const observations = [];

  const savedIds = new Set(
    session.observations.map(
      (item) => item.observationId
    )
  );

  for (const id of draft.selectedSkillIds) {
    const item = draft.observations[id];

    if (
      !hasObservation(
        item.taps,
        item.notes
      )
    ) {
      if (savedIds.has(item.observationId)) {
        throw new Error(
          `${getSkillById(id).name} is empty. ` +
          "Enter actions or notes, or explicitly remove the observation."
        );
      }

      continue;
    }

    observations.push({
      observationId:
        item.observationId,

      source: item.source,

      skillId: item.skillId,

      taps: [...item.taps],

      notes: item.notes,
    });
  }

  return observations;
}

function createSaveBody(information) {
  return {
    sessionId: session.sessionId,

    requestId: createRequestId(),

    expectedRevision: draft.baseRevision,

    information,

    observations: observationsForSave(),

    deletedObservationIds: [
      ...draft.deletedObservationIds,
    ],
  };
}

/* ---------- Save and retry ---------- */

async function submitPending() {
  if (!pending) {
    return;
  }

  const sent = pending;

  const previousKey = draftStorageKey();

  const previouslySelected =
    activeSkillId;

  const emptySelections =
    sent.operation === "save"
      ? draft.selectedSkillIds
        .map(
          (id) => draft.observations[id]
        )
        .filter(
          (item) =>
            !hasObservation(
              item.taps,
              item.notes
            )
        )
      : [];

  try {
    const result = await sessionApi[
      sent.operation
    ](
      sent.body
    );

    if (
      result.session.sessionId !==
      sent.body.sessionId
    ) {
      throw new Error(
        "Unexpected session confirmation."
      );
    }

    storageRemove(previousKey);

    pending = null;

    installSession(
      result.session,
      false
    );

    if (
      sent.operation === "save" &&
      result.session.status === "active"
    ) {
      for (const item of emptySelections) {
        if (
          !draft.observations[item.skillId]
        ) {
          draft.observations[item.skillId] =
            item;

          draft.selectedSkillIds.push(
            item.skillId
          );
        }
      }

      if (
        draft.selectedSkillIds.includes(
          previouslySelected
        )
      ) {
        activeSkillId = previouslySelected;
      }

      if (emptySelections.length) {
        persistDraft();
      }

      selectTab("skills");
    }

    if (sent.operation === "start") {
      selectTab("skills");
    }

    if (sent.operation === "finish") {
      selectTab("review");
    }

    if (sent.operation === "reopen") {
      selectTab("skills");
    }

    const messages = {
      start: "Session started.",

      save: "All observations and session information saved.",

      finish: "Session saved and finished.",

      reopen: "Session reopened for editing.",
    };

    showMessage(
      "ok",

      result.duplicate
        ? "The previous request was already saved. No duplicate was created."
        : `✓ ${messages[sent.operation]}`
    );

    scrollTop();
  } catch (error) {
    if (
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status)
    ) {
      pending = null;

      persistDraft();

      if (error.status === 409) {
        conflict = true;
      }

      throw error;
    }

    persistDraft();

    throw new Error(
      `Save not confirmed: ${error.message} ` +
      "Your draft and original request have been retained. Use Retry original request."
    );
  }
}

async function sendMutation(
  operation,
  body
) {
  if (busy || pending || conflict) {
    return;
  }

  pending = {
    operation,

    body,
  };

  persistDraft();

  await run(
    submitPending,

    operation === "finish"
      ? "Saving and finishing session…"
      : "Saving session…"
  );
}

async function startSession(event) {
  event.preventDefault();

  if (
    !newSessionMode ||
    !editable()
  ) {
    return;
  }

  const information =
    validateInformation();

  if (!information) {
    return;
  }

  await sendMutation(
    "start",

    {
      sessionId: draft.sessionId,

      requestId: createRequestId(),

      information,
    }
  );
}

async function saveSession(
  finish = false
) {
  if (
    !session ||
    !editable()
  ) {
    return;
  }

  const information =
    validateInformation();

  if (!information) {
    return;
  }

  let body;

  try {
    body = createSaveBody(
      information
    );
  } catch (error) {
    showMessage(
      "err",
      error.message
    );

    scrollTop();

    return;
  }

  if (finish && activeTab !== "review") {
    selectTab("review");

    showMessage(
      "warn",
      "Review your observations and press Finish session again to confirm."
    );

    scrollTop();

    return;
  }

  if (finish) {
    const confirmed = window.confirm(
      `Save ${body.observations.length} observations and finish this session?\n\n` +
      "You can reopen it later if corrections are needed."
    );

    if (!confirmed) {
      return;
    }
  }

  await sendMutation(
    finish ? "finish" : "save",

    body
  );
}

async function reopenSession() {
  if (
    busy ||
    !session ||
    session.status !== "finished" ||
    pending ||
    conflict
  ) {
    return;
  }

  if (
    !window.confirm(
      "Reopen this finished session for editing?"
    )
  ) {
    return;
  }

  await sendMutation(
    "reopen",

    {
      sessionId: session.sessionId,

      requestId: createRequestId(),

      expectedRevision: session.revision,
    }
  );
}

/* ---------- Recovery ---------- */

async function checkServer() {
  if (!draft || busy) {
    return;
  }

  await run(
    async () => {
      const result = await sessionApi.get(
        draft.sessionId
      );

      const remote = result.session;

      showMessage(
        "warn",

        `Google Sheets contains revision ${remote.revision}, ` +
        `${remote.observations.length} observations, ` +
        `status ${remote.status}. ` +
        "Retry the original request to confirm it, or download your draft before discarding it."
      );

      if (
        pending &&
        remote.revision !== draft.baseRevision
      ) {
        $("conflictPanel").hidden = false;

        $("downloadBtn").hidden = false;
      }
    },

    "Checking Google Sheets…"
  );
}

function downloadDraft() {
  if (!draft) {
    return;
  }

  const blob = new Blob(
    [
      JSON.stringify(
        {
          draft,
          pending,
          activeSkillId,
        },
        null,
        2
      ),
    ],

    {
      type: "application/json",
    }
  );

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;

  link.download =
    `${draft.sessionId}-draft.json`;

  link.click();

  setTimeout(
    () => URL.revokeObjectURL(url),
    1000
  );
}

async function discardAndReload() {
  if (!draft || busy) {
    return;
  }

  if (
    !window.confirm(
      "Discard the local draft and load Google Sheets instead?"
    )
  ) {
    return;
  }

  const id = draft.sessionId;

  const key = draftStorageKey();

  await run(
    async () => {
      const result = await sessionApi.get(
        id
      );

      if (!storageRemove(key)) {
        throw new Error(
          "The local draft could not be removed."
        );
      }

      installSession(
        result.session,
        false
      );

      showMessage(
        "ok",
        "Loaded the latest saved session."
      );
    },

    "Reloading session…"
  );
}

/* ---------- Skill selection ---------- */

function skillLabel(skill) {
  return skill.source === "weekly"
    ? `Weekly · ${skill.name}`
    : `${skill.section} · ${skill.name}`;
}

function updateAvailableSkills() {
  if (!draft) {
    return;
  }

  const source = $("skillSource").value;

  const query = $("skillSearch").value;

  const sources = source === "all"
    ? ["weekly", "monthly"]
    : [source];

  const available = sources
    .flatMap(
      (item) => searchSkills(item, query)
    )
    .filter(
      (skill) =>
        !draft.selectedSkillIds.includes(
          skill.id
        )
    );

  const select = $("availableSkills");

  select.replaceChildren();

  const groups = new Map();

  for (const skill of available) {
    const groupName =
      skill.source === "weekly"
        ? "Weekly"
        : `Monthly · ${skill.section}`;

    if (!groups.has(groupName)) {
      const group =
        document.createElement("optgroup");

      group.label = groupName;

      groups.set(groupName, group);

      select.appendChild(group);
    }

    const option = new Option(
      skill.name,

      skill.id
    );

    groups.get(groupName)
      .appendChild(option);
  }

  if (!available.length) {
    select.add(
      new Option(
        "No matching skills",
        ""
      )
    );
  }

  $("addSkillBtn").disabled =
    !editable() || !available.length;
}

function addSkill(id, render = true) {
  if (
    !editable() ||
    !session ||
    !getSkillById(id)
  ) {
    return;
  }

  if (draft.observations[id]) {
    activeSkillId = id;

    if (render) {
      renderSkills();
    }

    return;
  }

  const existing = session.observations.find(
    (item) => item.skillId === id
  );

  if (
    existing &&
    draft.deletedObservationIds.includes(
      existing.observationId
    )
  ) {
    draft.deletedObservationIds =
      draft.deletedObservationIds.filter(
        (item) =>
          item !== existing.observationId
      );

    draft.observations[id] = {
      observationId:
        existing.observationId,

      skillId: existing.skillId,

      source: existing.source,

      taps: [...existing.taps],

      notes: existing.notes,
    };
  } else {
    draft.observations[id] =
      createObservationDraft(id);
  }

  draft.selectedSkillIds.push(id);

  activeSkillId = id;

  markDirty();

  if (render) {
    renderSkills();
  }
}

function addFavourites() {
  if (!editable()) {
    return;
  }

  let ids = [];

  try {
    ids = JSON.parse(
      storageRead("guideFavourites") ||
      "[]"
    );
  } catch {
    ids = [];
  }

  if (!Array.isArray(ids)) {
    ids = [];
  }

  const valid = ids.filter(
    (id) => Boolean(getSkillById(id))
  );

  if (!valid.length) {
    showMessage(
      "warn",
      "No favourite skills found. Add favourites in the skill guide first."
    );

    scrollTop();

    return;
  }

  for (const id of valid) {
    addSkill(id, false);
  }

  renderSkills();
}

function removeSkill(id) {
  if (
    !editable() ||
    !draft.observations[id]
  ) {
    return;
  }

  const item = draft.observations[id];

  const skill = getSkillById(id);

  const saved = session.observations.some(
    (observation) =>
      observation.observationId ===
        item.observationId
  );

  const confirmed = window.confirm(
    saved
      ? `Mark "${skill.name}" for deletion?\n\n` +
        "The saved observation will be soft-deleted when you save the session."
      : `Remove "${skill.name}" and its unsaved actions and notes?`
  );

  if (!confirmed) {
    return;
  }

  if (
    saved &&
    !draft.deletedObservationIds.includes(
      item.observationId
    )
  ) {
    draft.deletedObservationIds.push(
      item.observationId
    );
  }

  delete draft.observations[id];

  draft.selectedSkillIds =
    draft.selectedSkillIds.filter(
      (skillId) => skillId !== id
    );

  if (activeSkillId === id) {
    activeSkillId =
      draft.selectedSkillIds[0] ?? null;
  }

  markDirty();

  renderSkills();

  if (activeTab === "review") {
    renderReview();
  }
}

function renderSelectedSkills() {
  $("selectedSkills").innerHTML =
    draft.selectedSkillIds.map((id) => {
      const skill = getSkillById(id);

      const item = draft.observations[id];

      const hasData = hasObservation(
        item.taps,
        item.notes
      );

      return `
        <button
          type="button"
          data-select-skill="${esc(id)}"
          class="${id === activeSkillId ? "active" : ""}
                 ${hasData ? "recorded" : ""}"
          aria-pressed="${id === activeSkillId}"
        >
          ${hasData ? "✓ " : ""}
          ${esc(skillLabel(skill))}
          (${item.taps.length})
        </button>
      `;
    }).join("");
}

function selectSkill(id) {
  if (
    busy ||
    !draft?.observations[id]
  ) {
    return;
  }

  activeSkillId = id;

  if (editable()) {
    persistDraft();
  }

  renderSkills();
}

/* ---------- Skill observation editor ---------- */

function renderSkills() {
  if (!draft || !session) {
    return;
  }

  updateAvailableSkills();

  renderSelectedSkills();

  const root = $("skillEditor");

  if (!activeSkillId) {
    root.innerHTML = `
      <div class="card empty">
        Select a weekly or monthly skill to start recording.
      </div>
    `;

    return;
  }

  const skill = getSkillById(
    activeSkillId
  );

  const item =
    draft.observations[activeSkillId];

  if (!skill || !item) {
    return;
  }

  root.innerHTML = `
    <section class="card">

      <div class="skill-name">

        <div>

          <div class="skill-section">
            ${esc(skill.source)}
            ·
            ${esc(skill.section)}
          </div>

          <h2>${esc(skill.name)}</h2>

        </div>

        ${
          session.status === "active"
            ? `
              <button
                type="button"
                class="danger"
                data-remove="${esc(skill.id)}"
              >
                Remove
              </button>
            `
            : ""
        }

      </div>

      ${
        skill.note
          ? `
            <div class="skill-note">
              ${rich(skill.note)}
            </div>
          `
          : ""
      }

      <details open>

        <summary>
          📖 Scoring descriptions
        </summary>

        ${getSkillLevels(skill.id).map(
          ({ points, description }) => `
            <div class="rubric-item c${points}">
              <strong>${points} points:</strong>
              ${rich(description)}
            </div>
          `
        ).join("")}

      </details>

    </section>

    <section class="card">

      <div class="section-heading">

        <h3>⚽ Record actions</h3>

        <span
          id="counterTotal"
          class="badge"
        ></span>

      </div>

      <div class="tap-grid">

        ${[0, 1, 2, 3].map(
          (point) => `
            <button
              type="button"
              class="c${point}"
              data-point="${point}"
            >
              ${point}
              <small id="count${point}"></small>
            </button>
          `
        ).join("")}

      </div>

      <div
        id="counterMetrics"
        class="metrics"
      ></div>

      <div
        id="counterCoverage"
        class="coverage"
      ></div>

      <div
        id="counterHistory"
        class="action-history"
      ></div>

      <div class="counter-controls">

        <button
          type="button"
          id="undoAction"
        >
          ↶ Undo last
        </button>

        <button
          type="button"
          id="resetActions"
          class="danger"
        >
          Reset actions
        </button>

      </div>

      <div
        id="counterLimit"
        class="message warn"
        hidden
      ></div>

    </section>

    <section class="card">

      <h3>📝 Observation notes</h3>

      <textarea
        id="observationNotes"
        rows="5"
        maxlength="${MAX_NOTES_LENGTH}"
        placeholder="Describe specific situations…"
      >${esc(item.notes)}</textarea>

      <p
        id="observationHint"
        class="subtle"
      ></p>

    </section>
  `;

  $("observationNotes").disabled =
    !editable();

  const removeButton =
    root.querySelector("[data-remove]");

  if (removeButton) {
    removeButton.disabled = !editable();
  }

  updateCounter();
}

function updateCounter() {
  if (
    !draft ||
    !activeSkillId ||
    !$("counterMetrics")
  ) {
    return;
  }

  const item =
    draft.observations[activeSkillId];

  if (!item) {
    return;
  }

  const st = calculateStatistics(
    item.taps
  );

  const score = scoreForSource(
    item.source,
    st
  );

  $("counterTotal").textContent =
    `${st.actions} actions`;

  for (const point of [0, 1, 2, 3]) {
    $(`count${point}`).textContent =
      `${st.counts[point]} recorded`;
  }

  $("counterMetrics").innerHTML = [
    metric(
      "Percentage",

      formatPercentage(st.percentage),

      true
    ),

    metric(
      item.source === "weekly"
        ? "Weekly average (0–3)"
        : "Monthly rating (1–5)",

      formatNumber(score),

      true
    ),

    metric(
      "Points",
      `${st.points} / ${st.maxPoints}`
    ),

    metric(
      "3-point actions",
      formatPercentage(st.highQualityRate)
    ),

    metric(
      "At least 2 points",
      formatPercentage(st.atLeastTwoRate)
    ),

    metric(
      "0-point actions",
      formatPercentage(st.zeroPointRate)
    ),

    metric(
      "Below 2 points",
      formatPercentage(st.belowTwoRate)
    ),

    metric(
      "Average",
      formatNumber(st.average)
    ),

    metric(
      "Variation (SD)",
      formatNumber(st.standardDeviation)
    ),
  ].join("");

  $("counterCoverage").style.borderLeft =
    `4px solid ${st.coverage.color}`;

  $("counterCoverage").innerHTML = `
    <strong>
      ${esc(st.coverage.label)}
    </strong>

    · ${esc(st.consistency.label)}

    <br>

    ${esc(st.consistency.description)}

    <br>

    <span class="subtle">
      Coverage describes observation volume,
      not statistical confidence.
    </span>
  `;

  $("counterHistory").innerHTML =
    item.taps.slice(-30).map(
      (point) => `
        <span class="c${point}">
          ${point}
        </span>
      `
    ).join("");

  $("undoAction").disabled =
    !editable() ||
    !item.taps.length;

  $("resetActions").disabled =
    !editable() ||
    !item.taps.length;

  $("skillEditor")
    .querySelectorAll("[data-point]")
    .forEach((button) => {
      button.disabled =
        !editable() ||
        item.taps.length >= MAX_ACTIONS;
    });

  $("counterLimit").hidden =
    item.taps.length < MAX_ACTIONS;

  $("counterLimit").textContent =
    `Maximum ${MAX_ACTIONS} actions reached.`;

  $("observationHint").textContent =
    `${item.notes.length} / ${MAX_NOTES_LENGTH} characters · ` +
    (
      !item.taps.length &&
      item.notes.trim()
        ? "Notes only · no score"
        : "Actions or notes are required for saving."
    );
}

function recordAction(point) {
  if (
    !editable() ||
    !activeSkillId ||
    !isValidActionPoint(point)
  ) {
    return;
  }

  const item =
    draft.observations[activeSkillId];

  if (
    !item ||
    item.taps.length >= MAX_ACTIONS
  ) {
    return;
  }

  item.taps.push(point);

  markDirty();

  updateCounter();

  renderSelectedSkills();
}

function undoAction() {
  if (!editable() || !activeSkillId) {
    return;
  }

  const item =
    draft.observations[activeSkillId];

  if (!item?.taps.length) {
    return;
  }

  item.taps.pop();

  markDirty();

  updateCounter();

  renderSelectedSkills();
}

function resetActions() {
  if (!editable() || !activeSkillId) {
    return;
  }

  const item =
    draft.observations[activeSkillId];

  if (!item?.taps.length) {
    return;
  }

  if (
    !window.confirm(
      "Reset all actions for this skill? Notes will be kept."
    )
  ) {
    return;
  }

  item.taps = [];

  markDirty();

  updateCounter();

  renderSelectedSkills();
}

function updateObservationNotes(value) {
  if (
    !editable() ||
    !activeSkillId
  ) {
    return;
  }

  const item =
    draft.observations[activeSkillId];

  if (!item) {
    return;
  }

  item.notes = value;

  markDirty();

  updateCounter();

  renderSelectedSkills();
}

/* ---------- Review ---------- */

function statisticsCard(
  title,
  observations
) {
  const st = aggregateStatistics(
    observations
  );

  return `
    <section class="card">

      <h3>${esc(title)}</h3>

      <div class="metrics">

        ${metric(
          "Observations",
          observations.length
        )}

        ${metric(
          "Actions",
          st.actions
        )}

        ${metric(
          "Action-weighted percentage",
          formatPercentage(st.percentage),
          true
        )}

      </div>

    </section>
  `;
}

function observationCard(item) {
  const skill = getSkillById(
    item.skillId
  );

  const st = calculateStatistics(
    item.taps
  );

  const score = scoreForSource(
    item.source,
    st
  );

  const recorded = hasObservation(
    item.taps,
    item.notes
  );

  return `
    <section
      class="card review-observation ${item.source}"
    >

      <div class="review-label">
        ${esc(item.source)}
        ·
        ${esc(skill.section)}
      </div>

      <h3>${esc(skill.name)}</h3>

      ${
        recorded
          ? `
            <div class="metrics">

              ${metric(
                "Actions",
                st.actions
              )}

              ${metric(
                "Percentage",
                formatPercentage(st.percentage)
              )}

              ${metric(
                item.source === "weekly"
                  ? "Average / 3"
                  : "Rating / 5",

                formatNumber(score)
              )}

            </div>

            <p class="subtle">
              ${esc(st.coverage.label)}
              · ${esc(st.consistency.label)}
            </p>
          `
          : `
            <p class="subtle">
              No actions or notes.
              New empty selections are not saved.
            </p>
          `
      }

      ${
        item.notes
          ? `
            <p class="preserve">${esc(item.notes)}</p>
          `
          : ""
      }

      ${
        session.status === "active"
          ? `
            <div class="row">

              <button
                type="button"
                data-edit="${esc(item.skillId)}"
              >
                Edit observation
              </button>

              <button
                type="button"
                class="danger"
                data-remove="${esc(item.skillId)}"
              >
                Remove
              </button>

            </div>
          `
          : ""
      }

    </section>
  `;
}

function renderReview() {
  if (!session || !draft) {
    return;
  }

  const information = draft.information;

  const selected = draft.selectedSkillIds
    .map(
      (id) => draft.observations[id]
    );

  const observations = selected.filter(
    (item) =>
      hasObservation(
        item.taps,
        item.notes
      )
  );

  const weekly = observations.filter(
    (item) => item.source === "weekly"
  );

  const monthly = observations.filter(
    (item) => item.source === "monthly"
  );

  const totalActions = observations.reduce(
    (sum, item) =>
      sum + item.taps.length,

    0
  );

  const deleted = session.observations.filter(
    (item) =>
      draft.deletedObservationIds.includes(
        item.observationId
      )
  );

  const details = [
    ["Date", information.date],

    ["Type", information.type],

    ["Opponent", information.opponent],

    ["Opponent level", information.opponentLevel],

    ["Position", information.position],

    [
      "Duration",

      information.durationMinutes
        ? `${information.durationMinutes} minutes`
        : "",
    ],

    ["Location", information.location],

    ["Training focus", information.trainingFocus],

    ["Session notes", information.sessionNotes],

    ["Video analysis", information.videoAnalysis],

    ["Video URL", information.videoUrl],

    ["Video notes", information.videoNotes],

    ["Player rating", information.playerRating],

    ["Player enjoyment", information.playerEnjoyment],

    ["Player strengths", information.playerStrengths],

    [
      "Player improvements",
      information.playerImprovements,
    ],

    [
      "Player reflection",
      information.playerReflection,
    ],
  ];

  $("reviewContent").innerHTML = `
    <section class="card">

      <h3>📋 Session review</h3>

      <div class="metrics">

        ${metric(
          "Observations",
          observations.length,
          true
        )}

        ${metric(
          "Total actions",
          totalActions,
          true
        )}

        ${metric(
          "Notes only",

          observations.filter(
            (item) => !item.taps.length
          ).length
        )}

      </div>

      <p class="subtle">
        Weekly and monthly results are shown separately.
        Action totals may include different skills
        recorded during the same football situation.
      </p>

      ${details.filter(
        ([, value]) =>
          value !== "" &&
          value != null
      ).map(
        ([label, value]) => `
          <p class="preserve"><b>${esc(label)}:</b> ${esc(value)}</p>
        `
      ).join("")}

    </section>

    ${
      weekly.length
        ? statisticsCard(
          "Weekly observations",
          weekly
        )
        : ""
    }

    ${
      monthly.length
        ? statisticsCard(
          "Monthly observations",
          monthly
        )
        : ""
    }

    ${
      selected.length
        ? selected.map(
          observationCard
        ).join("")
        : `
          <div class="card empty">
            No skills selected.
          </div>
        `
    }

    ${deleted.map((item) => `
      <section class="card review-observation deleted">

        <h3>
          Pending deletion:
          ${esc(item.skill.name)}
        </h3>

        <p>
          This observation will be soft-deleted
          when the session is saved.
        </p>

        <button
          type="button"
          data-restore="${esc(item.skillId)}"
        >
          Undo deletion
        </button>

      </section>
    `).join("")}

    ${
      session.status === "active"
        ? `
          <section class="card">

            <p>
              <b>Save all:</b>
              Saves changes and keeps the session active.
            </p>

            <p>
              <b>Finish session:</b>
              Saves changes and closes the session.
            </p>

          </section>
        `
        : ""
    }
  `;

  updateControls();
}

/* ---------- History ---------- */

function hasStoredDraft(id) {
  if (!isValidSessionId(id)) {
    return false;
  }

  return storageRead(
    sessionDraftKey(id)
  ) !== null;
}

function renderHistory() {
  const query = $("historySearch")
    .value
    .trim()
    .toLowerCase();

  const filter = $("historyFilter").value;

  const items = historyItems.filter(
    (item) => {
      const searchText = [
        item.date,
        item.title,
        item.type,
        item.opponent,
        item.position,
        item.source,
        item.status,
      ].filter(Boolean)
        .join(" ")
        .toLowerCase();

      return (
        searchText.includes(query) &&
        (
          historicalMode ||
          filter === "all" ||
          item.status === filter
        )
      );
    }
  );

  $("historyFilter").hidden =
    historicalMode;

  $("historyTitle").textContent =
    historicalMode
      ? `Historical sessions (${items.length})`
      : `Session history (${items.length})`;

  if (!items.length) {
    $("historyList").innerHTML = `
      <div class="card empty">
        ${
          historicalMode
            ? "No historical observations found."
            : "No matching sessions. Start a new session."
        }
      </div>
    `;

    return;
  }

  $("historyList").innerHTML =
    items.map((item) => {
      const historical =
        item.status === "historical";

      const title = historical
        ? `${item.source} · ${item.date}`
        : item.title ||
          `${item.type} · ${item.date}`;

      const hasDraft =
        !historical &&
        hasStoredDraft(item.sessionId);

      return `
        <section
          class="card history-card ${esc(item.status)}"
        >

          <div class="history-top">

            <div>

              <h3>${esc(title)}</h3>

              <div class="subtle">

                ${esc([
                  item.date,

                  item.type,

                  item.opponent,

                  item.position,
                ].filter(Boolean).join(" · "))}

              </div>

            </div>

            <span class="badge ${esc(item.status)}">
              ${esc(item.status)}
            </span>

          </div>

          <div class="history-meta">

            <span>
              ${item.totalObservations} observations
            </span>

            ${
              historical
                ? `
                  <span>
                    ${item.withNotes} with notes
                  </span>
                `
                : `
                  <span>
                    ${item.totalActions} actions
                  </span>

                  <span>
                    ${item.weeklyObservations} weekly
                  </span>

                  <span>
                    ${item.monthlyObservations} monthly
                  </span>
                `
            }

            ${
              hasDraft
                ? `
                  <span class="badge draft">
                    Local draft
                  </span>
                `
                : ""
            }

          </div>

          ${
            historical
              ? `
                <button
                  type="button"
                  data-legacy-date="${esc(item.date)}"
                  data-legacy-source="${esc(item.source)}"
                >
                  View historical entries
                </button>
              `
              : `
                <div class="subtle">
                  Created ${esc(formatTime(item.createdAt))}
                  · ${esc(item.sessionId.slice(-8))}
                </div>

                <br>

                <button
                  type="button"
                  class="primary"
                  data-open="${esc(item.sessionId)}"
                >
                  ${
                    item.status === "active"
                      ? "Resume session"
                      : "View session"
                  }
                </button>
              `
          }

        </section>
      `;
    }).join("");
}

async function loadHistory(
  historical = false
) {
  if (!canNavigate()) {
    return;
  }

  await run(
    async () => {
      const result = historical
        ? await sessionApi.historical()
        : await sessionApi.list();

      historicalMode = historical;

      historyItems = result.sessions;

      $("historySearch").value = "";

      $("historyFilter").value = "all";

      showView("history");

      renderHistory();

      scrollTop();
    },

    historical
      ? "Loading historical observations…"
      : "Loading session history…"
  );
}

/* ---------- Historical view ---------- */

async function openHistorical(
  source,
  date
) {
  await run(
    async () => {
      const result =
        await sessionApi.historicalGet(
          source,
          date
        );

      $("legacyContent").innerHTML = `
        <section class="card">

          <span class="badge historical">
            Historical · read-only
          </span>

          <h2>
            ${esc(source)}
            ·
            ${esc(date)}
          </h2>

          <p class="subtle">
            Historical observations have no reliable
            session IDs. Entries are grouped by source
            and date and may represent multiple sessions.
          </p>

          <button
            type="button"
            id="backHistorical"
          >
            ← Historical sessions
          </button>

        </section>

        ${result.entries.map(
          (entry) => `
            <section class="card">

              <div class="skill-section">
                ${esc(entry.section)}
              </div>

              <h3>${esc(entry.skill)}</h3>

              <div class="metrics">

                ${metric(
                  "Actions",
                  entry.actions ?? "–"
                )}

                ${metric(
                  "Percentage",

                  Number.isFinite(entry.percentage) &&
                  entry.percentage >= 0 &&
                  entry.percentage <= 100
                    ? formatPercentage(
                      entry.percentage
                    )
                    : "–"
                )}

                ${metric(
                  "Score",
                  entry.score ?? "–"
                )}

              </div>

              <p class="preserve">${esc(
                entry.notes || "No notes."
              )}</p>

            </section>
          `
        ).join("")}

        ${
          result.saved?.analysis
            ? analysisHtml(
              result.saved.analysis
            )
            : ""
        }
      `;

      $("backHistorical").onclick =
        () => loadHistory(true);

      showView("legacy");

      scrollTop();
    },

    "Loading historical session…"
  );
}

/* ---------- AI analysis ---------- */

function analysisList(items) {
  if (
    !Array.isArray(items) ||
    !items.length
  ) {
    return `
      <p class="subtle">
        Nothing noted.
      </p>
    `;
  }

  return `
    <ul class="analysis-list">

      ${items.map(
        (item) => `
          <li>${esc(item)}</li>
        `
      ).join("")}

    </ul>
  `;
}

function analysisHtml(analysis) {
  return `
    <section class="card">

      <h3>Summary</h3>

      <p class="preserve">${esc(analysis.summary)}</p>

    </section>

    <section class="card analysis-good">

      <h3>💪 Strengths</h3>

      ${analysisList(
        analysis.strengths
      )}

    </section>

    <section class="card analysis-improve">

      <h3>🎯 Areas for improvement</h3>

      ${analysisList(
        analysis.weaknesses
      )}

    </section>

    <section class="card analysis-focus">

      <div class="review-label">
        Main focus · next 1–2 weeks
      </div>

      <h3>
        ${esc(analysis.main_focus?.area)}
      </h3>

      <p>
        ${esc(analysis.main_focus?.why)}
      </p>

      <p>
        <b>Try:</b>
        ${esc(analysis.main_focus?.ideas)}
      </p>

    </section>

    <section class="card analysis-secondary">

      <div class="review-label">
        Secondary focus
      </div>

      <h3>
        ${esc(analysis.secondary_focus?.area)}
      </h3>

      <p>
        ${esc(analysis.secondary_focus?.why)}
      </p>

      <p>
        <b>Try:</b>
        ${esc(analysis.secondary_focus?.ideas)}
      </p>

    </section>
  `;
}

function renderAnalysis() {
  if (!session) {
    return;
  }

  const saved = analysisView?.saved;

  $("analyzeBtn").textContent =
    saved
      ? "Generate new analysis"
      : "Generate analysis";

  if (session.status !== "finished") {
    $("analysisStatus").innerHTML = `
      <p class="message warn">
        Finish this session before generating
        an AI analysis.
      </p>
    `;
  } else if (analysisView?.stale) {
    $("analysisStatus").innerHTML = `
      <p class="message warn">
        This session has changed since the
        previous analysis.
      </p>
    `;
  } else {
    $("analysisStatus").textContent = "";
  }

  if (!saved) {
    $("analysisContent").innerHTML = `
      <section class="card empty">
        ${
          analysisView
            ? "No saved analysis for this session."
            : "Press Refresh to load analysis history."
        }
      </section>
    `;

    return;
  }

  const history = analysisView.history ?? [];

  $("analysisContent").innerHTML = `
    <section class="card">

      <div class="subtle">

        Analyzed ${esc(formatTime(saved.analyzedAt))}

        · ${saved.observationCount} observations

        · Revision ${saved.revision}

      </div>

    </section>

    ${analysisHtml(saved.analysis)}

    ${
      history.length > 1
        ? `
          <section class="card">

            <h3>
              Previous analyses (${history.length - 1})
            </h3>

            ${history.slice(1).map(
              (record) => `
                <details>

                  <summary>
                    ${esc(formatTime(record.analyzedAt))}
                    · Revision ${record.revision}
                  </summary>

                  ${analysisHtml(
                    record.analysis
                  )}

                </details>
              `
            ).join("")}

          </section>
        `
        : ""
    }
  `;
}

async function loadAnalysis() {
  if (!session || busy) {
    return;
  }

  await run(
    async () => {
      analysisView =
        await sessionApi.analysis(
          session.sessionId
        );

      renderAnalysis();
    },

    "Loading session analysis…"
  );
}

async function generateAnalysis() {
  if (
    busy ||
    !session ||
    session.status !== "finished"
  ) {
    return;
  }

  const force = Boolean(
    analysisView?.saved
  );

  const confirmed = window.confirm(
    "Send this session's observation notes, scores, relevant session information and player reflections to Anthropic for analysis?\n\nAI usage may incur a cost."
  );

  if (!confirmed) {
    return;
  }

  await run(
    async () => {
      analysisView =
        await sessionApi.analyze(
          session.sessionId,

          session.revision,

          force
        );

      renderAnalysis();

      showMessage(
        "ok",

        analysisView.cached
          ? "Existing analysis loaded."
          : "✓ Analysis saved to Session analysis."
      );

      scrollTop();
    },

    "Generating AI analysis…"
  );
}

/* ---------- Event listeners ---------- */

$("newBtn").onclick =
  openNewSession;

$("historyBtn").onclick =
  () => loadHistory(false);

$("legacyBtn").onclick =
  () => loadHistory(true);

$("refreshBtn").onclick =
  () => loadHistory(historicalMode);

$("historySearch").oninput =
  renderHistory;

$("historyFilter").onchange =
  renderHistory;

$("historyList").onclick = (event) => {
  const button = event.target.closest(
    "button"
  );

  if (!button || busy) {
    return;
  }

  if (button.dataset.open) {
    openSession(button.dataset.open);

    return;
  }

  if (button.dataset.legacyDate) {
    openHistorical(
      button.dataset.legacySource,

      button.dataset.legacyDate
    );
  }
};

form.addEventListener(
  "submit",
  startSession
);

form.addEventListener(
  "input",
  updateInformation
);

document
  .querySelectorAll("[data-tab]")
  .forEach((button) => {
    button.onclick = () => {
      if (busy) {
        return;
      }

      const tab = button.dataset.tab;

      selectTab(tab);

      if (
        tab === "analysis" &&
        !analysisView
      ) {
        loadAnalysis();
      }
    };
  });

$("skillSource").onchange =
  updateAvailableSkills;

$("skillSearch").oninput =
  updateAvailableSkills;

$("addSkillBtn").onclick = () => {
  const id = $("availableSkills").value;

  if (id) {
    addSkill(id);
  }
};

$("addFavouritesBtn").onclick =
  addFavourites;

$("selectedSkills").onclick = (event) => {
  const button = event.target.closest(
    "[data-select-skill]"
  );

  if (button) {
    selectSkill(
      button.dataset.selectSkill
    );
  }
};

$("skillEditor").onclick = (event) => {
  const button = event.target.closest(
    "button"
  );

  if (!button || button.disabled) {
    return;
  }

  if (button.dataset.point !== undefined) {
    recordAction(
      Number(button.dataset.point)
    );

    return;
  }

  if (button.dataset.remove) {
    removeSkill(
      button.dataset.remove
    );

    return;
  }

  if (button.id === "undoAction") {
    undoAction();
  }

  if (button.id === "resetActions") {
    resetActions();
  }
};

$("skillEditor").oninput = (event) => {
  if (
    event.target.id === "observationNotes"
  ) {
    updateObservationNotes(
      event.target.value
    );
  }
};

$("reviewContent").onclick = (event) => {
  const button = event.target.closest(
    "button"
  );

  if (!button || button.disabled) {
    return;
  }

  if (button.dataset.edit) {
    activeSkillId = button.dataset.edit;

    selectTab("skills");

    scrollTop();

    return;
  }

  if (button.dataset.remove) {
    removeSkill(
      button.dataset.remove
    );

    return;
  }

  if (button.dataset.restore) {
    addSkill(
      button.dataset.restore,
      false
    );

    renderReview();
  }
};

$("reviewBtn").onclick = () => {
  selectTab("review");

  scrollTop();
};

$("saveBtn").onclick =
  () => saveSession(false);

$("finishBtn").onclick =
  () => saveSession(true);

$("reopenBtn").onclick =
  reopenSession;

$("retryBtn").onclick =
  () => run(
    submitPending,
    "Retrying original request…"
  );

$("checkServerBtn").onclick =
  checkServer;

$("downloadBtn").onclick =
  downloadDraft;

$("reloadBtn").onclick =
  discardAndReload;

$("analyzeBtn").onclick =
  generateAnalysis;

$("analysisRefreshBtn").onclick =
  loadAnalysis;

/* ---------- Cross-tab draft protection ---------- */

window.addEventListener(
  "storage",

  (event) => {
    if (
      !draft ||
      currentView !== "editor" ||
      event.key !== draftStorageKey()
    ) {
      return;
    }

    if (busy) {
      return;
    }

    conflict = true;

    showMessage(
      "warn",
      "This session draft changed in another browser tab. Download your local draft before reloading."
    );

    updateControls();
  }
);

/* ---------- Navigation protection ---------- */

window.addEventListener(
  "beforeunload",

  (event) => {
    if (
      busy ||
      (
        storageFailed &&
        (dirty || pending)
      )
    ) {
      event.preventDefault();

      event.returnValue = "";
    }
  }
);

/* ---------- Initialize ---------- */

initializeForm();

loadHistory(false);