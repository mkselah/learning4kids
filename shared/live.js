/**
 * Learning4Kids
 * Phase 3A — Shared live observation engine.
 *
 * Compatible with browser ES modules and Node.js.
 *
 * No DOM, browser storage or Google Sheets dependencies.
 */

import {
  calculateStatistics,
  aggregateStatistics,
  scoreForSource,
  isValidActionPoint,
} from "./scoring.js";

import {
  getSkillById,
} from "./skills.js";

import {
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
  hasObservation,
} from "./observation.js";

import {
  createObservationDraft,
  createRequestId,
  requireSessionId,
  requireObservationId,
  requireRevision,
  prepareSessionInformation,
  SESSION_LIMITS,
  isValidTimestamp,
  SessionValidationError,
} from "./session.js";

/* ---------- Configuration ---------- */

export const LIVE_VERSION = "1.0.0";

export const LIVE_STORAGE_VERSION = 1;

export const LIVE_PERIODS = Object.freeze([
  "first-half",
  "second-half",
  "extra-time",
  "training",
]);

export const LIVE_PERIOD_LABELS = Object.freeze({
  "first-half": "First half",
  "second-half": "Second half",
  "extra-time": "Extra time",
  training: "Training",
});

export const LIVE_EVENT_TYPES = Object.freeze([
  "action",
  "note",
  "moment",
  "period",
]);

export const LIVE_LIMITS = Object.freeze({
  skills: SESSION_LIMITS.observations,
  actionsPerSkill: MAX_ACTIONS,
  observationNotes: MAX_NOTES_LENGTH,
  quickNote: 1000,
  momentText: 500,
  events: 10000,
  durationMs: 24 * 60 * 60 * 1000,
});

/* ---------- Validation helpers ---------- */

function invalid(message) {
  throw new SessionValidationError(message, 400);
}

function conflict(message) {
  throw new SessionValidationError(message, 409);
}

function requireObject(value, label) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    invalid(`Invalid ${label}.`);
  }

  return value;
}

function requireTime(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 8640000000000000
  ) {
    invalid("Invalid clock timestamp.");
  }

  return value;
}

function requireElapsed(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > LIVE_LIMITS.durationMs
  ) {
    invalid("Invalid elapsed duration.");
  }

  return value;
}

function requirePeriod(period) {
  if (!LIVE_PERIODS.includes(period)) {
    invalid("Invalid live session period.");
  }

  return period;
}

function requireSkill(skillId) {
  const skill = getSkillById(skillId);

  if (!skill || skill.id !== skillId) {
    invalid("Unknown live observation skill.");
  }

  return skill;
}

function requireText(value, maximum, label) {
  if (typeof value !== "string") {
    invalid(`${label} must be text.`);
  }

  if (value.length > maximum) {
    invalid(
      `${label} may contain at most ${maximum} characters.`
    );
  }

  return value;
}

function requireSelectedSkill(state, skillId) {
  requireSkill(skillId);

  if (
    !Object.hasOwn(
      state.observations,
      skillId
    )
  ) {
    invalid("The skill is not selected.");
  }

  return state.observations[skillId];
}

function requireEditable(state) {
  requireObject(state, "live session");

  if (state.status !== "active") {
    conflict("This live session is not editable.");
  }
}

function touch(state, now) {
  state.updatedAt = new Date(
    requireTime(now)
  ).toISOString();

  state.dirty = true;
  state.localRevision++;

  return state;
}

/* ---------- Storage keys ---------- */

export function liveDraftKey(sessionId) {
  requireSessionId(sessionId);

  return (
    `learning4kids:live:v${LIVE_STORAGE_VERSION}:` +
    sessionId
  );
}

export function livePreferencesKey() {
  return "learning4kids:live-preferences:v1";
}

/* ---------- Event IDs ---------- */

export function createLiveEventId() {
  return createRequestId().replace(
    /^req_/,
    "evt_"
  );
}

export function isValidLiveEventId(value) {
  return (
    typeof value === "string" &&
    /^evt_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      .test(value)
  );
}

/* ---------- Timer ---------- */

export function createLiveTimer() {
  return {
    elapsedMs: 0,
    startedAtMs: null,
    running: false,
  };
}

export function validateLiveTimer(timer) {
  requireObject(timer, "live timer");

  requireElapsed(timer.elapsedMs);

  if (typeof timer.running !== "boolean") {
    invalid("Invalid timer status.");
  }

  if (timer.running) {
    requireTime(timer.startedAtMs);
  } else if (timer.startedAtMs !== null) {
    invalid("A paused timer cannot have a start time.");
  }

  return true;
}

export function elapsedLiveTime(
  state,
  now = Date.now()
) {
  requireTime(now);

  const timer = state.timer;

  validateLiveTimer(timer);

  if (!timer.running) {
    return timer.elapsedMs;
  }

  const additional = Math.max(
    0,
    now - timer.startedAtMs
  );

  return Math.min(
    LIVE_LIMITS.durationMs,
    timer.elapsedMs + additional
  );
}

export function startLiveTimer(
  state,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  if (state.timer.running) {
    return state;
  }

  if (
    state.timer.elapsedMs >=
    LIVE_LIMITS.durationMs
  ) {
    invalid("Maximum timer duration reached.");
  }

  state.timer.startedAtMs = now;
  state.timer.running = true;

  return touch(state, now);
}

export function pauseLiveTimer(
  state,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  if (!state.timer.running) {
    return state;
  }

  state.timer.elapsedMs = elapsedLiveTime(
    state,
    now
  );

  state.timer.startedAtMs = null;
  state.timer.running = false;

  return touch(state, now);
}

export function toggleLiveTimer(
  state,
  now = Date.now()
) {
  return state.timer.running
    ? pauseLiveTimer(state, now)
    : startLiveTimer(state, now);
}

export function formatLiveTime(milliseconds) {
  requireElapsed(milliseconds);

  const seconds = Math.floor(
    milliseconds / 1000
  );

  const hours = Math.floor(
    seconds / 3600
  );

  const minutes = Math.floor(
    (seconds % 3600) / 60
  );

  const remaining = seconds % 60;

  const pad = (value) =>
    String(value).padStart(2, "0");

  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(remaining)}`
    : `${pad(minutes)}:${pad(remaining)}`;
}

/* ---------- Create live session ---------- */

export function createLiveSession(
  session,
  options = {}
) {
  requireObject(session, "session");

  requireSessionId(session.sessionId);
  requireRevision(session.revision);

  if (session.status !== "active") {
    conflict(
      "Only active sessions can enter live observation mode."
    );
  }

  const now = requireTime(
    options.now ?? Date.now()
  );

  const information =
    prepareSessionInformation(
      session.information
    );

  const observations = {};

  const selectedSkillIds = [];

  const items = session.observations ?? [];

  if (!Array.isArray(items)) {
    invalid("Invalid session observations.");
  }

  const observationIds = new Set();

  for (const item of items) {
    if (item.deletedAt) {
      continue;
    }

    const skill = requireSkill(item.skillId);

    requireObservationId(item.observationId);

    if (
      observationIds.has(item.observationId) ||
      Object.hasOwn(observations, skill.id)
    ) {
      invalid("Duplicate live observation.");
    }

    if (
      item.sessionId != null &&
      item.sessionId !== session.sessionId
    ) {
      invalid("Cross-session observation rejected.");
    }

    if (
      item.source != null &&
      item.source !== skill.source
    ) {
      invalid("Incorrect observation source.");
    }

    if (
      !Array.isArray(item.taps) ||
      item.taps.length > MAX_ACTIONS ||
      !item.taps.every(isValidActionPoint)
    ) {
      invalid("Invalid existing action sequence.");
    }

    const notes = requireText(
      item.notes ?? "",
      MAX_NOTES_LENGTH,
      "Observation notes"
    );

    observations[skill.id] = {
      observationId: item.observationId,
      skillId: skill.id,
      source: skill.source,

      baseTaps: [...item.taps],
      taps: [...item.taps],

      notes,

      existing: true,
    };

    selectedSkillIds.push(skill.id);

    observationIds.add(item.observationId);
  }

  const training = [
    "Training",
    "Individual training",
    "Free play",
    "Other",
  ].includes(information.type);

  const period = training
    ? "training"
    : "first-half";

  const stamp = new Date(now).toISOString();

  const state = {
    version: LIVE_VERSION,

    sessionId: session.sessionId,

    baseRevision: session.revision,

    localRevision: 0,

    status: "active",

    information,

    timer: createLiveTimer(),

    period,

    initialPeriod: period,

    selectedSkillIds,

    observations,

    events: [],

    createdAt: stamp,

    updatedAt: stamp,

    dirty: false,
  };

  validateLiveSession(state);

  return state;
}

/* ---------- Skill selection ---------- */

export function addLiveSkill(
  state,
  skillId,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  const skill = requireSkill(skillId);

  if (
    Object.hasOwn(
      state.observations,
      skill.id
    )
  ) {
    return state;
  }

  if (
    state.selectedSkillIds.length >=
    LIVE_LIMITS.skills
  ) {
    invalid("Maximum number of skills reached.");
  }

  const draft = createObservationDraft(
    skill.id
  );

  state.observations[skill.id] = {
    ...draft,

    baseTaps: [],

    existing: false,
  };

  state.selectedSkillIds.push(skill.id);

  return touch(state, now);
}

export function addLiveFavourites(
  state,
  skillIds,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  if (!Array.isArray(skillIds)) {
    invalid("Favourite skills must be an array.");
  }

  const valid = [
    ...new Set(skillIds),
  ].filter((id) => {
    const skill = getSkillById(id);

    return skill && skill.id === id;
  });

  for (const id of valid) {
    addLiveSkill(state, id, now);
  }

  return state;
}

export function removeEmptyLiveSkill(
  state,
  skillId,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  const item = requireSelectedSkill(
    state,
    skillId
  );

  if (item.existing) {
    conflict(
      "Saved observations must be removed through session management."
    );
  }

  if (
    hasObservation(item.taps, item.notes) ||
    state.events.some(
      (event) => event.skillId === skillId
    )
  ) {
    conflict(
      "This skill contains observations or events."
    );
  }

  delete state.observations[skillId];

  state.selectedSkillIds =
    state.selectedSkillIds.filter(
      (id) => id !== skillId
    );

  return touch(state, now);
}

/* ---------- Event creation ---------- */

function createEvent(
  state,
  type,
  now,
  properties = {}
) {
  requireTime(now);

  if (!LIVE_EVENT_TYPES.includes(type)) {
    invalid("Invalid event type.");
  }

  if (
    state.events.length >= LIVE_LIMITS.events
  ) {
    invalid("Maximum live event count reached.");
  }

  const elapsedMs = elapsedLiveTime(
    state,
    now
  );

  const previous = state.events.at(-1);

  if (
    previous &&
    elapsedMs < previous.elapsedMs
  ) {
    conflict(
      "The device clock moved backwards. Check the device time."
    );
  }

  return {
    eventId: createLiveEventId(),

    sessionId: state.sessionId,

    type,

    period: state.period,

    elapsedMs,

    recordedAt: new Date(now).toISOString(),

    ...properties,
  };
}

/* ---------- Action recording ---------- */

export function recordLiveAction(
  state,
  skillId,
  points,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  if (!state.timer.running) {
    conflict(
      "Start or resume the timer before recording actions."
    );
  }

  if (!isValidActionPoint(points)) {
    invalid("Action points must be 0, 1, 2 or 3.");
  }

  const item = requireSelectedSkill(
    state,
    skillId
  );

  if (item.taps.length >= MAX_ACTIONS) {
    invalid(
      `Maximum ${MAX_ACTIONS} actions reached for this skill.`
    );
  }

  if (
    elapsedLiveTime(state, now) >=
    LIVE_LIMITS.durationMs
  ) {
    invalid("Maximum session duration reached.");
  }

  const event = createEvent(
    state,
    "action",
    now,
    {
      skillId,

      observationId: item.observationId,

      points,
    }
  );

  item.taps.push(points);

  state.events.push(event);

  touch(state, now);

  return event;
}

/* ---------- Quick notes ---------- */

export function addLiveNote(
  state,
  text,
  skillId = null,
  now = Date.now()
) {
  requireEditable(state);

  const note = requireText(
    text,
    LIVE_LIMITS.quickNote,
    "Quick note"
  ).trim();

  if (!note) {
    invalid("Enter a note first.");
  }

  if (skillId !== null) {
    requireSelectedSkill(state, skillId);
  }

  const event = createEvent(
    state,
    "note",
    now,
    {
      skillId,
      text: note,
    }
  );

  state.events.push(event);

  touch(state, now);

  return event;
}

/* ---------- Important moments ---------- */

export function markLiveMoment(
  state,
  text = "",
  skillId = null,
  now = Date.now()
) {
  requireEditable(state);

  const description = requireText(
    text,
    LIVE_LIMITS.momentText,
    "Important moment"
  ).trim();

  if (skillId !== null) {
    requireSelectedSkill(state, skillId);
  }

  const event = createEvent(
    state,
    "moment",
    now,
    {
      skillId,

      text: description,
    }
  );

  state.events.push(event);

  touch(state, now);

  return event;
}

/* ---------- Observation notes ---------- */

export function setLiveObservationNotes(
  state,
  skillId,
  notes,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  const item = requireSelectedSkill(
    state,
    skillId
  );

  item.notes = requireText(
    notes,
    MAX_NOTES_LENGTH,
    "Observation notes"
  );

  return touch(state, now);
}

/* ---------- Period markers ---------- */

export function setLivePeriod(
  state,
  period,
  now = Date.now()
) {
  requireEditable(state);

  requirePeriod(period);

  if (period === state.period) {
    return null;
  }

  const event = createEvent(
    state,
    "period",
    now,
    {
      previousPeriod: state.period,
      period,
    }
  );

  state.period = period;

  state.events.push(event);

  touch(state, now);

  return event;
}

/* ---------- Cross-skill undo ---------- */

export function getLastLiveAction(state) {
  for (
    let index = state.events.length - 1;
    index >= 0;
    index--
  ) {
    const event = state.events[index];

    if (event.type === "action") {
      return event;
    }
  }

  return null;
}

export function undoLiveAction(
  state,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  for (
    let index = state.events.length - 1;
    index >= 0;
    index--
  ) {
    const event = state.events[index];

    if (event.type !== "action") {
      continue;
    }

    const item = requireSelectedSkill(
      state,
      event.skillId
    );

    if (
      item.taps.length <= item.baseTaps.length ||
      item.taps.at(-1) !== event.points ||
      item.observationId !== event.observationId
    ) {
      conflict(
        "Action history does not match the observation."
      );
    }

    item.taps.pop();

    state.events.splice(index, 1);

    touch(state, now);

    return event;
  }

  return null;
}

export function removeLiveAnnotation(
  state,
  eventId,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  if (!isValidLiveEventId(eventId)) {
    invalid("Invalid event ID.");
  }

  const index = state.events.findIndex(
    (event) => event.eventId === eventId
  );

  if (index === -1) {
    invalid("Live event not found.");
  }

  const event = state.events[index];

  if (
    event.type !== "note" &&
    event.type !== "moment"
  ) {
    invalid(
      "Only notes and important moments can be removed here."
    );
  }

  state.events.splice(index, 1);

  touch(state, now);

  return event;
}

/* ---------- Statistics ---------- */

export function liveSkillStatistics(
  state,
  skillId
) {
  const item = requireSelectedSkill(
    state,
    skillId
  );

  const statistics = calculateStatistics(
    item.taps
  );

  return {
    skillId,

    source: item.source,

    skill: getSkillById(skillId),

    statistics,

    score: scoreForSource(
      item.source,
      statistics
    ),

    existingActions: item.baseTaps.length,

    liveActions:
      item.taps.length -
      item.baseTaps.length,

    notesOnly:
      item.taps.length === 0 &&
      Boolean(item.notes.trim()),
  };
}

export function livePeriodStatistics(
  state,
  period,
  skillId = null
) {
  requirePeriod(period);

  if (skillId !== null) {
    requireSelectedSkill(state, skillId);
  }

  const taps = state.events
    .filter(
      (event) =>
        event.type === "action" &&
        event.period === period &&
        (
          skillId === null ||
          event.skillId === skillId
        )
    )
    .map(
      (event) => event.points
    );

  return calculateStatistics(taps);
}

export function liveHalfComparison(
  state,
  skillId = null
) {
  const firstHalf = livePeriodStatistics(
    state,
    "first-half",
    skillId
  );

  const secondHalf = livePeriodStatistics(
    state,
    "second-half",
    skillId
  );

  const difference =
    firstHalf.percentage != null &&
    secondHalf.percentage != null
      ? secondHalf.percentage -
        firstHalf.percentage
      : null;

  return {
    firstHalf,

    secondHalf,

    difference,

    enoughObservations:
      firstHalf.actions >= 10 &&
      secondHalf.actions >= 10,
  };
}

export function liveSessionSummary(
  state,
  now = Date.now()
) {
  const observations =
    state.selectedSkillIds.map(
      (id) => state.observations[id]
    );

  const recorded = observations.filter(
    (item) =>
      hasObservation(
        item.taps,
        item.notes
      )
  );

  const weekly = recorded.filter(
    (item) => item.source === "weekly"
  );

  const monthly = recorded.filter(
    (item) => item.source === "monthly"
  );

  const liveActions = state.events.filter(
    (event) => event.type === "action"
  );

  const quickNotes = state.events.filter(
    (event) => event.type === "note"
  );

  const moments = state.events.filter(
    (event) => event.type === "moment"
  );

  return {
    sessionId: state.sessionId,

    selectedSkills:
      state.selectedSkillIds.length,

    recordedSkills: recorded.length,

    weeklySkills: weekly.length,

    monthlySkills: monthly.length,

    totalActions: recorded.reduce(
      (sum, item) => sum + item.taps.length,
      0
    ),

    liveActions: liveActions.length,

    existingActions: recorded.reduce(
      (sum, item) => sum + item.baseTaps.length,
      0
    ),

    notesOnly: recorded.filter(
      (item) =>
        !item.taps.length &&
        Boolean(item.notes.trim())
    ).length,

    quickNotes: quickNotes.length,

    importantMoments: moments.length,

    elapsedMs: elapsedLiveTime(
      state,
      now
    ),

    running: state.timer.running,

    period: state.period,

    weeklyStatistics:
      aggregateStatistics(weekly),

    monthlyStatistics:
      aggregateStatistics(monthly),

    halfComparison:
      liveHalfComparison(state),

    dirty: state.dirty,
  };
}

/* ---------- Timeline filtering ---------- */

export function getLiveTimeline(
  state,
  options = {}
) {
  const {
    skillId = null,
    period = null,
    type = null,
    newestFirst = false,
  } = options;

  if (skillId !== null) {
    requireSelectedSkill(state, skillId);
  }

  if (period !== null) {
    requirePeriod(period);
  }

  if (
    type !== null &&
    !LIVE_EVENT_TYPES.includes(type)
  ) {
    invalid("Unknown timeline event type.");
  }

  const result = state.events
    .filter(
      (event) =>
        (
          skillId === null ||
          event.skillId === skillId
        ) &&
        (
          period === null ||
          event.period === period
        ) &&
        (
          type === null ||
          event.type === type
        )
    )
    .map((event) => ({
      ...event,
    }));

  return newestFirst
    ? result.reverse()
    : result;
}

/* ---------- Live session validation ---------- */

export function validateLiveSession(state) {
  requireObject(state, "live session");

  if (state.version !== LIVE_VERSION) {
    invalid("Unsupported live session version.");
  }

  requireSessionId(state.sessionId);

  requireRevision(state.baseRevision);
  requireRevision(state.localRevision);

  if (
    !["active", "finished"].includes(
      state.status
    )
  ) {
    invalid("Invalid live session status.");
  }

  prepareSessionInformation(
    state.information
  );

  validateLiveTimer(state.timer);

  if (
    state.status === "finished" &&
    state.timer.running
  ) {
    invalid("A finished session cannot have a running timer.");
  }

  requirePeriod(state.period);
  requirePeriod(state.initialPeriod);

  if (
    !isValidTimestamp(state.createdAt) ||
    !isValidTimestamp(state.updatedAt)
  ) {
    invalid("Invalid live session timestamps.");
  }

  if (typeof state.dirty !== "boolean") {
    invalid("Invalid live draft status.");
  }

  if (
    !Array.isArray(state.selectedSkillIds) ||
    state.selectedSkillIds.length >
      LIVE_LIMITS.skills
  ) {
    invalid("Invalid selected skills.");
  }

  if (
    new Set(state.selectedSkillIds).size !==
    state.selectedSkillIds.length
  ) {
    invalid("Duplicate selected skill.");
  }

  requireObject(
    state.observations,
    "live observations"
  );

  if (
    Object.keys(state.observations).length !==
    state.selectedSkillIds.length
  ) {
    invalid("Live observation count mismatch.");
  }

  const observationIds = new Set();

  const reconstructed = new Map();

  for (const id of state.selectedSkillIds) {
    const skill = requireSkill(id);

    const item = requireSelectedSkill(
      state,
      id
    );

    requireObject(item, "live observation");

    requireObservationId(item.observationId);

    if (
      observationIds.has(item.observationId)
    ) {
      invalid("Duplicate observation ID.");
    }

    observationIds.add(item.observationId);

    if (
      item.skillId !== skill.id ||
      item.source !== skill.source
    ) {
      invalid("Live skill identity mismatch.");
    }

    if (typeof item.existing !== "boolean") {
      invalid("Invalid existing observation flag.");
    }

    if (
      !Array.isArray(item.taps) ||
      !Array.isArray(item.baseTaps) ||
      item.taps.length > MAX_ACTIONS ||
      item.baseTaps.length > item.taps.length ||
      !item.taps.every(isValidActionPoint) ||
      !item.baseTaps.every(isValidActionPoint)
    ) {
      invalid("Invalid live action sequence.");
    }

    if (
      !item.existing &&
      item.baseTaps.length
    ) {
      invalid("New observations cannot contain historical actions.");
    }

    if (
      !item.baseTaps.every(
        (point, index) =>
          item.taps[index] === point
      )
    ) {
      invalid("Historical action sequence has changed.");
    }

    requireText(
      item.notes,
      MAX_NOTES_LENGTH,
      "Observation notes"
    );

    reconstructed.set(
      id,
      [...item.baseTaps]
    );
  }

  if (
    !Array.isArray(state.events) ||
    state.events.length > LIVE_LIMITS.events
  ) {
    invalid("Invalid live session timeline.");
  }

  const eventIds = new Set();

  let previousElapsed = 0;

  let expectedPeriod = state.initialPeriod;

  for (const event of state.events) {
    requireObject(event, "live event");

    if (
      !isValidLiveEventId(event.eventId) ||
      eventIds.has(event.eventId)
    ) {
      invalid("Invalid or duplicate event ID.");
    }

    eventIds.add(event.eventId);

    if (event.sessionId !== state.sessionId) {
      invalid("Cross-session event rejected.");
    }

    if (
      !LIVE_EVENT_TYPES.includes(
        event.type
      )
    ) {
      invalid("Unknown live event.");
    }

    requireElapsed(event.elapsedMs);

    if (event.elapsedMs < previousElapsed) {
      invalid("Live events are not chronological.");
    }

    previousElapsed = event.elapsedMs;

    if (!isValidTimestamp(event.recordedAt)) {
      invalid("Invalid live event timestamp.");
    }

    requirePeriod(event.period);

    if (event.type === "period") {
      if (
        event.previousPeriod !== expectedPeriod ||
        event.period === expectedPeriod
      ) {
        invalid("Invalid period transition.");
      }

      expectedPeriod = event.period;

      continue;
    }

    if (event.period !== expectedPeriod) {
      invalid("Live event period mismatch.");
    }

    if (event.type === "action") {
      const item = requireSelectedSkill(
        state,
        event.skillId
      );

      if (
        event.observationId !==
        item.observationId
      ) {
        invalid("Action observation ID mismatch.");
      }

      if (
        !isValidActionPoint(event.points)
      ) {
        invalid("Invalid live action points.");
      }

      reconstructed.get(
        event.skillId
      ).push(event.points);
    }

    if (
      event.type === "note" ||
      event.type === "moment"
    ) {
      if (event.skillId !== null) {
        requireSelectedSkill(
          state,
          event.skillId
        );
      }

      const maximum = event.type === "note"
        ? LIVE_LIMITS.quickNote
        : LIVE_LIMITS.momentText;

      requireText(
        event.text,
        maximum,
        "Event text"
      );

      if (
        event.type === "note" &&
        !event.text.trim()
      ) {
        invalid("Empty quick note.");
      }
    }
  }

  if (expectedPeriod !== state.period) {
    invalid("Current session period mismatch.");
  }

  if (
    !state.timer.running &&
    previousElapsed > state.timer.elapsedMs
  ) {
    invalid("An event exceeds the recorded timer duration.");
  }

  for (const id of state.selectedSkillIds) {
    const expected = reconstructed.get(id);

    const actual =
      state.observations[id].taps;

    if (
      expected.length !== actual.length ||
      !expected.every(
        (point, index) =>
          actual[index] === point
      )
    ) {
      invalid(
        `Timeline does not match recorded actions for ${id}.`
      );
    }
  }

  return true;
}

/* ---------- Draft serialization ---------- */

export function serializeLiveDraft(state) {
  validateLiveSession(state);

  return JSON.stringify(state);
}

export function restoreLiveDraft(
  serialized,
  expectedSessionId = null
) {
  if (typeof serialized !== "string") {
    invalid("Live draft must be serialized JSON.");
  }

  let state;

  try {
    state = JSON.parse(serialized);
  } catch {
    invalid("The live draft contains invalid JSON.");
  }

  validateLiveSession(state);

  if (
    expectedSessionId !== null &&
    state.sessionId !== expectedSessionId
  ) {
    conflict(
      "The live draft belongs to another session."
    );
  }

  return state;
}

/* ---------- Server compatibility ---------- */

export function verifyLiveSessionBase(
  state,
  session
) {
  validateLiveSession(state);

  requireObject(session, "saved session");

  if (
    state.sessionId !== session.sessionId
  ) {
    conflict("Session identity mismatch.");
  }

  if (
    state.baseRevision !== session.revision
  ) {
    conflict(
      "The saved session has changed. Reload before continuing."
    );
  }

  if (session.status !== "active") {
    conflict("The saved session is no longer active.");
  }

  const saved = new Map(
    session.observations
      .filter((item) => !item.deletedAt)
      .map(
        (item) => [
          item.skillId,
          item,
        ]
      )
  );

  for (const [id, original] of saved) {
    const item = state.observations[id];

    if (
      !item ||
      !item.existing ||
      item.observationId !==
        original.observationId
    ) {
      conflict(
        "An existing observation is missing or has changed identity."
      );
    }

    if (
      item.baseTaps.length !==
        original.taps.length ||
      !item.baseTaps.every(
        (point, index) =>
          original.taps[index] === point
      )
    ) {
      conflict(
        "Previously saved actions have changed."
      );
    }
  }

  for (const id of state.selectedSkillIds) {
    const item = state.observations[id];

    if (
      item.existing &&
      !saved.has(id)
    ) {
      conflict("Unknown historical observation.");
    }
  }

  return true;
}

/* ---------- Prepare final observations ---------- */

export function liveObservationsForSave(state) {
  validateLiveSession(state);

  const observations = [];

  for (const id of state.selectedSkillIds) {
    const item = state.observations[id];

    if (
      !hasObservation(
        item.taps,
        item.notes
      )
    ) {
      if (item.existing) {
        conflict(
          "A saved observation cannot be silently removed."
        );
      }

      continue;
    }

    observations.push({
      observationId: item.observationId,

      skillId: item.skillId,

      source: item.source,

      taps: [...item.taps],

      notes: item.notes.trim(),
    });
  }

  return observations;
}

/* ---------- Finish request ---------- */

export function createLiveFinishRequest(
  state,
  now = Date.now()
) {
  requireEditable(state);
  requireTime(now);

  validateLiveSession(state);

  if (state.timer.running) {
    conflict(
      "Pause the live timer before finishing."
    );
  }

  return {
    sessionId: state.sessionId,

    requestId: createRequestId(),

    expectedRevision: state.baseRevision,

    live: JSON.parse(
      serializeLiveDraft(state)
    ),
  };
}