import {
  SESSION_TYPES,
  OPPONENT_LEVELS,
  PLAYING_POSITIONS,
  VIDEO_ANALYSIS_OPTIONS,
  SESSION_VERSION,
  createSessionId,
  createRequestId,
  createSessionDraft,
  createObservationDraft,
  prepareSessionInformation,
  sessionDraftKey,
  localSessionDate,
  isValidSessionId,
  isValidObservationId,
  isValidRequestId,
} from "/shared/session.js";

import {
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
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
  hasObservation,
} from "/shared/observation.js";

import {
  guideDrafts,
  importGuideDraft,
  confirmGuideImports,
  oldLiveDraft,
  recoverOldLiveDraft,
  confirmLiveRecovery,
  downloadJSON,
  downloadOldDrafts,
} from "/draft-recovery.js";

import {
  api,
} from "/api.js";

/* ---------- Helpers ---------- */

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
    ? roundNumber(value, 2)
    : "–";

const NEW_KEY = "learning4kids:new-session:v1";

const form = $("informationForm");

let session = null;
let draft = null;
let pending = null;
let items = [];
let dirty = false;
let busy = false;
let conflict = false;
let storageFailed = false;
let activeTab = "information";
let storageSnapshot = null;
let storageKey = null;

function message(text = "", kind = "ok") {
  $("message").textContent = text;

  $("message").className = `message ${kind}`;

  $("message").hidden = !text;
}

function warning(text) {
  $("storageWarning").textContent = text;

  $("storageWarning").hidden = false;
}

function showView(view) {
  for (const name of ["history", "editor", "legacy"]) {
    $(`${name}View`).hidden = name !== view;
  }

  window.scrollTo(0, 0);
}

function editable() {
  return Boolean(
    draft &&
    !busy &&
    !pending &&
    !conflict &&
    (!session || session.status === "active")
  );
}

function controls() {
  const locked = !editable();

  const finished = session?.status === "finished";

  for (const id of [
    "newBtn",
    "historyBtn",
    "activeBtn",
    "refreshBtn",
    "backBtn",
  ]) {
    $(id).disabled = busy;
  }

  $("historyList").inert = busy;

  $("informationFields").disabled = locked;

  $("createBtn").hidden = Boolean(session);

  $("createBtn").disabled = locked;

  $("editorTabs").hidden = !session;

  $("sessionActions").hidden = !session;

  $("skillSelector").hidden = locked;

  $("saveBtn").hidden = finished;
  $("finishBtn").hidden = finished;
  $("reviewBtn").hidden = finished;

  $("saveBtn").disabled = locked;
  $("finishBtn").disabled = locked;
  $("reviewBtn").disabled = busy;

  $("reopenBtn").hidden = !finished;

  $("reopenBtn").disabled =
    busy || conflict || Boolean(pending);

  $("analysisLink").hidden = !finished;

  $("recoveryPanel").hidden = !pending && !conflict;

  $("retryBtn").hidden = !pending || conflict;

  $("retryBtn").disabled = busy;

  $("reloadBtn").disabled = busy;
  $("downloadBtn").disabled = busy;

  $("recoveryText").textContent = conflict
    ? "Your local draft conflicts with saved data. Download it before reloading."
    : "The previous save was not confirmed. Retry the original request.";

  $("draftStatus").textContent =
    busy
      ? "Working…"
      : conflict
        ? "Draft conflict"
        : pending
          ? "Save not confirmed"
          : dirty
            ? storageFailed
              ? "Unsaved · storage unavailable"
              : "Unsaved · draft on device"
            : session
              ? "✓ Saved"
              : "New session";

  $("draftStatus").classList.toggle(
    "dirty",
    dirty || conflict || Boolean(pending)
  );

  document.querySelectorAll("[data-tab]")
    .forEach((button) => {
      button.disabled = busy;
    });

  $("skillCards").querySelectorAll("button, textarea")
    .forEach((element) => {
      element.disabled = locked;
    });

  if (draft && activeTab === "skills") {
    for (const id of draft.selectedSkillIds) {
      updateCard(id);
    }
  }
}

async function run(operation) {
  if (busy) {
    return;
  }

  busy = true;

  controls();

  message("Loading…", "warn");

  try {
    await operation();
  } catch (error) {
    message(error.message || "Operation failed.", "err");

    window.scrollTo(0, 0);
  } finally {
    busy = false;

    controls();
  }
}

/* ---------- Draft storage ---------- */

function readLocal(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    storageFailed = true;

    warning(
      "Browser storage is unavailable. Save before leaving."
    );

    return null;
  }
}

function validDraft(value, expectedId) {
  if (
    !value ||
    value.version !== SESSION_VERSION ||
    !isValidSessionId(value.sessionId) ||
    (expectedId && value.sessionId !== expectedId) ||
    !Number.isSafeInteger(value.baseRevision) ||
    value.baseRevision < 0 ||
    !value.information ||
    !value.observations ||
    !Array.isArray(value.selectedSkillIds) ||
    !Array.isArray(value.deletedObservationIds) ||
    !value.deletedObservationIds.every(isValidObservationId) ||
    new Set(value.selectedSkillIds).size !==
      value.selectedSkillIds.length ||
    Object.keys(value.observations).length !==
      value.selectedSkillIds.length
  ) {
    return false;
  }

  return value.selectedSkillIds.every((id) => {
    const skill = getSkillById(id);

    const item = value.observations[id];

    return (
      skill &&
      item &&
      item.skillId === id &&
      item.source === skill.source &&
      isValidObservationId(item.observationId) &&
      Array.isArray(item.taps) &&
      item.taps.length <= MAX_ACTIONS &&
      item.taps.every(isValidActionPoint) &&
      typeof item.notes === "string" &&
      item.notes.length <= MAX_NOTES_LENGTH
    );
  });
}

function persist() {
  if (!draft || conflict || !storageKey) {
    return false;
  }

  try {
    const current = localStorage.getItem(storageKey);

    if (current !== storageSnapshot) {
      conflict = true;

      warning(
        "This draft changed in another browser tab."
      );

      controls();

      return false;
    }

    const raw = JSON.stringify({
      draft,
      pending,
      dirty,
    });

    localStorage.setItem(storageKey, raw);

    storageSnapshot = raw;

    storageFailed = false;

    return true;
  } catch {
    storageFailed = true;

    warning(
      "Could not store this draft locally. Download it before leaving."
    );

    return false;
  }
}

function changed() {
  dirty = true;

  persist();

  controls();
}

function restoreDraft(key, expectedId = null) {
  storageKey = key;

  storageSnapshot = readLocal(key);

  if (storageSnapshot === null) {
    return;
  }

  try {
    const stored = JSON.parse(storageSnapshot);

    if (!validDraft(stored.draft, expectedId)) {
      throw new Error();
    }

    if (
      stored.pending &&
      (
        !["start", "save", "finish", "reopen"]
          .includes(stored.pending.operation) ||
        stored.pending.body?.sessionId !==
          stored.draft.sessionId ||
        !isValidRequestId(stored.pending.body?.requestId)
      )
    ) {
      throw new Error();
    }

    draft = stored.draft;

    dirty = Boolean(stored.dirty);

    pending = stored.pending ?? null;

    if (
      session &&
      !pending &&
      (
        session.revision !== draft.baseRevision ||
        (session.status === "finished" && dirty)
      )
    ) {
      conflict = true;
    }
  } catch {
    conflict = true;

    warning(
      "An existing draft could not be read. " +
      "Download the original backup before reloading."
    );
  }
}

function resetState() {
  session = null;
  draft = null;
  pending = null;
  dirty = false;
  conflict = false;
  storageSnapshot = null;
  storageKey = null;
  storageFailed = false;

  $("storageWarning").hidden = true;
}

function canLeave() {
  if (busy) {
    return false;
  }

  if (storageFailed && (dirty || pending)) {
    return confirm(
      "Your draft is not stored locally. Leave anyway?"
    );
  }

  return true;
}

/* ---------- Information ---------- */

function options(name, values, empty = true) {
  const select = form.elements.namedItem(name);

  select.replaceChildren();

  if (empty) {
    select.add(new Option("–", ""));
  }

  for (const value of values) {
    select.add(new Option(String(value), String(value)));
  }
}

function initializeForm() {
  options("type", SESSION_TYPES, false);
  options("opponentLevel", OPPONENT_LEVELS);
  options("videoAnalysis", VIDEO_ANALYSIS_OPTIONS);
  options("playerRating", [1, 2, 3, 4, 5]);
  options("playerEnjoyment", [1, 2, 3, 4, 5]);

  $("positions").innerHTML =
    PLAYING_POSITIONS.map(
      (position) => `<option value="${esc(position)}"></option>`
    ).join("");
}

function renderForm() {
  for (const field of form.elements) {
    if (
      field.name &&
      Object.hasOwn(draft.information, field.name)
    ) {
      field.value = draft.information[field.name] ?? "";
    }
  }
}

function heading() {
  const info = draft.information;

  const status = session?.status ?? "draft";

  $("sessionTitle").textContent =
    info.title || info.type || "New session";

  $("sessionSubtitle").textContent = [
    info.date,
    info.type,
    info.opponent,
    info.position,
  ].filter(Boolean).join(" · ");

  $("sessionBadge").className = `badge ${status}`;

  $("sessionBadge").textContent =
    status === "draft"
      ? "New session"
      : status === "active"
        ? "Active"
        : "Finished";
}

form.oninput = (event) => {
  if (!editable()) {
    return;
  }

  const field = event.target;

  if (
    !field.name ||
    !Object.hasOwn(draft.information, field.name)
  ) {
    return;
  }

  const numeric = [
    "durationMinutes",
    "playerRating",
    "playerEnjoyment",
  ].includes(field.name);

  draft.information[field.name] = numeric
    ? field.value === ""
      ? null
      : Number(field.value)
    : field.value;

  changed();

  heading();
};

/* ---------- Session editor ---------- */

function tab(name) {
  activeTab = name;

  for (const item of ["information", "skills", "review"]) {
    $(`${item}Tab`).hidden = item !== name;
  }

  document.querySelectorAll("[data-tab]")
    .forEach((button) => {
      const selected = button.dataset.tab === name;

      button.classList.toggle("active", selected);

      button.setAttribute(
        "aria-pressed",
        String(selected)
      );
    });

  if (name === "skills") {
    renderSkills();
  }

  if (name === "review") {
    renderReview();
  }

  controls();
}

function newSession() {
  if (!canLeave()) {
    return;
  }

  resetState();

  message();

  draft = {
    version: SESSION_VERSION,
    sessionId: createSessionId(),
    baseRevision: 0,

    information: prepareSessionInformation({
      date: localSessionDate(),
      type: "Training",
    }),

    observations: {},
    selectedSkillIds: [],
    deletedObservationIds: [],
  };

  restoreDraft(NEW_KEY);

  if (dirty && !pending) {
    message("Your unfinished session form was restored.", "warn");
  }

  history.replaceState(null, "", "/sessions?new=1");

  showView("editor");

  renderForm();

  heading();

  tab("information");
}

function installSession(saved, restore = true) {
  resetState();

  session = saved;

  draft = {
    ...createSessionDraft(saved),
    deletedObservationIds: [],
  };

  storageKey = sessionDraftKey(saved.sessionId);

  if (restore) {
    restoreDraft(storageKey, saved.sessionId);
  } else {
    storageSnapshot = readLocal(storageKey);

    if (storageSnapshot !== null) {
      conflict = true;

      warning(
        "A separate local draft exists. Download it before continuing."
      );
    }
  }

  history.replaceState(
    null,
    "",
    `/sessions?sessionId=${encodeURIComponent(saved.sessionId)}`
  );

  showView("editor");

  renderForm();

  heading();

  tab(
    saved.status === "finished"
      ? "review"
      : "skills"
  );
}

async function openSession(id) {
  if (!canLeave() || !isValidSessionId(id)) {
    return;
  }

  await run(async () => {
    const result = await api(
      "/api/session/get",
      { sessionId: id }
    );

    if (
      !result.ok ||
      result.session?.sessionId !== id
    ) {
      throw new Error("Invalid session response.");
    }

    installSession(result.session);

    message(
      dirty ? "Local session draft restored." : "",
      "warn"
    );
  });
}

/* ---------- Skill selection ---------- */

function availableSkills() {
  if (!draft) {
    return;
  }

  const source = $("skillSource").value;

  const sources = source === "all"
    ? ["weekly", "monthly"]
    : [source];

  const query = $("skillSearch").value;

  const skills = sources
    .flatMap((item) => searchSkills(item, query))
    .filter((skill) => !draft.observations[skill.id]);

  const select = $("availableSkills");

  select.replaceChildren();

  for (const skill of skills) {
    select.add(
      new Option(
        `${skill.section} · ${skill.name}`,
        skill.id
      )
    );
  }

  if (!skills.length) {
    select.add(new Option("No matching skills", ""));
  }

  $("addSkillBtn").disabled = !skills.length;
}

function addSkill(id, render = true) {
  if (
    !editable() ||
    !session ||
    !getSkillById(id) ||
    draft.observations[id]
  ) {
    return;
  }

  const saved = session.observations.find(
    (item) => item.skillId === id
  );

  if (saved) {
    draft.deletedObservationIds =
      draft.deletedObservationIds.filter(
        (item) => item !== saved.observationId
      );

    draft.observations[id] = {
      observationId: saved.observationId,
      skillId: id,
      source: saved.source,
      taps: [...saved.taps],
      notes: saved.notes,
    };
  } else {
    draft.observations[id] = createObservationDraft(id);
  }

  draft.selectedSkillIds.unshift(id);

  if (render) {
    changed();

    renderSkills();
  }
}

function addFavourites() {
  if (!editable()) {
    return;
  }

  try {
    const ids = JSON.parse(
      localStorage.getItem("guideFavourites") || "[]"
    );

    if (!Array.isArray(ids) || !ids.length) {
      message(
        "Add favourites in the Skill Guide first.",
        "warn"
      );

      return;
    }

    for (const id of ids) {
      addSkill(id, false);
    }

    changed();

    renderSkills();
  } catch {
    message("Could not read favourite skills.", "err");
  }
}

function removeSkill(id) {
  if (!editable()) {
    return;
  }

  const item = draft.observations[id];

  if (!item) {
    return;
  }

  const skill = getSkillById(id);

  if (!confirm(`Remove ${skill.name} and its observations?`)) {
    return;
  }

  const saved = session.observations.some(
    (observation) =>
      observation.observationId === item.observationId
  );

  if (saved) {
    draft.deletedObservationIds.push(item.observationId);
  }

  delete draft.observations[id];

  if (draft.guideImports) {
    delete draft.guideImports[id];
  }

  draft.selectedSkillIds =
    draft.selectedSkillIds.filter((value) => value !== id);

  changed();

  renderSkills();
}

/* ---------- Manual skill cards ---------- */

function skillCard(id) {
  const skill = getSkillById(id);

  const item = draft.observations[id];

  const finished = session.status === "finished";

  return `
    <section
      class="card review-observation ${skill.source}"
      data-card="${esc(id)}"
    >

      <div class="skill-name">

        <div>

          <div class="skill-section">
            ${esc(skill.source)} · ${esc(skill.section)}
          </div>

          <h2>${esc(skill.name)}</h2>

        </div>

        ${!finished
          ? `
            <button class="danger" data-remove>
              Remove
            </button>
          `
          : ""}

      </div>

      <details>

        <summary>📖 Scoring descriptions</summary>

        ${skill.note
          ? `<p class="skill-note">${rich(skill.note)}</p>`
          : ""}

        ${getSkillLevels(id).map((level) => `
          <div class="rubric-item c${level.points}">
            <strong>${level.points}:</strong>
            ${rich(level.description)}
          </div>
        `).join("")}

      </details>

      <p data-summary class="subtle"></p>

      ${!finished
        ? `
          <div class="tap-grid">

            ${[0, 1, 2, 3].map((point) => `
              <button
                type="button"
                class="c${point}"
                data-point="${point}"
              >
                ${point}
                <small data-count="${point}"></small>
              </button>
            `).join("")}

          </div>

          <div class="counter-controls">

            <button data-undo>
              ↶ Undo
            </button>

            <button data-reset>
              Reset actions
            </button>

          </div>
        `
        : ""}

      <label>

        Observation notes

        <textarea
          data-notes
          rows="3"
          maxlength="${MAX_NOTES_LENGTH}"
          placeholder="Add an observation…"
          ${finished ? "disabled" : ""}
        >${esc(item.notes)}</textarea>

      </label>

    </section>
  `;
}

function updateCard(id) {
  const item = draft?.observations[id];

  if (!item) {
    return;
  }

  const card = $("skillCards").querySelector(
    `[data-card="${CSS.escape(id)}"]`
  );

  if (!card) {
    return;
  }

  const st = calculateStatistics(item.taps);

  const score = scoreForSource(item.source, st);

  const maximum = item.source === "weekly" ? 3 : 5;

  card.querySelector("[data-summary]").textContent =
    st.actions
      ? [
        `${st.actions} actions`,
        formatPercentage(st.percentage),
        `${number(score)}/${maximum}`,
        st.coverage.label,
      ].join(" · ")
      : item.notes.trim()
        ? "Notes only · no score"
        : "No observations yet";

  for (const point of [0, 1, 2, 3]) {
    const count = card.querySelector(
      `[data-count="${point}"]`
    );

    if (count) {
      count.textContent = `${st.counts[point]} recorded`;
    }
  }

  card.querySelectorAll("[data-point]")
    .forEach((button) => {
      button.disabled =
        !editable() ||
        item.taps.length >= MAX_ACTIONS;
    });

  for (const selector of ["[data-undo]", "[data-reset]"]) {
    const button = card.querySelector(selector);

    if (button) {
      button.disabled = !editable() || !item.taps.length;
    }
  }

  const remove = card.querySelector("[data-remove]");

  if (remove) {
    remove.disabled = !editable();
  }

  card.querySelector("[data-notes]").disabled = !editable();
}

function renderSkills() {
  if (!session || !draft) {
    return;
  }

  availableSkills();

  renderImports();

  $("skillCards").innerHTML =
    draft.selectedSkillIds.length
      ? draft.selectedSkillIds.map(skillCard).join("")
      : `
        <section class="card empty">
          Add a weekly or monthly skill.
          <br><br>
          You can enter scores, notes or both.
        </section>
      `;

  for (const id of draft.selectedSkillIds) {
    updateCard(id);
  }
}

$("skillCards").onclick = (event) => {
  if (!editable()) {
    return;
  }

  const card = event.target.closest("[data-card]");

  const button = event.target.closest("button");

  if (!card || !button || button.disabled) {
    return;
  }

  const id = card.dataset.card;

  const item = draft.observations[id];

  if (button.hasAttribute("data-remove")) {
    removeSkill(id);

    return;
  }

  if (button.dataset.point !== undefined) {
    const point = Number(button.dataset.point);

    if (
      isValidActionPoint(point) &&
      item.taps.length < MAX_ACTIONS
    ) {
      item.taps.push(point);
    }
  } else if (button.hasAttribute("data-undo")) {
    item.taps.pop();
  } else if (button.hasAttribute("data-reset")) {
    if (!confirm("Reset actions? Notes will be kept.")) {
      return;
    }

    item.taps = [];
  } else {
    return;
  }

  changed();

  updateCard(id);
};

$("skillCards").oninput = (event) => {
  if (
    !editable() ||
    !event.target.hasAttribute("data-notes")
  ) {
    return;
  }

  const id = event.target.closest("[data-card]").dataset.card;

  draft.observations[id].notes = event.target.value;

  changed();

  updateCard(id);
};

/* ---------- Old draft recovery ---------- */

function renderImports() {
  const root = $("draftImports");

  root.replaceChildren();

  if (!session || session.status !== "active") {
    return;
  }

  try {
    const previous = guideDrafts();

    const live = oldLiveDraft(session.sessionId);

    if (!previous.length && !live) {
      return;
    }

    root.innerHTML = `
      <details style="margin-top:1rem">

        <summary>Recover previous drafts</summary>

        <p class="subtle">
          Import only drafts belonging to this football event.
          Original drafts are retained as backups.
        </p>

        ${previous.map((item) => {
          const existing = draft.observations[item.skillId];

          const occupied =
            existing &&
            hasObservation(existing.taps, existing.notes);

          return `
            <p>
              <b>${esc(item.section)} · ${esc(item.name)}</b>
              <br>
              ${item.taps.length} actions
              ${item.notes.trim() ? " · Notes" : ""}

              <button
                data-import="${esc(item.skillId)}"
                ${occupied ? "disabled" : ""}
              >
                ${occupied ? "Already populated" : "Import"}
              </button>
            </p>
          `;
        }).join("")}

        ${live
          ? `
            <p>
              An old Live draft exists for this session.
            </p>

            <button
              id="recoverLiveBtn"
              ${live.pending || dirty || draft.recoveredLive
                ? "disabled"
                : ""}
            >
              Recover observations without timestamps
            </button>

            ${live.pending
              ? "<p>Previous save unconfirmed. Check saved data first.</p>"
              : ""}
          `
          : ""}

        <p>
          <button id="backupBtn">Download original drafts</button>
        </p>

      </details>
    `;
  } catch (error) {
    warning(error.message);

    root.innerHTML = `
      <button id="backupBtn">Download original drafts</button>
    `;
  }
}

$("draftImports").onclick = (event) => {
  const button = event.target.closest("button");

  if (!button || button.disabled || !editable()) {
    return;
  }

  try {
    if (button.id === "backupBtn") {
      downloadOldDrafts();

      return;
    }

    if (button.id === "recoverLiveBtn") {
      if (dirty) {
        throw new Error("Save current changes first.");
      }

      if (!confirm("Recover the old observations into this session?")) {
        return;
      }

      draft = recoverOldLiveDraft(session, draft);

      renderForm();
    } else if (button.dataset.import) {
      const item = guideDrafts().find(
        (entry) => entry.skillId === button.dataset.import
      );

      if (!item) {
        throw new Error("Draft no longer available.");
      }

      if (!confirm(`Import ${item.name} into this session?`)) {
        return;
      }

      const saved = session.observations.find(
        (entry) => entry.skillId === item.skillId
      );

      if (
        saved &&
        draft.deletedObservationIds.includes(saved.observationId)
      ) {
        throw new Error(
          "Undo the pending deletion before importing this skill."
        );
      }

      importGuideDraft(draft, item);
    } else {
      return;
    }

    changed();

    renderSkills();

    message("Draft imported. Press Save to confirm.");
  } catch (error) {
    message(error.message, "err");
  }
};

/* ---------- Review ---------- */

function renderReview() {
  if (!session || !draft) {
    return;
  }

  const info = draft.information;

  const observations = draft.selectedSkillIds
    .map((id) => draft.observations[id])
    .filter((item) => hasObservation(item.taps, item.notes));

  const fields = [
    ["Date", info.date],
    ["Type", info.type],
    ["Opponent", info.opponent],
    ["Opponent level", info.opponentLevel],
    ["Position", info.position],
    ["Duration", info.durationMinutes
      ? `${info.durationMinutes} minutes`
      : ""],
    ["Location", info.location],
    ["Training focus", info.trainingFocus],
    ["General observations", info.sessionNotes],
    ["Video", info.videoAnalysis],
    ["Video URL", info.videoUrl],
    ["Video notes", info.videoNotes],
    ["Player rating", info.playerRating
      ? `${info.playerRating}/5`
      : ""],
    ["Enjoyment", info.playerEnjoyment
      ? `${info.playerEnjoyment}/5`
      : ""],
    ["Strengths", info.playerStrengths],
    ["Improvements", info.playerImprovements],
    ["Reflection", info.playerReflection],
  ];

  let html = `
    <section class="card">

      <h2>📋 Session review</h2>

      ${fields
        .filter(([, value]) => value != null && value !== "")
        .map(([label, value]) => `
          <p class="preserve"><b>${esc(label)}:</b> ${esc(value)}</p>
        `).join("")}

    </section>
  `;

  for (const source of ["weekly", "monthly"]) {
    const selected = observations.filter(
      (item) => item.source === source
    );

    if (!selected.length) {
      continue;
    }

    const total = aggregateStatistics(selected);

    html += `
      <section class="card review-observation ${source}">

        <h2>
          ${source === "weekly" ? "Weekly" : "Monthly"} skills
        </h2>

        <p>
          ${selected.length} observations
          · ${total.actions} actions
          · ${esc(formatPercentage(total.percentage))}
        </p>

        ${selected.map((item) => {
          const skill = getSkillById(item.skillId);

          const st = calculateStatistics(item.taps);

          const score = scoreForSource(source, st);

          return `
            <hr>

            <h3>${esc(skill.name)}</h3>

            <div class="subtle">${esc(skill.section)}</div>

            <p>
              ${st.actions
                ? `
                  ${st.actions} actions
                  · ${esc(formatPercentage(st.percentage))}
                  · ${number(score)}/${source === "weekly" ? 3 : 5}
                `
                : "Notes only · no score"}
            </p>

            ${st.actions
              ? `
                <p class="subtle">
                  0 / 1 / 2 / 3 points:
                  ${st.counts.join(" / ")}
                </p>
              `
              : ""}

            <p class="preserve">${esc(item.notes)}</p>
          `;
        }).join("")}

      </section>
    `;
  }

  if (!observations.length) {
    html += `
      <section class="card empty">
        No skill observations recorded.
      </section>
    `;
  }

  if (draft.deletedObservationIds.length) {
    html += `
      <section class="card pending">

        <h3>Pending removals</h3>

        ${session.observations
          .filter((item) =>
            draft.deletedObservationIds.includes(item.observationId)
          )
          .map((item) => `
            <p>
              ${esc(getSkillById(item.skillId).name)}

              <button data-restore="${esc(item.skillId)}">
                Undo removal
              </button>
            </p>
          `).join("")}

      </section>
    `;
  }

  $("reviewContent").innerHTML = html;

  $("analysisLink").href =
    `/analysis?sessionId=${encodeURIComponent(session.sessionId)}`;
}

$("reviewContent").onclick = (event) => {
  const button = event.target.closest("[data-restore]");

  if (button && editable()) {
    addSkill(button.dataset.restore);

    renderReview();
  }
};

/* ---------- Save and finish ---------- */

function saveBody() {
  const observations = [];

  for (const id of draft.selectedSkillIds) {
    const item = draft.observations[id];

    if (!hasObservation(item.taps, item.notes)) {
      const saved = session.observations.some(
        (entry) => entry.observationId === item.observationId
      );

      if (saved) {
        throw new Error(
          `${getSkillById(id).name} is empty. ` +
          "Add notes or explicitly remove the skill."
        );
      }

      continue;
    }

    observations.push({
      observationId: item.observationId,
      skillId: item.skillId,
      source: item.source,
      taps: [...item.taps],
      notes: item.notes,
    });
  }

  return {
    sessionId: session.sessionId,
    requestId: createRequestId(),
    expectedRevision: draft.baseRevision,
    information: prepareSessionInformation(draft.information),
    observations,
    deletedObservationIds: [...draft.deletedObservationIds],
  };
}

async function submitPending() {
  if (!pending) {
    return;
  }

  const sent = pending;

  const originalDraft = draft;

  const key = storageKey;

  const snapshot = storageSnapshot;

  let result;

  try {
    result = await api(
      `/api/session/${sent.operation}`,
      sent.body,
      { timeout: 120000 }
    );

    if (
      result.ok !== true ||
      result.session?.sessionId !== sent.body.sessionId ||
      !Number.isSafeInteger(result.session.revision)
    ) {
      throw new Error("Invalid save confirmation.");
    }
  } catch (error) {
    const rejected =
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status);

    if (rejected) {
      pending = null;

      persist();

      if (error.status === 409) {
        conflict = true;
      }

      throw error;
    }

    throw new Error(
      `Save not confirmed. ${error.message} ` +
      "Retry the original request."
    );
  }

  let cleanupWarning = "";

  try {
    if (localStorage.getItem(key) === snapshot) {
      localStorage.removeItem(key);
    } else {
      cleanupWarning =
        "A newer local draft was preserved.";
    }

    if (["save", "finish"].includes(sent.operation)) {
      confirmGuideImports(originalDraft, result.session);

      confirmLiveRecovery(originalDraft);
    }
  } catch {
    cleanupWarning =
      "Save confirmed, but local draft cleanup failed. " +
      "Check saved data before importing again.";
  }

  pending = null;

  installSession(result.session, false);

  if (
    sent.operation === "save" &&
    !conflict
  ) {
    for (const id of originalDraft.selectedSkillIds) {
      const item = originalDraft.observations[id];

      if (
        !draft.observations[id] &&
        !hasObservation(item.taps, item.notes)
      ) {
        draft.observations[id] = item;

        draft.selectedSkillIds.push(id);
      }
    }

    if (
      draft.selectedSkillIds.length >
      result.session.observations.length
    ) {
      persist();
    }

    tab("skills");
  }

  const labels = {
    start: "Session created.",
    save: "Session saved. You can continue adding observations.",
    finish: "Session saved and finished.",
    reopen: "Session reopened.",
  };

  message(
    result.duplicate
      ? "The original save was already completed."
      : `✓ ${labels[sent.operation]}`
  );

  if (cleanupWarning) {
    warning(cleanupWarning);
  }
}

async function mutate(operation, body) {
  if (busy || pending || conflict) {
    return;
  }

  pending = { operation, body };

  if (!persist()) {
    pending = null;

    message(
      "Could not protect the save request locally. " +
      "Check browser storage before retrying.",
      "err"
    );

    controls();

    return;
  }

  await run(submitPending);
}

form.onsubmit = async (event) => {
  event.preventDefault();

  if (!editable()) {
    return;
  }

  if (session) {
    await save(false);

    return;
  }

  try {
    await mutate("start", {
      sessionId: draft.sessionId,
      requestId: createRequestId(),

      information: prepareSessionInformation(
        draft.information
      ),
    });
  } catch (error) {
    message(error.message, "err");
  }
};

async function save(finish = false) {
  if (!editable() || !session) {
    return;
  }

  try {
    const body = saveBody();

    if (
      finish &&
      !confirm(
        `Finish this session with ${body.observations.length} observations?`
      )
    ) {
      return;
    }

    await mutate(
      finish ? "finish" : "save",
      body
    );
  } catch (error) {
    message(error.message, "err");

    window.scrollTo(0, 0);
  }
}

async function reopen() {
  if (
    busy ||
    pending ||
    conflict ||
    session?.status !== "finished"
  ) {
    return;
  }

  if (!confirm("Reopen this session for editing?")) {
    return;
  }

  await mutate("reopen", {
    sessionId: session.sessionId,
    requestId: createRequestId(),
    expectedRevision: session.revision,
  });
}

/* ---------- History ---------- */

function renderHistory() {
  const query = $("historySearch").value
    .trim()
    .toLowerCase();

  const status = $("historyFilter").value;

  const selected = items.filter((item) => {
    const text = [
      item.date,
      item.title,
      item.type,
      item.opponent,
      item.position,
      item.opponentLevel,
      item.source,
      item.status,
    ].filter(Boolean).join(" ").toLowerCase();

    return (
      text.includes(query) &&
      (status === "all" || item.status === status)
    );
  });

  $("historyTitle").textContent =
    `History (${selected.length})`;

  $("historyList").innerHTML = selected.length
    ? selected.map((item) => {
      const legacy = item.status === "historical";

      const active = item.status === "active";

      const title = legacy
        ? `${item.source} · Legacy observations`
        : item.title || item.type;

      const local = !legacy &&
        readLocal(sessionDraftKey(item.sessionId)) !== null;

      return `
        <section class="card history-card ${esc(item.status)}">

          <div class="history-top">

            <div>

              <h3>${esc(title)}</h3>

              <div class="subtle">
                ${esc([
                  item.date,
                  item.type,
                  item.opponent,
                  item.position,
                  item.durationMinutes
                    ? `${item.durationMinutes} min`
                    : "",
                ].filter(Boolean).join(" · "))}
              </div>

            </div>

            <span class="badge ${esc(item.status)}">
              ${legacy
                ? "Legacy · read-only"
                : active
                  ? "Active"
                  : "Finished"}
            </span>

          </div>

          <div class="history-meta">

            <span>
              ${item.totalObservations} observations
            </span>

            ${legacy
              ? `<span>${item.withNotes} with notes</span>`
              : `
                <span>${item.totalActions} actions</span>
                <span>${item.weeklyObservations} weekly</span>
                <span>${item.monthlyObservations} monthly</span>
              `}

            ${local
              ? '<span class="badge draft">Local draft</span>'
              : ""}

          </div>

          <div class="row">

            ${legacy
              ? `
                <button
                  data-legacy="${esc(item.source)}"
                  data-date="${esc(item.date)}"
                >
                  View observations
                </button>
              `
              : `
                <button
                  class="primary"
                  data-open="${esc(item.sessionId)}"
                >
                  ${active ? "Open session" : "Review session"}
                </button>
              `}

            ${active
              ? `
                <button
                  class="danger"
                  data-delete="${esc(item.sessionId)}"
                >
                  Delete
                </button>
              `
              : ""}

          </div>

        </section>
      `;
    }).join("")
    : `
      <section class="card empty">
        No matching sessions.
      </section>
    `;
}

function showRecoveryNotice() {
  const root = $("recoveryNotice");

  root.replaceChildren();

  try {
    const count = guideDrafts().length;

    const liveKeys = Object.keys(localStorage)
      .filter((key) =>
        key.startsWith("learning4kids:live:v1:") &&
        localStorage.getItem(
          `learning4kids:live-recovered:${key.split(":").at(-1)}`
        ) !== localStorage.getItem(key)
      );

    if (!count && !liveKeys.length) {
      return;
    }

    root.innerHTML = `
      <section class="card pending">

        <h3>Previous drafts found</h3>

        <p>
          ${count} Guide drafts
          · ${liveKeys.length} old Live drafts
        </p>

        <p>
          Open the appropriate active session and select
          Skills → Recover previous drafts.
        </p>

        <button id="historyBackupBtn">
          Download backup
        </button>

      </section>
    `;

    $("historyBackupBtn").onclick = downloadOldDrafts;
  } catch (error) {
    warning(error.message);

    const button = document.createElement("button");

    button.textContent = "Download original drafts";

    button.onclick = downloadOldDrafts;

    root.appendChild(button);
  }
}

async function loadHistory(filter = "all") {
  if (!canLeave()) {
    return;
  }

  await run(async () => {
    const [normal, legacy] = await Promise.allSettled([
      api("/api/session/list", { status: "all" }),

      api("/api/session/historical"),
    ]);

    if (
      normal.status === "rejected" &&
      legacy.status === "rejected"
    ) {
      throw normal.reason;
    }

    resetState();

    const ordinary = normal.status === "fulfilled"
      ? normal.value.sessions
      : [];

    const historical = legacy.status === "fulfilled"
      ? legacy.value.sessions
      : [];

    items = [...ordinary, ...historical].sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        String(b.createdAt ?? "").localeCompare(
          String(a.createdAt ?? "")
        )
    );

    $("historyFilter").value = filter;

    $("historySearch").value = "";

    history.replaceState(null, "", "/sessions");

    showView("history");

    renderHistory();

    showRecoveryNotice();

    if (normal.status === "rejected") {
      message("Saved sessions could not be loaded.", "warn");
    } else if (legacy.status === "rejected") {
      message("Legacy observations could not be loaded.", "warn");
    } else {
      message();
    }
  });
}

/* ---------- Legacy review ---------- */

async function openLegacy(source, date) {
  await run(async () => {
    const result = await api(
      "/api/session/historical/get",
      { source, date }
    );

    $("legacyContent").innerHTML = `
      <section class="card">

        <span class="badge historical">
          Legacy observations · read-only
        </span>

        <h2>${esc(source)} · ${esc(date)}</h2>

        <p class="subtle">
          Grouped by assessment and date.
          This may include more than one football event.
        </p>

      </section>

      ${result.entries.map((item) => `
        <section class="card">

          <div class="skill-section">
            ${esc(item.section)}
          </div>

          <h3>${esc(item.skill)}</h3>

          <p>
            ${esc(item.type)}
          </p>

          <p>
            Actions: ${esc(item.actions ?? "–")}
            · Score: ${esc(item.score ?? "–")}
          </p>

          <p class="preserve">${esc(item.notes || "No notes.")}</p>

        </section>
      `).join("")}
    `;

    showView("legacy");

    message();
  });
}

/* ---------- Delete active session ---------- */

async function deleteSession(id) {
  const item = items.find(
    (entry) =>
      entry.sessionId === id &&
      entry.status === "active"
  );

  if (!item || busy) {
    return;
  }

  try {
    if (
      localStorage.getItem(sessionDraftKey(id)) !== null ||
      oldLiveDraft(id)
    ) {
      message(
        "Resolve the local session draft before deleting.",
        "warn"
      );

      return;
    }
  } catch {
    message("Unable to verify local drafts.", "err");

    return;
  }

  if (
    !confirm(
      `Delete ${item.title || item.type} on ${item.date}?\n\n` +
      "Spreadsheet records will be preserved as deleted records."
    )
  ) {
    return;
  }

  await run(async () => {
    const result = await api("/api/session/delete", {
      sessionId: id,
      requestId: createRequestId(),
      expectedRevision: item.revision,
      confirmed: true,
    });

    if (!result.deleted || result.sessionId !== id) {
      throw new Error("Deletion was not confirmed.");
    }

    items = items.filter((entry) => entry.sessionId !== id);

    renderHistory();

    message("Session deleted.");
  });
}

/* ---------- Events ---------- */

$("newBtn").onclick = newSession;

$("historyBtn").onclick = () => loadHistory("all");

$("activeBtn").onclick = () => loadHistory("active");

$("refreshBtn").onclick = () =>
  loadHistory($("historyFilter").value);

$("historySearch").oninput = renderHistory;

$("historyFilter").onchange = renderHistory;

$("backBtn").onclick = () => {
  showView("history");

  message();
};

$("historyList").onclick = (event) => {
  const button = event.target.closest("button");

  if (!button || busy) {
    return;
  }

  if (button.dataset.open) {
    openSession(button.dataset.open);
  } else if (button.dataset.legacy) {
    openLegacy(
      button.dataset.legacy,
      button.dataset.date
    );
  } else if (button.dataset.delete) {
    deleteSession(button.dataset.delete);
  }
};

document.querySelectorAll("[data-tab]")
  .forEach((button) => {
    button.onclick = () => tab(button.dataset.tab);
  });

$("skillSource").onchange = availableSkills;

$("skillSearch").oninput = availableSkills;

$("addSkillBtn").onclick = () =>
  addSkill($("availableSkills").value);

$("favouritesBtn").onclick = addFavourites;

$("saveBtn").onclick = () => save(false);

$("reviewBtn").onclick = () => {
  tab("review");

  window.scrollTo(0, 0);
};

$("finishBtn").onclick = () => save(true);

$("reopenBtn").onclick = reopen;

$("retryBtn").onclick = () => run(submitPending);

$("downloadBtn").onclick = () => {
  downloadJSON("session-draft.json", {
    draft,
    pending,
    originalStorage: storageSnapshot,
  });
};

$("reloadBtn").onclick = async () => {
  if (
    !confirm(
      "Discard this local draft and reload saved data? " +
      "Download a backup first."
    )
  ) {
    return;
  }

  await run(async () => {
    const key = storageKey;

    if (localStorage.getItem(key) !== storageSnapshot) {
      throw new Error(
        "A newer local draft exists. Reload the page instead."
      );
    }

    let saved = null;

    if (session || pending?.operation === "start") {
      const result = await api("/api/session/get", {
        sessionId: draft.sessionId,
      });

      saved = result.session;
    }

    if (localStorage.getItem(key) !== storageSnapshot) {
      throw new Error("Draft changed during reload.");
    }

    localStorage.removeItem(key);

    if (saved) {
      installSession(saved, false);

      message("Saved session loaded.");
    } else {
      resetState();

      location.replace("/sessions");
    }
  });
};

/* ---------- Draft protection ---------- */

window.addEventListener("storage", (event) => {
  if (
    draft &&
    (event.key === storageKey || event.key === null) &&
    event.newValue !== storageSnapshot
  ) {
    conflict = true;

    warning(
      "This draft changed in another tab. Download your copy before reloading."
    );

    controls();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (
    busy ||
    conflict ||
    (storageFailed && (dirty || pending))
  ) {
    event.preventDefault();

    event.returnValue = "";
  }
});

/* ---------- Initialize ---------- */

initializeForm();

const params = new URLSearchParams(location.search);

if (params.get("new") === "1") {
  newSession();
} else if (isValidSessionId(params.get("sessionId"))) {
  openSession(params.get("sessionId"));
} else {
  loadHistory();
}
