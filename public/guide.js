/**
 * Learning4Kids
 * Skill guide — Phase 1C + 1D.
 */

import {
  MONTHLY_SCALE,
  DEFAULT_COVERAGE_THRESHOLDS,
  calculateStatistics,
  scoreForSource,
  formatPercentage,
  roundNumber,
  isValidActionPoint,
} from "/shared/scoring.js";

import {
  ALL_SKILLS,
  getSkills,
  getSkillById,
  getSkillByLegacyId,
  getSkillLevels,
  isValidSkillSource,
  searchSkills,
} from "/shared/skills.js";

import {
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
  OBSERVATION_TYPES,
  hasObservation,
  isValidSessionDate,
} from "/shared/observation.js";

import {
  guideApi,
} from "/api.js";

/* ---------- DOM helpers ---------- */

const $ = (id) => document.getElementById(id);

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

const pad = (number) =>
  String(number).padStart(2, "0");

function localDate(date = new Date()) {
  return (
    `${date.getFullYear()}-` +
    `${pad(date.getMonth() + 1)}-` +
    `${pad(date.getDate())}`
  );
}

function localStamp(date = new Date()) {
  return (
    `${localDate(date)} ` +
    `${pad(date.getHours())}:` +
    `${pad(date.getMinutes())}`
  );
}

function formatNumber(value, decimals = 2) {
  if (!Number.isFinite(value)) {
    return "–";
  }

  return roundNumber(
    value,
    decimals
  ).toLocaleString("en-GB", {
    maximumFractionDigits: decimals,
  });
}

function actionText(count) {
  return `${count} ${count === 1 ? "action" : "actions"}`;
}

function setText(id, value) {
  $(id).textContent = String(value);
}

/* ---------- Storage ---------- */

let storageFailed = false;

let draftStorageBlocked = false;

function storageWarning(message) {
  storageFailed = true;

  $("storageWarning").hidden = false;

  $("storageWarning").textContent = message;
}

function readStorage(key, fallback = null) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    storageWarning(
      "Browser storage is unavailable. Changes may be lost when you leave this page."
    );

    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(
      key,
      String(value)
    );

    return true;
  } catch {
    storageWarning(
      "The browser could not save your changes locally. Keep this page open until your observation is saved."
    );

    return false;
  }
}

function readJSON(key, fallback) {
  const raw = readStorage(key);

  if (raw === null) {
    return fallback;
  }

  try {
    return JSON.parse(raw) ?? fallback;
  } catch {
    storageWarning(
      `Stored data "${key}" could not be read.`
    );

    return fallback;
  }
}

function writeJSON(key, value) {
  return writeStorage(
    key,
    JSON.stringify(value)
  );
}

/**
 * Do not overwrite malformed historical draft data.
 */
function readDraftMap(key, validator) {
  const raw = readStorage(key);

  if (raw === null) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !Object.values(parsed).every(validator)
    ) {
      throw new Error("Invalid draft format.");
    }

    return parsed;
  } catch {
    draftStorageBlocked = true;

    storageWarning(
      `Your existing ${key} data could not be read. It has not been overwritten. Back up your browser storage before continuing.`
    );

    return {};
  }
}

const tallies = readDraftMap(
  "guideTallies",

  (value) =>
    Array.isArray(value) &&
    value.every(isValidActionPoint)
);

const notes = readDraftMap(
  "guideNotes",

  (value) => typeof value === "string"
);

function saveTallies() {
  if (draftStorageBlocked) {
    return false;
  }

  return writeJSON(
    "guideTallies",
    tallies
  );
}

function saveNotes() {
  if (draftStorageBlocked) {
    return false;
  }

  return writeJSON(
    "guideNotes",
    notes
  );
}

const storedFavourites = readJSON(
  "guideFavourites",
  []
);

const favourites = new Set(
  Array.isArray(storedFavourites)
    ? storedFavourites.filter(
      (id) => Boolean(getSkillById(id))
    )
    : []
);

function saveFavourites() {
  writeJSON(
    "guideFavourites",
    [...favourites]
  );
}

/* ---------- Mode configuration ---------- */

const MODES = Object.freeze({
  weekly: {
    label: "Weekly",

    typeLabel: "Type",

    types: OBSERVATION_TYPES.weekly,

    scoreLabel: "Average (0–3)",
  },

  monthly: {
    label: "Monthly",

    typeLabel: "Event",

    types: OBSERVATION_TYPES.monthly,

    scoreLabel: "Score (1–5)",
  },
});

let mode = "weekly";

let selectedSkill = null;

let visibleSkills = [];

let favouritesOnly = false;

let draftsOnly = false;

let compact = readStorage(
  "guideCompact",
  "false"
) === "true";

let saving = false;

let currentSession = null;

let currentStatistics = calculateStatistics([]);

let lastMessage = null;

const HISTORY_LIMIT = 30;

/* ---------- Draft access ---------- */

/**
 * Keep original keys so existing drafts remain available.
 */
function draftKey(skill) {
  return skill.legacyId;
}

function getTaps(skill) {
  if (!skill) {
    return [];
  }

  return tallies[draftKey(skill)] ?? [];
}

function getNotes(skill) {
  if (!skill) {
    return "";
  }

  return notes[draftKey(skill)] ?? "";
}

function hasDraft(skill) {
  return hasObservation(
    getTaps(skill),
    getNotes(skill)
  );
}

function getDraftCount(source) {
  return getSkills(source)
    .filter(hasDraft)
    .length;
}

function totalDraftCount() {
  return ALL_SKILLS.filter(hasDraft).length;
}

function clearDraft(skill) {
  const key = draftKey(skill);

  delete tallies[key];
  delete notes[key];

  const actionsSaved = saveTallies();

  const notesSaved = saveNotes();

  return actionsSaved && notesSaved;
}

/* ---------- Session date and type ---------- */

function loadSession(source) {
  const stored = readJSON(
    `guideSession:${source}`,
    {}
  );

  const today = localDate();

  const storedType =
    typeof stored.type === "string"
      ? stored.type
      : "";

  const date =
    stored.day === today &&
    isValidSessionDate(stored.date)
      ? stored.date
      : today;

  return {
    date,

    type: storedType,

    day: today,
  };
}

function saveSession() {
  if (!currentSession) {
    return;
  }

  writeJSON(
    `guideSession:${mode}`,
    currentSession
  );
}

function renderSession() {
  const config = MODES[mode];

  setText(
    "typeLabel",
    config.typeLabel
  );

  $("sessDate").value =
    currentSession.date;

  const types = [...config.types];

  if (
    currentSession.type &&
    !types.includes(currentSession.type)
  ) {
    types.push(currentSession.type);
  }

  $("sessType").innerHTML = [
    `<option value="">–</option>`,

    ...types.map(
      (type) =>
        `<option value="${esc(type)}">${esc(type)}</option>`
    ),
  ].join("");

  $("sessType").value =
    currentSession.type;
}

/* ---------- Messages ---------- */

function setMessage(kind, text) {
  lastMessage = {
    kind,
    text,
  };

  renderMessage();
}

function clearMessage() {
  lastMessage = null;

  renderMessage();
}

function renderMessage() {
  const element = $("saveMessage");

  element.hidden = !lastMessage;

  if (!lastMessage) {
    element.textContent = "";
    return;
  }

  element.className =
    `msg ${lastMessage.kind}`;

  element.textContent = lastMessage.text;
}

/* ---------- Assessment mode ---------- */

function modeFromHash() {
  const hash = location.hash
    .slice(1)
    .toLowerCase();

  if (isValidSkillSource(hash)) {
    return hash;
  }

  const stored = readStorage("guideMode");

  return isValidSkillSource(stored)
    ? stored
    : "weekly";
}

function applyMode() {
  if (saving) {
    history.replaceState(
      null,
      "",
      `#${mode}`
    );

    return;
  }

  mode = modeFromHash();

  if (location.hash !== `#${mode}`) {
    history.replaceState(
      null,
      "",
      `#${mode}`
    );
  }

  writeStorage(
    "guideMode",
    mode
  );

  const config = MODES[mode];

  const title = `${config.label} skill guide`;

  document.title = title;

  setText("pageTitle", title);

  $("backLink").href = `/#${mode}`;

  document
    .querySelectorAll("#modeSwitch button")
    .forEach((button) => {
      const active = button.dataset.mode === mode;

      button.classList.toggle(
        "active",
        active
      );

      button.setAttribute(
        "aria-pressed",
        String(active)
      );
    });

  currentSession = loadSession(mode);

  renderSession();

  favouritesOnly = false;

  draftsOnly = false;

  $("skillSearch").value = "";

  const storedSkill = readStorage(
    `guideSkill:${mode}`
  );

  const stableSkill = getSkillById(
    storedSkill
  );

  const legacySkill = getSkillByLegacyId(
    mode,
    storedSkill
  );

  selectedSkill =
    stableSkill?.source === mode
      ? stableSkill
      : legacySkill ?? getSkills(mode)[0];

  clearMessage();

  renderHow();

  rebuildPicker(selectedSkill.id);
}

/* ---------- Search and filters ---------- */

function filteredSkills() {
  return searchSkills(
    mode,
    $("skillSearch").value
  ).filter((skill) => {
    if (
      favouritesOnly &&
      !favourites.has(skill.id)
    ) {
      return false;
    }

    if (draftsOnly && !hasDraft(skill)) {
      return false;
    }

    return true;
  });
}

function optionLabel(skill) {
  const favourite = favourites.has(skill.id)
    ? "★ "
    : "";

  const draft = hasDraft(skill)
    ? " ●"
    : "";

  return `${favourite}${skill.name}${draft}`;
}

function rebuildPicker(
  preferredId = selectedSkill?.id
) {
  visibleSkills = filteredSkills();

  const select = $("skill");

  select.replaceChildren();

  const groups = new Map();

  for (const skill of visibleSkills) {
    let group = groups.get(skill.section);

    if (!group) {
      group = document.createElement(
        "optgroup"
      );

      group.label = skill.section;

      groups.set(
        skill.section,
        group
      );

      select.appendChild(group);
    }

    const option = document.createElement(
      "option"
    );

    option.value = skill.id;

    option.textContent = optionLabel(skill);

    group.appendChild(option);
  }

  selectedSkill =
    visibleSkills.find(
      (skill) => skill.id === preferredId
    ) ??
    visibleSkills[0] ??
    null;

  if (selectedSkill) {
    select.value = selectedSkill.id;
  } else {
    const option = document.createElement(
      "option"
    );

    option.textContent = "No matching skills";

    option.value = "";

    select.appendChild(option);
  }

  renderSelectedSkill();

  updateToolbar();
}

function updateSelectedOption() {
  if (!selectedSkill) {
    return;
  }

  const option = $("skill").selectedOptions[0];

  if (option) {
    option.textContent = optionLabel(
      selectedSkill
    );
  }
}

function updateToolbar() {
  const all = getSkills(mode);

  const currentDrafts = getDraftCount(mode);

  const currentFavourites = all.filter(
    (skill) => favourites.has(skill.id)
  ).length;

  const position = selectedSkill
    ? visibleSkills.findIndex(
      (skill) => skill.id === selectedSkill.id
    ) + 1
    : 0;

  setText(
    "resultCount",

    visibleSkills.length
      ? `${position}/${visibleSkills.length} · ${all.length} total`
      : `0/${all.length} skills`
  );

  setText(
    "favouritesFilter",
    `★ Favourites (${currentFavourites})`
  );

  $("favouritesFilter").setAttribute(
    "aria-pressed",
    String(favouritesOnly)
  );

  setText(
    "draftsFilter",
    `Drafts (${currentDrafts})`
  );

  $("draftsFilter").setAttribute(
    "aria-pressed",
    String(draftsOnly)
  );

  $("draftsFilter").classList.toggle(
    "has-drafts",
    currentDrafts > 0
  );

  const draft = $("draftStatus");

  draft.className = "";

  if (saving) {
    draft.textContent = "Saving…";
  } else if (
    selectedSkill &&
    hasDraft(selectedSkill)
  ) {
    draft.className = "unsaved";

    draft.textContent = storageFailed
      ? "● Unsaved · storage warning"
      : "● Unsaved · draft on device";
  } else if (totalDraftCount() > 0) {
    draft.className = "unsaved";

    draft.textContent =
      `${totalDraftCount()} unsaved overall`;
  } else {
    draft.className = "saved";

    draft.textContent = "No unsaved drafts";
  }

  $("skill").disabled =
    saving || !visibleSkills.length;

  $("prevBtn").disabled =
    saving || visibleSkills.length < 2;

  $("nextBtn").disabled =
    saving || visibleSkills.length < 2;

  $("skillSearch").disabled = saving;

  $("clearSearch").disabled = saving;

  $("favouritesFilter").disabled = saving;

  $("draftsFilter").disabled = saving;

  $("compactBtn").disabled = saving;

  document
    .querySelectorAll("#modeSwitch button")
    .forEach((button) => {
      button.disabled = saving;
    });
}

function selectSkill(id) {
  if (saving) {
    return;
  }

  const skill = visibleSkills.find(
    (item) => item.id === id
  );

  if (!skill) {
    return;
  }

  selectedSkill = skill;

  /*
   * Preserve the original selection key.
   */
  writeStorage(
    `guideSkill:${mode}`,
    skill.legacyId
  );

  $("skill").value = skill.id;

  clearMessage();

  renderSelectedSkill();

  updateToolbar();

  window.scrollTo({
    top: 0,
    behavior: "instant",
  });
}

function navigateSkill(direction) {
  if (
    saving ||
    !selectedSkill ||
    visibleSkills.length < 2
  ) {
    return;
  }

  const index = visibleSkills.findIndex(
    (skill) => skill.id === selectedSkill.id
  );

  const next = (
    index +
    direction +
    visibleSkills.length
  ) % visibleSkills.length;

  selectSkill(
    visibleSkills[next].id
  );
}

function clearFilters() {
  if (saving) {
    return;
  }

  $("skillSearch").value = "";

  favouritesOnly = false;

  draftsOnly = false;

  clearMessage();

  rebuildPicker();
}

/* ---------- Favourites ---------- */

function renderFavourite() {
  if (!selectedSkill) {
    return;
  }

  const active = favourites.has(
    selectedSkill.id
  );

  setText(
    "favouriteBtn",
    active ? "★" : "☆"
  );

  $("favouriteBtn").setAttribute(
    "aria-pressed",
    String(active)
  );

  $("favouriteBtn").setAttribute(
    "aria-label",

    active
      ? "Remove from favourites"
      : "Add to favourites"
  );

  $("favouriteBtn").disabled = saving;
}

function toggleFavourite() {
  if (!selectedSkill || saving) {
    return;
  }

  const id = selectedSkill.id;

  if (favourites.has(id)) {
    favourites.delete(id);
  } else {
    favourites.add(id);
  }

  saveFavourites();

  if (favouritesOnly) {
    clearMessage();

    rebuildPicker(id);
  } else {
    renderFavourite();

    updateSelectedOption();

    updateToolbar();
  }
}

/* ---------- Compact mode ---------- */

function applyCompactMode() {
  document.body.classList.toggle(
    "compact",
    compact
  );

  $("compactBtn").setAttribute(
    "aria-pressed",
    String(compact)
  );

  setText(
    "compactBtn",
    compact ? "Full view" : "Compact"
  );

  $("rubricDetails").open = !compact;

  $("distributionDetails").open = !compact;

  if (compact) {
    $("howDetails").open = false;
  }
}

/* ---------- Skill descriptions ---------- */

function renderSelectedSkill() {
  const available = Boolean(selectedSkill);

  $("observation").hidden = !available;

  $("emptyState").hidden = available;

  if (!selectedSkill) {
    return;
  }

  const skill = selectedSkill;

  setText(
    "skillSection",
    skill.section
  );

  setText(
    "skillTitle",
    skill.name
  );

  $("skillNote").hidden = !skill.note;

  $("skillNote").innerHTML = skill.note
    ? rich(skill.note)
    : "";

  $("levels").innerHTML = getSkillLevels(
    skill.id
  ).map(
    ({ points, description }) => `
      <li class="level c${points}">
        <span class="level-pts">
          ${points}
        </span>

        <span class="level-text">
          ${rich(description)}
        </span>
      </li>
    `
  ).join("");

  $("notesBox").value = getNotes(skill);

  setText(
    "scoreLabel",
    MODES[mode].scoreLabel
  );

  setText(
    "saveHeading",
    `Save to ${MODES[mode].label.toLowerCase()} sheet`
  );

  renderFavourite();

  renderCounter();

  renderMessage();
}

/* ---------- Distribution chart ---------- */

/**
 * Build the chart once.
 *
 * Counter updates only change text and bar widths.
 */
function buildDistribution() {
  $("distribution").innerHTML = [
    3,
    2,
    1,
    0,
  ].map(
    (point) => `
      <div
        class="distribution-row c${point}"
        id="distributionRow${point}"
      >
        <span class="distribution-point">
          ${point}
        </span>

        <div class="distribution-track">
          <div
            class="distribution-fill"
            id="distributionBar${point}"
          ></div>
        </div>

        <span
          class="distribution-count"
          id="distributionCount${point}"
        >
          0
        </span>

        <span
          class="distribution-percentage"
          id="distributionPercent${point}"
        >
          –
        </span>
      </div>
    `
  ).join("");
}

function updateRate(
  rateId,
  countId,
  rate,
  count,
  total
) {
  setText(
    rateId,
    formatPercentage(rate)
  );

  setText(
    countId,

    total
      ? `${count} of ${total} actions`
      : "No actions"
  );
}

function updateDistribution(statistics) {
  for (const item of statistics.distribution) {
    const point = item.point;

    $(`distributionBar${point}`).style.width =
      `${item.percentage ?? 0}%`;

    setText(
      `distributionCount${point}`,
      item.count
    );

    setText(
      `distributionPercent${point}`,
      formatPercentage(item.percentage)
    );

    $(`distributionRow${point}`).setAttribute(
      "aria-label",

      `${point} points: ${item.count} actions, ` +
      formatPercentage(item.percentage)
    );
  }

  updateRate(
    "threeRate",
    "threeCount",
    statistics.highQualityRate,
    statistics.highQualityActions,
    statistics.actions
  );

  updateRate(
    "twoPlusRate",
    "twoPlusCount",
    statistics.atLeastTwoRate,
    statistics.atLeastTwoActions,
    statistics.actions
  );

  updateRate(
    "belowTwoRate",
    "belowTwoCount",
    statistics.belowTwoRate,
    statistics.belowTwoActions,
    statistics.actions
  );

  updateRate(
    "zeroRate",
    "zeroCount",
    statistics.zeroPointRate,
    statistics.zeroPointActions,
    statistics.actions
  );
}

/* ---------- Observation coverage ---------- */

function coverageDescription(statistics) {
  const count = statistics.actions;

  const thresholds =
    DEFAULT_COVERAGE_THRESHOLDS;

  if (count === 0) {
    return (
      "No actions recorded. Notes can still be saved without creating a score."
    );
  }

  const boundaries = [
    thresholds.limited,
    thresholds.moderate,
    thresholds.good,
    thresholds.extensive,
  ];

  const next = boundaries.find(
    (boundary) => boundary > count
  );

  if (!next) {
    return (
      `${actionText(count)} recorded. ` +
      "Extensive coverage describes the number of actions, not the player's ability."
    );
  }

  const remaining = next - count;

  return (
    `${actionText(count)} recorded. ` +
    `${actionText(remaining)} more to reach the next coverage level. ` +
    "Coverage is not statistical confidence."
  );
}

function updateCoverage(statistics) {
  const coverage = statistics.coverage;

  setText(
    "coverageLabel",
    coverage.label
  );

  $("coverageLabel").style.borderLeft =
    `4px solid ${coverage.color}`;

  const segments = $("coverageMeter")
    .querySelectorAll("span");

  segments.forEach((segment, index) => {
    segment.style.backgroundColor =
      index < coverage.level
        ? coverage.color
        : "#e2e8f0";
  });

  setText(
    "coverageDescription",
    coverageDescription(statistics)
  );

  setText(
    "consistencyLabel",
    statistics.consistency.label
  );

  const explanation =
    statistics.actions >= 2
      ? (
        `${statistics.consistency.description} ` +
        "Lower variation means more similar action scores, not necessarily better performance."
      )
      : statistics.consistency.description;

  setText(
    "consistencyDescription",
    explanation
  );
}

/* ---------- Action history ---------- */

function updateHistory(taps) {
  const recent = taps.slice(
    -HISTORY_LIMIT
  );

  const fragment =
    document.createDocumentFragment();

  for (const point of recent) {
    const item = document.createElement(
      "span"
    );

    item.className = `hist c${point}`;

    item.textContent = point;

    fragment.appendChild(item);
  }

  $("history").replaceChildren(fragment);

  setText(
    "historyHint",

    taps.length > HISTORY_LIMIT
      ? `Showing the last ${HISTORY_LIMIT} of ${taps.length} actions. All actions are retained.`
      : ""
  );

  $("historyHint").hidden =
    taps.length <= HISTORY_LIMIT;
}

/* ---------- Counter rendering ---------- */

/**
 * No complete page rendering on action taps.
 *
 * The rubric, picker, notes textarea and date fields
 * retain their DOM nodes and focus.
 */
function renderCounter() {
  if (!selectedSkill) {
    return;
  }

  const taps = getTaps(selectedSkill);

  const st = calculateStatistics(taps);

  currentStatistics = st;

  const score = scoreForSource(
    mode,
    st
  );

  setText(
    "actionCount",
    actionText(st.actions)
  );

  setText(
    "pointTotal",
    `${st.points} / ${st.maxPoints}`
  );

  setText(
    "percentage",
    formatPercentage(st.percentage)
  );

  setText(
    "average",
    formatNumber(st.average)
  );

  setText(
    "deviation",
    formatNumber(st.standardDeviation)
  );

  setText(
    "scoreValue",
    formatNumber(score)
  );

  updateHistory(taps);

  updateCoverage(st);

  updateDistribution(st);

  updateScale(st.monthlyScore);

  updateSaveControls();

  updateSelectedOption();

  updateToolbar();
}

/* ---------- Counter operations ---------- */

function recordAction(point) {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked ||
    !isValidActionPoint(point)
  ) {
    return;
  }

  const key = draftKey(selectedSkill);

  const taps = getTaps(selectedSkill);

  if (taps.length >= MAX_ACTIONS) {
    return;
  }

  if (!tallies[key]) {
    tallies[key] = [];
  }

  tallies[key].push(point);

  saveTallies();

  clearMessage();

  renderCounter();
}

function undoAction() {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked
  ) {
    return;
  }

  const key = draftKey(selectedSkill);

  if (!tallies[key]?.length) {
    return;
  }

  tallies[key].pop();

  if (!tallies[key].length) {
    delete tallies[key];
  }

  saveTallies();

  clearMessage();

  renderCounter();
}

function resetActions() {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked
  ) {
    return;
  }

  if (!getTaps(selectedSkill).length) {
    return;
  }

  const confirmed = window.confirm(
    `Reset all actions for "${selectedSkill.name}"?\n\nYour notes will be kept.`
  );

  if (!confirmed) {
    return;
  }

  delete tallies[draftKey(selectedSkill)];

  saveTallies();

  clearMessage();

  renderCounter();
}

function discardDraft() {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked ||
    !hasDraft(selectedSkill)
  ) {
    return;
  }

  const confirmed = window.confirm(
    `Discard all actions and notes for "${selectedSkill.name}"?\n\nThis cannot be undone.`
  );

  if (!confirmed) {
    return;
  }

  clearDraft(selectedSkill);

  $("notesBox").value = "";

  clearMessage();

  if (draftsOnly) {
    rebuildPicker();
  } else {
    renderCounter();
  }
}

/* ---------- Notes ---------- */

function updateNotes() {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked
  ) {
    return;
  }

  const key = draftKey(selectedSkill);

  const value = $("notesBox").value;

  if (value.length) {
    notes[key] = value;
  } else {
    delete notes[key];
  }

  saveNotes();

  clearMessage();

  updateSaveControls();

  updateSelectedOption();

  updateToolbar();
}

/* ---------- Save controls ---------- */

function updateSaveControls() {
  if (!selectedSkill) {
    return;
  }

  const taps = getTaps(selectedSkill);

  const note = getNotes(selectedSkill);

  const notesOnly =
    !taps.length && Boolean(note.trim());

  const dirty = hasDraft(selectedSkill);

  const tooManyActions =
    taps.length > MAX_ACTIONS;

  const tooManyCharacters =
    note.length > MAX_NOTES_LENGTH;

  const locked =
    saving || draftStorageBlocked;

  $("tapRow")
    .querySelectorAll(".tap")
    .forEach((button) => {
      button.disabled =
        locked ||
        taps.length >= MAX_ACTIONS;
    });

  $("undoBtn").disabled =
    locked || !taps.length;

  $("resetBtn").disabled =
    locked || !taps.length;

  $("discardBtn").disabled =
    locked || !dirty;

  $("notesBox").disabled = locked;

  $("sessDate").disabled = saving;

  $("sessType").disabled = saving;

  $("favouriteBtn").disabled = saving;

  $("saveBtn").disabled =
    locked ||
    !dirty ||
    tooManyActions ||
    tooManyCharacters ||
    !isValidSessionDate(
      currentSession.date
    );

  setText(
    "saveBtn",

    saving
      ? "Saving…"
      : notesOnly
        ? `Save notes · ${selectedSkill.name}`
        : `Save ${selectedSkill.name}`
  );

  setText(
    "notesLength",
    `${note.length} / ${MAX_NOTES_LENGTH}`
  );

  $("notesLength").classList.toggle(
    "over-limit",
    tooManyCharacters
  );

  if (tooManyCharacters) {
    setText(
      "notesHint",
      "Shorten your existing note before saving."
    );
  } else if (notesOnly) {
    setText(
      "notesHint",
      "Notes only · no score will be recorded"
    );
  } else if (!taps.length) {
    setText(
      "notesHint",
      "Actions or notes are required."
    );
  } else {
    setText(
      "notesHint",
      "Notes are optional."
    );
  }

  $("actionLimit").hidden =
    taps.length < MAX_ACTIONS;

  if (taps.length >= MAX_ACTIONS) {
    setText(
      "actionLimit",

      tooManyActions
        ? `This historical draft exceeds ${MAX_ACTIONS} actions. Reduce the action count before saving.`
        : `Maximum ${MAX_ACTIONS} actions reached. Save this observation before recording more.`
    );
  }
}

/* ---------- Save observation ---------- */

async function saveObservation() {
  if (
    saving ||
    !selectedSkill ||
    draftStorageBlocked
  ) {
    return;
  }

  const skill = selectedSkill;

  const source = mode;

  const sentTaps = [...getTaps(skill)];

  const sentNotes = getNotes(skill);

  if (!hasObservation(sentTaps, sentNotes)) {
    setMessage(
      "err",
      "Record an action or enter a note first."
    );

    return;
  }

  if (!isValidSessionDate(currentSession.date)) {
    setMessage(
      "err",
      "Please select a valid session date."
    );

    return;
  }

  if (
    sentTaps.length > MAX_ACTIONS ||
    sentNotes.length > MAX_NOTES_LENGTH
  ) {
    setMessage(
      "err",
      "The observation exceeds the permitted size."
    );

    return;
  }

  const payload = {
    source,

    skillId: skill.id,

    section: skill.section,

    skill: skill.name,

    sessionDate: currentSession.date,

    type: currentSession.type || "",

    taps: sentTaps,

    notes: sentNotes,

    savedAt: localStamp(),
  };

  saving = true;

  clearMessage();

  updateSaveControls();

  updateToolbar();

  try {
    const result = await guideApi.save(
      payload
    );

    if (
      result.skillId !== skill.id ||
      result.source !== source
    ) {
      throw new Error(
        "The server returned an unexpected observation confirmation."
      );
    }

    const cleared = clearDraft(skill);

    $("notesBox").value = "";

    if (draftsOnly) {
      draftsOnly = false;

      rebuildPicker(skill.id);
    }

    const confirmation =
      `Saved ✓ ${skill.name} · ` +
      `${result.summary} → "${result.tab}"`;

    if (cleared) {
      setMessage(
        "ok",
        confirmation
      );
    } else {
      setMessage(
        "warn",
        confirmation +
        ". The local draft could not be cleared from browser storage. Do not save it again."
      );
    }
  } catch (error) {
    const uncertain =
      error.status === 0 ||
      error.status >= 500 ||
      error.status == null;

    setMessage(
      "err",

      uncertain
        ? (
          `Save not confirmed: ${error.message} ` +
          "Your draft is retained. Check the spreadsheet before retrying."
        )
        : (
          `Not saved: ${error.message} ` +
          "Your draft is retained."
        )
    );
  } finally {
    saving = false;

    renderCounter();

    renderMessage();

    renderFavourite();

    updateToolbar();
  }
}

/* ---------- Scoring explanation ---------- */

function renderHow() {
  const monthly = mode === "monthly";

  const scale = monthly
    ? `
      <table class="scale">
        <thead>
          <tr>
            <th>Percentage</th>
            <th>Score</th>
          </tr>
        </thead>

        <tbody>
          ${MONTHLY_SCALE.map(
            (band) => `
              <tr data-score="${band.score}">
                <td>${esc(band.label)}</td>
                <td class="num">${band.score}</td>
              </tr>
            `
          ).join("")}
        </tbody>
      </table>
    `
    : "";

  $("howContent").innerHTML = `
    <ol class="how">

      <li>
        Every counted action receives
        <b>0–3 points</b>.
      </li>

      <li>
        Maximum points = number of actions × 3.
      </li>

      <li>
        Percentage = earned points ÷
        maximum points × 100.
      </li>

      <li>
        ${
          monthly
            ? "The unrounded percentage determines the monthly score using the table below."
            : "The weekly score is the average number of points per action, on a 0–3 scale."
        }
      </li>

      <li>
        Variation is the population standard deviation
        of recorded action scores.
        Zero means every action received the same score.
      </li>

      <li>
        Coverage describes how many actions were recorded.
        It is not a measure of ability or statistical confidence.
      </li>

      <li>
        Three-point and zero-point rates are included
        within the broader action-rate groups.
        The four rate cards should not be added together.
      </li>

      <li>
        Notes-only observations receive no score.
        Recording a zero-point action is different from
        recording no actions.
      </li>

    </ol>

    ${scale}
  `;

  updateScale(
    currentStatistics.monthlyScore
  );
}

function updateScale(score) {
  $("howContent")
    .querySelectorAll("[data-score]")
    .forEach((row) => {
      row.classList.toggle(
        "hit",

        score !== null &&
        Number(row.dataset.score) === score
      );
    });
}

/* ---------- Event listeners ---------- */

document
  .querySelectorAll("#modeSwitch button")
  .forEach((button) => {
    button.addEventListener(
      "click",

      () => {
        if (!saving) {
          location.hash = button.dataset.mode;
        }
      }
    );
  });

window.addEventListener(
  "hashchange",
  applyMode
);

$("skillSearch").addEventListener(
  "input",

  () => {
    if (saving) {
      return;
    }

    clearMessage();

    rebuildPicker();
  }
);

$("clearSearch").addEventListener(
  "click",
  clearFilters
);

$("showAllBtn").addEventListener(
  "click",
  clearFilters
);

$("favouritesFilter").addEventListener(
  "click",

  () => {
    if (saving) {
      return;
    }

    favouritesOnly = !favouritesOnly;

    clearMessage();

    rebuildPicker();
  }
);

$("draftsFilter").addEventListener(
  "click",

  () => {
    if (saving) {
      return;
    }

    draftsOnly = !draftsOnly;

    clearMessage();

    rebuildPicker();
  }
);

$("compactBtn").addEventListener(
  "click",

  () => {
    compact = !compact;

    writeStorage(
      "guideCompact",
      compact
    );

    applyCompactMode();
  }
);

$("skill").addEventListener(
  "change",

  (event) => {
    selectSkill(
      event.target.value
    );
  }
);

$("prevBtn").addEventListener(
  "click",

  () => navigateSkill(-1)
);

$("nextBtn").addEventListener(
  "click",

  () => navigateSkill(1)
);

$("favouriteBtn").addEventListener(
  "click",
  toggleFavourite
);

$("tapRow").addEventListener(
  "click",

  (event) => {
    const button = event.target.closest(
      "button[data-p]"
    );

    if (!button || button.disabled) {
      return;
    }

    recordAction(
      Number(button.dataset.p)
    );
  }
);

$("undoBtn").addEventListener(
  "click",
  undoAction
);

$("resetBtn").addEventListener(
  "click",
  resetActions
);

$("discardBtn").addEventListener(
  "click",
  discardDraft
);

$("notesBox").maxLength =
  MAX_NOTES_LENGTH;

$("notesBox").addEventListener(
  "input",
  updateNotes
);

$("sessDate").addEventListener(
  "change",

  (event) => {
    currentSession.date =
      event.target.value;

    currentSession.day = localDate();

    saveSession();

    clearMessage();

    updateSaveControls();
  }
);

$("sessType").addEventListener(
  "change",

  (event) => {
    currentSession.type =
      event.target.value;

    currentSession.day = localDate();

    saveSession();

    clearMessage();
  }
);

$("saveBtn").addEventListener(
  "click",
  saveObservation
);

/**
 * Warn when leaving during a save, or when local
 * persistence failed with existing drafts.
 */
window.addEventListener(
  "beforeunload",

  (event) => {
    if (
      saving ||
      (storageFailed && totalDraftCount() > 0)
    ) {
      event.preventDefault();

      event.returnValue = "";
    }
  }
);

/* ---------- Initialize ---------- */

buildDistribution();

applyCompactMode();

applyMode();